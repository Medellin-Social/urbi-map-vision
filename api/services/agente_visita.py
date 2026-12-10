"""Agente de una VISITA de comprador — fuente única para el calendario y el ruteo.

Antes había dos sistemas que no se hablaban: la ficha mostraba al preferente de la
rotación, el calendario (/slots) salía del patrocinador de comuna y la visita se le
asignaba al patrocinador de comuna aunque el comprador hubiera visto a otro. Ahora:

  1. Agente FIJO del inmueble (representante aprobado o agente del listing propio)
     → ese, sin turnos.
     "Directo con el dueño" → nadie: ningún realtor participa.
     (El realtor que el propietario eligió en el pool ES agente fijo: listing.agent_id.)
  2. Zona, con la regla de reparto_zona (2:1 a favor de la comuna, comuna primero):
     a. preferentes (slots) de comuna/barrio; dentro del nivel, el ACTUAL de la
        rotación (el mismo que mostró el mapa/ficha — peek, no avanza ahí);
     b. si no hay preferentes, patrocinadores de comuna/barrio (el más antiguo,
        owner primero).

El calendario pregunta SIN avanzar (`avanzar=False`) y devuelve ese agente; al crear
la visita se usa el agente que vio el comprador y recién ahí avanza el turno de nivel
→ lo que se ve es lo que pasa (agenda de A ⇒ visita para A).
"""
from __future__ import annotations

from typing import Any, Optional

from api.services.reparto_zona import avanzar_turno, nivel_del_turno

CLAVE_VISITA_PREF = "mix_visita_pref"
CLAVE_VISITA_PATR = "mix_visita_patr"

# Hash del url = id público de los listings (mismo que /listings/{id}).
_LID = "('x'||substr(md5(l.url),1,8))::bit(32)::int"

_ZONA_SQL = f"""
SELECT l.barrio_id::text AS barrio_id, bc.cd_comuna::text AS cd_comuna
FROM staging.stg_listings_unificado l
LEFT JOIN analytics.barrios_cd bc ON bc.barrio_id = l.barrio_id
WHERE {_LID} = $1 LIMIT 1
"""

# Misma precedencia que GET /listings/{id}/agente: representante → agente propio.
_FIJO_SQL = f"""
SELECT id FROM (
  SELECT a.id::text AS id, 1 AS prioridad FROM staging.stg_listings_unificado l
  JOIN listing_representacion r ON r.listing_url = l.url AND r.estado = 'aprobado'
  JOIN agent a ON a.id = r.agent_id AND a.estado = 'activo'
  WHERE {_LID} = $1
  UNION ALL
  SELECT a.id::text AS id, 2 AS prioridad FROM staging.stg_listings_unificado l
  JOIN public.listing lp ON lp.id::text = l.url AND l.fuente = 'propio' AND lp.agent_id IS NOT NULL
  JOIN public.agent a ON a.id = lp.agent_id AND a.estado = 'activo'
  WHERE {_LID} = $1
) f ORDER BY prioridad LIMIT 1
"""

_DIRECTO_SQL = f"""
SELECT lp.directo_dueno FROM staging.stg_listings_unificado l
JOIN public.listing lp ON lp.id::text = l.url AND l.fuente = 'propio'
WHERE {_LID} = $1 LIMIT 1
"""

# Patrocinador de un nivel: agency más antigua, su owner primero, agente activo.
_PATROCINADOR_SQL = """
SELECT am.agent_id::text
FROM sponsorship s
JOIN agency_member am ON am.agency_id = s.agency_id
JOIN agent a ON a.id = am.agent_id AND a.estado = 'activo'
WHERE s.zona_nivel::text = $1 AND s.zona_codigo = $2 AND s.estado = 'activa'
  AND CURRENT_DATE BETWEEN s.fecha_inicio AND s.fecha_fin
ORDER BY s.fecha_inicio, CASE WHEN am.rol::text = 'owner' THEN 0 ELSE 1 END
LIMIT 1
"""

# ¿El agente atiende esta zona? (preferente activo o miembro de agencia patrocinadora).
_ELEGIBLE_ZONA_SQL = """
SELECT 1 FROM (
    SELECT s.agent_id FROM realtor_preferido_slot s
    JOIN agent a ON a.id = s.agent_id AND a.estado::text = 'activo'
    WHERE s.zona_nivel = $2 AND s.zona_codigo = $3 AND s.estado = 'activo'
      AND (s.fecha_fin IS NULL OR s.fecha_fin >= CURRENT_DATE)
    UNION
    SELECT am.agent_id FROM sponsorship sp
    JOIN agency_member am ON am.agency_id = sp.agency_id
    JOIN agent a ON a.id = am.agent_id AND a.estado::text = 'activo'
    WHERE sp.zona_nivel::text = $2 AND sp.zona_codigo = $3 AND sp.estado = 'activa'
      AND CURRENT_DATE BETWEEN sp.fecha_inicio AND sp.fecha_fin
) v WHERE v.agent_id = $1::uuid LIMIT 1
"""


