"""Listing Featured: destacar un inmueble en mapa+lista, alcance barrio|comuna.

Producto decidido con Ken Monro (3-dic-2026). Ver docs/LISTINGS_FEATURED.md.

Reglas clave:
  - El dorado del mapa YA cae de `listing.destacado=true` (cache.py → tier
    agente_premium → fuente_display agente_verificado). Acá solo se gestiona el
    flag + alcance + tipo + vencimiento + idempotencia.
  - Cupo por zona: el PAGO se capa en `cap_total − capacidad`; el GRATIS siempre
    pasa (acotado por el estatus de preferente, ≤ capacidad). NUNCA un contador
    total compartido — eso dejaría a los pagos bloqueando el gratis garantizado.
  - 1 gratis por (agente, nivel, zona, OPERACIÓN) donde el agente sea preferente
    activo: uno de venta y uno de arriendo (dic-2026). Vigente mientras sea preferente
    (cron `sincronizar_gratis` lo baja si pierde el slot). Re-canjear MUEVE el crédito
    dentro de la misma operación (no es error); venta y arriendo no se pisan.
  - Solo inmuebles publicados y CON agente (`listing.agent_id`).

El slot/featured de pago solo se activa tras pago verificado (webhook GHL/Stripe)
o por admin; nunca desde el redirect de "éxito" del front.
"""
from __future__ import annotations

import logging
from datetime import date, timedelta

from api.services.realtor_preferido_service import CAPACIDAD

logger = logging.getLogger(__name__)

# Fallback si la tabla config aún no existe en el env (dbt/migración sin correr).
CAP_DEFAULT = {"comuna": 24, "barrio": 12}
# Créditos gratis por agente preferente y zona: uno por operación (venta, arriendo).
OPERACIONES = ("venta", "arriendo")
_LIMPIAR = (
    "destacado = false, destacado_nivel = NULL, destacado_zona_codigo = NULL, "
    "destacado_tipo = NULL, destacado_fecha_fin = NULL"
)


class FeaturedError(Exception):
    """Error de negocio al destacar (mensaje apto para el usuario)."""


def _validar_nivel(nivel: str) -> None:
    if nivel not in ("barrio", "comuna"):
        raise FeaturedError("nivel debe ser 'barrio' o 'comuna'")


async def cap_total(conn, nivel: str) -> int:
    v = await conn.fetchval("SELECT cap_total FROM listing_featured_cap WHERE nivel = $1", nivel)
    return int(v if v is not None else CAP_DEFAULT.get(nivel, 0))


# Precio mensual del destacado escalonado por el nivel A/B/C/D de la zona: El Poblado (A)
# paga más que Bello (D). Coherente (A>B>C>D) y comuna > barrio (más cobertura). Ajustable.
# ponytail: matriz en código (regla de negocio simple); mover a tabla si marketing la edita sola.
_PRECIO_FEATURED: dict[str, dict[str, int]] = {
    "comuna": {"A": 450_000, "B": 350_000, "C": 250_000, "D": 160_000},
    "barrio": {"A": 180_000, "B": 140_000, "C": 100_000, "D":  60_000},
}


async def _nivel_letra(conn, nivel: str, zona_codigo: str | None) -> str | None:
    """Letra A/B/C/D de la zona (analytics.zonas_nivel_precio) para escalonar el precio.
    Si el modelo dbt aún no está en el env, degrada a None → precio base (no rompe)."""
    if not zona_codigo:
        return None
    try:
        return await conn.fetchval(
            "SELECT nivel FROM analytics.zonas_nivel_precio WHERE zona_nivel = $1 AND zona_codigo = $2",
            nivel, str(zona_codigo),
        )
    except Exception:
        return None


async def precio(conn, nivel: str, zona_codigo: str | None = None) -> float:
    """Precio mensual del destacado en esa zona, escalonado por su nivel A/B/C/D.
    Si no hay letra (zona sin clasificar), cae al precio base de listing_featured_cap."""
    letra = await _nivel_letra(conn, nivel, zona_codigo)
    if letra and letra in _PRECIO_FEATURED.get(nivel, {}):
        return float(_PRECIO_FEATURED[nivel][letra])
    v = await conn.fetchval("SELECT precio_mensual FROM listing_featured_cap WHERE nivel = $1", nivel)
    return float(v or 0)