async def listing_id_de_url(conn: Any, listing_url: str) -> int:
    return int(await conn.fetchval("SELECT ('x'||substr(md5($1),1,8))::bit(32)::int", listing_url))


async def _turno(conn: Any, clave: str, barrio_id: str, avanzar: bool) -> int:
    """Turno actual del nivel. avanzar=False solo lo lee (para mostrar/calendario)."""
    if avanzar:
        return await avanzar_turno(conn, clave, barrio_id)
    v = await conn.fetchval(
        "SELECT contador FROM realtor_preferido_rotacion WHERE zona_nivel = $1 AND zona_codigo = $2",
        clave, barrio_id,
    )
    return int(v or 0)


async def resolver(conn: Any, listing_id: int, avanzar: bool = False) -> Optional[dict]:
    """{agent_id, origen, nivel} del agente que atiende la visita, o None (→ buzón)."""
    from api.services.realtor_preferido_service import actual_realtor, slots_activos

    if await conn.fetchval(_DIRECTO_SQL, listing_id):
        return None
    fijo = await conn.fetchval(_FIJO_SQL, listing_id)
    if fijo:
        return {"agent_id": fijo, "origen": "fijo", "nivel": None}

    zona = await conn.fetchrow(_ZONA_SQL, listing_id)
    if not zona or not zona["barrio_id"]:
        return None
    barrio, cd = zona["barrio_id"], zona["cd_comuna"]

    # a) Preferentes (slots) de comuna/barrio.
    hay_c = bool(cd) and bool(await slots_activos(conn, "comuna", cd))
    hay_b = bool(await slots_activos(conn, "barrio", barrio))
    if hay_c or hay_b:
        turno = await _turno(conn, CLAVE_VISITA_PREF, barrio, avanzar) if (hay_c and hay_b) else 0
        nivel = nivel_del_turno(turno, hay_c, hay_b)
        r = await actual_realtor(conn, nivel, cd if nivel == "comuna" else barrio)
        if r:
            return {"agent_id": str(r["id"]), "origen": "preferido", "nivel": nivel}

    # b) Patrocinadores de comuna/barrio.
    cand_c = await conn.fetchval(_PATROCINADOR_SQL, "comuna", cd) if cd else None
    cand_b = await conn.fetchval(_PATROCINADOR_SQL, "barrio", barrio)
    if cand_c or cand_b:
        turno = await _turno(conn, CLAVE_VISITA_PATR, barrio, avanzar) if (cand_c and cand_b) else 0
        nivel = nivel_del_turno(turno, bool(cand_c), bool(cand_b))
        return {"agent_id": cand_c if nivel == "comuna" else cand_b, "origen": "patrocinio", "nivel": nivel}
    return None


async def elegible(conn: Any, listing_id: int, agent_id: str) -> bool:
    """¿Puede atender visitas de este inmueble? (agente fijo, o atiende su comuna/barrio).
    Así se honra al agente que el comprador vio/eligió sin confiar ciegamente en el cliente."""
    if await conn.fetchval(_DIRECTO_SQL, listing_id):
        return False
    fijo = await conn.fetchval(_FIJO_SQL, listing_id)
    if fijo:
        return fijo == str(agent_id)  # inmueble con dueño fijo: solo ese
    zona = await conn.fetchrow(_ZONA_SQL, listing_id)
    if not zona or not zona["barrio_id"]:
        return False
    for nivel, codigo in (("comuna", zona["cd_comuna"]), ("barrio", zona["barrio_id"])):
        if codigo and await conn.fetchval(_ELEGIBLE_ZONA_SQL, str(agent_id), nivel, codigo):
            return True
    return False


async def asignar(conn: Any, listing_id: int, agent_visto: Optional[str]) -> Optional[str]:
    """Agente al que va la visita al crearla. Llamar dentro de una transacción.

    - El comprador vio/eligió un agente elegible → ese. Si además coincide con el que
      tocaba por turno, se avanza el turno (consumió su turno); si lo eligió a mano
      (bloque de barrio en la ficha), se respeta sin gastar turno.
    - Sin agente visto válido → el que toca, avanzando el turno.
    """
    if agent_visto and await elegible(conn, listing_id, agent_visto):
        actual = await resolver(conn, listing_id, avanzar=False)
        if actual and actual["agent_id"] == str(agent_visto) and actual["origen"] != "fijo":
            await resolver(conn, listing_id, avanzar=True)
        return str(agent_visto)
    res = await resolver(conn, listing_id, avanzar=True)
    return res["agent_id"] if res else None