async def cupo_pago(conn, nivel: str) -> int:
    """Cupos reservados a PAGO = cap_total − (capacidad de agentes × operaciones).
    Cada agente preferente puede tener 1 gratis de venta + 1 de arriendo por zona."""
    return max(0, await cap_total(conn, nivel) - CAPACIDAD.get(nivel, 0) * len(OPERACIONES))


async def zona_del_listing(conn, listing_id, nivel: str) -> str | None:
    """zona_codigo del propio inmueble: barrio = barrio_id (snap espacial 300m, igual
    que cache._ls); comuna = cd_comuna real o pseudo-código del municipio del Valle."""
    _validar_nivel(nivel)
    bid = await conn.fetchval(
        "SELECT b.id FROM public.listing l JOIN raw.barrios b "
        "  ON ST_DWithin(b.geometry::geography, l.geom::geography, 300) "
        "WHERE l.id = $1 AND l.geom IS NOT NULL "
        "ORDER BY b.geometry <-> l.geom LIMIT 1",
        listing_id,
    )
    if bid is None:
        return None
    if nivel == "barrio":
        return str(bid)
    muni = await conn.fetchval("SELECT municipio FROM raw.barrios WHERE id = $1", bid)
    from api.routers.admin import _MUNICIPIO_A_PSEUDO_COMUNA  # lazy: evita ciclo router↔service
    if muni in _MUNICIPIO_A_PSEUDO_COMUNA:
        return _MUNICIPIO_A_PSEUDO_COMUNA[muni]
    cd = await conn.fetchval("SELECT cd_comuna FROM analytics.barrios_cd WHERE barrio_id = $1", bid)
    return str(cd) if cd is not None else None


async def _listing_del_agente(conn, listing_id, agent_id):
    """El listing debe existir, ser del agente, estar publicado y tener agente.
    (agent_id NULL → str(None) != agent_id → 'no es tuyo': cubre el hueco de dueño directo.)"""
    row = await conn.fetchrow(
        "SELECT id, agent_id, estado::text AS estado, operacion::text AS operacion, destacado, destacado_tipo, "
        "       destacado_nivel, destacado_zona_codigo, destacado_fecha_fin "
        "FROM public.listing WHERE id = $1 AND deleted_at IS NULL",
        listing_id,
    )
    if not row:
        raise FeaturedError("Inmueble no encontrado")
    if str(row["agent_id"]) != str(agent_id):
        raise FeaturedError("El inmueble no es tuyo")
    if row["estado"] != "publicado":
        raise FeaturedError("Solo los inmuebles publicados se pueden destacar")
    return row


async def _es_preferente(conn, agent_id, nivel: str, zona: str) -> bool:
    return bool(await conn.fetchval(
        "SELECT 1 FROM realtor_preferido_slot WHERE agent_id = $1 AND zona_nivel = $2 AND zona_codigo = $3 "
        "AND estado = 'activo' AND (fecha_fin IS NULL OR fecha_fin >= CURRENT_DATE) LIMIT 1",
        agent_id, nivel, zona,
    ))


async def _set_destacado(conn, listing_id, nivel, zona, tipo, fecha_fin, pago_ref=None) -> None:
    await conn.execute(
        "UPDATE public.listing SET destacado = true, destacado_nivel = $2, destacado_zona_codigo = $3, "
        "destacado_tipo = $4, destacado_fecha_fin = $5, destacado_pago_ref = COALESCE($6, destacado_pago_ref), "
        "updated_at = NOW() WHERE id = $1",
        listing_id, nivel, zona, tipo, fecha_fin, pago_ref,
    )


async def quitar(conn, listing_id) -> bool:
    r = await conn.execute(
        f"UPDATE public.listing SET {_LIMPIAR}, updated_at = NOW() WHERE id = $1 AND destacado",
        listing_id,
    )
    return r.endswith(" 1")


async def redimir_gratis(conn, agent_id, listing_id, nivel: str) -> dict:
    """Canjea o MUEVE el único crédito gratis del preferente en (nivel, zona del listing).
    Correr dentro de una transacción."""
    _validar_nivel(nivel)
    lst = await _listing_del_agente(conn, listing_id, agent_id)
    if lst["destacado"] and lst["destacado_tipo"] == "pago":
        raise FeaturedError("Ese inmueble ya está destacado por pago")
    zona = await zona_del_listing(conn, listing_id, nivel)
    if zona is None:
        raise FeaturedError("No se pudo ubicar el inmueble en un barrio")
    if not await _es_preferente(conn, agent_id, nivel, zona):
        donde = "la comuna" if nivel == "comuna" else "el barrio"
        raise FeaturedError(f"No sos agente preferente de {donde} de este inmueble")
    operacion = lst["operacion"]
    # Serializa el crédito del agente en esa zona+operación (evita dos gratis por carrera).
    await conn.execute("SELECT pg_advisory_xact_lock(hashtext($1))",
                       f"featgratis:{agent_id}:{nivel}:{zona}:{operacion}")
    # Mueve: baja el gratis previo del agente en esta (nivel, zona, operación), si está en
    # otro listing. El de la otra operación (venta↔arriendo) NO se toca.
    for r in await conn.fetch(
        "SELECT id FROM public.listing WHERE agent_id = $1 AND destacado AND destacado_tipo = 'gratis' "
        "AND destacado_nivel = $2 AND destacado_zona_codigo = $3 AND id <> $4 AND operacion::text = $5",
        agent_id, nivel, zona, listing_id, operacion,
    ):
        await quitar(conn, r["id"])
    await _set_destacado(conn, listing_id, nivel, zona, "gratis", None, None)
    return {"accion": "destacado", "tipo": "gratis", "nivel": nivel, "zona_codigo": zona, "operacion": operacion}


async def procesar_pago_featured(pool, agent_id, listing_id, nivel: str,
                                 meses: int = 1, pago_ref: str | None = None) -> dict:
    """Punto único: webhook de pago APROBADO (GHL/Stripe) o confirmador simulado en dev.
    Idempotente por pago_ref (ledger listing_featured_pago). Chequea el cupo PAGO."""
    _validar_nivel(nivel)
    async with pool.acquire() as conn:
        async with conn.transaction():
            lst = await _listing_del_agente(conn, listing_id, agent_id)
            zona = await zona_del_listing(conn, listing_id, nivel)
            if zona is None:
                raise FeaturedError("No se pudo ubicar el inmueble en un barrio")
            # "admin" (asignación manual) y "simulado" (dev) NO van al ledger: no son
            # órdenes reales. 'admin'/'simulado' son PK → el 2º uso chocaría y
            # devolvería "duplicado" sin asignar (admin podría destacar 1 sola vez).
            if pago_ref and pago_ref not in ("simulado", "admin"):
                nuevo = await conn.fetchval(
                    "INSERT INTO listing_featured_pago (pago_ref, listing_id, agent_id, nivel, zona_codigo) "
                    "VALUES ($1,$2,$3,$4,$5) ON CONFLICT (pago_ref) DO NOTHING RETURNING 1",
                    pago_ref, listing_id, agent_id, nivel, zona,
                )
                if not nuevo:
                    return {"accion": "duplicado"}
            # Serializa el cupo de la zona (evita pasar el cap por carrera).
            await conn.execute("SELECT pg_advisory_xact_lock(hashtext($1))", f"featpago:{nivel}:{zona}")
            hoy = date.today()
            renueva = (lst["destacado"] and lst["destacado_tipo"] == "pago"
                       and lst["destacado_nivel"] == nivel and lst["destacado_zona_codigo"] == zona)
            if not renueva:  # un alta nueva consume cupo; una renovación del mismo listing no
                usados = await conn.fetchval(
                    "SELECT count(*) FROM public.listing WHERE destacado AND destacado_tipo = 'pago' "
                    "AND destacado_nivel = $1 AND destacado_zona_codigo = $2 AND id <> $3",
                    nivel, zona, listing_id,
                )
                if usados >= await cupo_pago(conn, nivel):
                    raise FeaturedError("No quedan cupos de pago para destacados en esta zona")
            base = lst["destacado_fecha_fin"] if (renueva and lst["destacado_fecha_fin"]
                                                  and lst["destacado_fecha_fin"] > hoy) else hoy
            fin = base + timedelta(days=30 * meses)
            await _set_destacado(conn, listing_id, nivel, zona, "pago", fin, pago_ref)
            if pago_ref and pago_ref not in ("simulado", "admin"):
                await conn.execute(
                    "UPDATE listing_featured_pago SET listing_id = $1 WHERE pago_ref = $2", listing_id, pago_ref)
    return {"accion": "destacado", "tipo": "pago", "nivel": nivel, "zona_codigo": zona,
            "fecha_fin": fin.isoformat()}


async def opciones(conn, agent_id, listing_id) -> dict:
    """Para la UI: por cada nivel (barrio/comuna del inmueble), si el agente es
    preferente, si tiene el gratis disponible, el cupo de pago restante y el precio.
    + el destacado actual del listing. Lanza FeaturedError si el listing no es apto."""
    lst = await _listing_del_agente(conn, listing_id, agent_id)
    actual = None
    if lst["destacado"]:
        actual = {"nivel": lst["destacado_nivel"], "zona_codigo": lst["destacado_zona_codigo"],
                  "tipo": lst["destacado_tipo"],
                  "fecha_fin": lst["destacado_fecha_fin"].isoformat() if lst["destacado_fecha_fin"] else None}
    niveles = {}
    for nivel in ("barrio", "comuna"):
        zona = await zona_del_listing(conn, listing_id, nivel)
        if zona is None:
            continue
        es_pref = await _es_preferente(conn, agent_id, nivel, zona)
        gratis_usado = await conn.fetchval(
            "SELECT id::text FROM public.listing WHERE agent_id = $1 AND destacado AND destacado_tipo = 'gratis' "
            "AND destacado_nivel = $2 AND destacado_zona_codigo = $3 AND operacion::text = $4 LIMIT 1",
            agent_id, nivel, zona, lst["operacion"],
        )
        pago_usados = await conn.fetchval(
            "SELECT count(*) FROM public.listing WHERE destacado AND destacado_tipo = 'pago' "
            "AND destacado_nivel = $1 AND destacado_zona_codigo = $2",
            nivel, zona,
        )
        nombre = await _nombre_zona(conn, nivel, zona)
        niveles[nivel] = {
            "zona_codigo": zona, "zona_nombre": nombre,
            "es_preferente": es_pref,
            # gratis disponible: es preferente y su crédito no está en OTRO listing
            "gratis_disponible": bool(es_pref and (gratis_usado is None or gratis_usado == str(listing_id))),
            "cupo_pago_restante": max(0, await cupo_pago(conn, nivel) - int(pago_usados or 0)),
            "precio_mensual": await precio(conn, nivel, zona),
        }
    return {"listing_id": str(listing_id), "operacion": lst["operacion"], "actual": actual, "niveles": niveles}


async def _nombre_zona(conn, nivel: str, zona: str) -> str | None:
    if nivel == "barrio":
        return await conn.fetchval("SELECT INITCAP(LOWER(nombre)) FROM raw.barrios WHERE id = $1",
                                   int(zona) if zona.isdigit() else -1)
    from api.routers.admin import _PSEUDO_COMUNA_A_MUNICIPIO
    if zona in _PSEUDO_COMUNA_A_MUNICIPIO:
        return _PSEUDO_COMUNA_A_MUNICIPIO[zona].title()
    r = await conn.fetchval(
        "SELECT INITCAP(LOWER(b.comuna)) FROM analytics.barrios_cd bc JOIN raw.barrios b ON b.id = bc.barrio_id "
        "WHERE bc.cd_comuna::text = $1 LIMIT 1", zona)
    return f"Comuna {r}" if r else f"Comuna {zona}"


# ── Cron (Dockerfile.cron, diario) — carril recurrente ────────────────────────
async def vencer_destacados(conn) -> int:
    """Baja los destacados de PAGO vencidos (fecha_fin < hoy). Idempotente."""
    r = await conn.execute(
        f"UPDATE public.listing SET {_LIMPIAR}, updated_at = NOW() "
        "WHERE destacado AND destacado_tipo = 'pago' "
        "AND destacado_fecha_fin IS NOT NULL AND destacado_fecha_fin < CURRENT_DATE"
    )
    return int(r.split()[-1])


async def sincronizar_gratis(conn) -> int:
    """Baja los destacados GRATIS cuyo agente ya NO es preferente activo en esa
    (nivel, zona). Idempotente. Espejo conceptual de vencer_slots."""
    r = await conn.execute(
        f"UPDATE public.listing l SET {_LIMPIAR}, updated_at = NOW() "
        "WHERE l.destacado AND l.destacado_tipo = 'gratis' AND NOT EXISTS ("
        "  SELECT 1 FROM realtor_preferido_slot s WHERE s.agent_id = l.agent_id "
        "    AND s.zona_nivel = l.destacado_nivel AND s.zona_codigo = l.destacado_zona_codigo "
        "    AND s.estado = 'activo' AND (s.fecha_fin IS NULL OR s.fecha_fin >= CURRENT_DATE))"
    )
    return int(r.split()[-1])
