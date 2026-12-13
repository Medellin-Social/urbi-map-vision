"""Tipos de agente (member/certified/preferred/casa) calculados en SQL.

Extraído tal cual de api/routers/listings.py (dic 2026) para que lo usen el listado
de listings y el directorio de agentes (api/routers/listings_agentes.py) sin import
circular. listings.py lo re-exporta con los mismos nombres.
"""
import json
from typing import Optional

from fastapi import HTTPException

# ── Tipos de agente (multi, calculados EN VIVO) ───────────────────────────────
# Un agente puede tener varios tipos a la vez y cambian con el tiempo (pago que
# vence, certificación), por eso NO se guardan: se derivan en cada query con el
# mismo criterio que realtor_preferido_service.sincronizar_tier:
#   preferred = slot de PAGO activo y vigente en realtor_preferido_slot
#   certified = agent.certificado
#   casa      = agent.es_realtor_casa (realtor de la casa, relleno gratis)
#   member    = Agente registrado: cuenta activa (registro gratis) y ni certified,
#               ni preferred, ni casa
AGENTE_TIPOS = ("member", "certified", "preferred", "casa")


def _agente_tipos_sql(a: str = "a") -> str:
    """SQL text[] con los tipos vigentes del agente `a` (NULL si `a` no existe)."""
    pref = (f"EXISTS (SELECT 1 FROM realtor_preferido_slot _rps WHERE _rps.agent_id = {a}.id "
            f"AND _rps.tipo = 'pago' AND _rps.estado = 'activo' "
            f"AND (_rps.fecha_fin IS NULL OR _rps.fecha_fin >= CURRENT_DATE))")
    cert = f"COALESCE({a}.certificado, false)"
    return (
        f"CASE WHEN {a}.id IS NULL THEN NULL ELSE array_remove(ARRAY["
        f"CASE WHEN NOT {cert} AND NOT {pref} AND NOT COALESCE({a}.es_realtor_casa, false) THEN 'member' END, "
        f"CASE WHEN {cert} THEN 'certified' END, "
        f"CASE WHEN {pref} THEN 'preferred' END, "
        f"CASE WHEN COALESCE({a}.es_realtor_casa, false) THEN 'casa' END"
        f"]::text[], NULL) END"
    )


def _preferente_zonas_sql(a: str = "a") -> str:
    """JSON [{nivel, nombre}] de los cupos PAGADOS vigentes de Realtor Preferido del
    agente `a` -> etiqueta "Agente preferente de barrio · Laureles". Los cupos 'gratis'
    (realtor de la casa) no son la distinción de pago y no aparecen aquí."""
    return (
        f"(SELECT COALESCE(json_agg(json_build_object('nivel', _pz.zona_nivel, 'nombre', "
        f"CASE _pz.zona_nivel WHEN 'barrio' THEN (SELECT _b.nombre FROM raw.barrios _b "
        f"WHERE _b.id::text = _pz.zona_codigo) ELSE (SELECT _b.comuna FROM raw.barrios _b "
        f"JOIN analytics.barrios_cd _bc ON _bc.barrio_id = _b.id WHERE _bc.cd_comuna::text = _pz.zona_codigo "
        f"LIMIT 1) END) ORDER BY _pz.zona_nivel DESC, _pz.zona_codigo), '[]'::json)::text "
        f"FROM realtor_preferido_slot _pz WHERE _pz.agent_id = {a}.id AND _pz.tipo = 'pago' "
        f"AND _pz.estado = 'activo' AND (_pz.fecha_fin IS NULL OR _pz.fecha_fin >= CURRENT_DATE))"
    )


def _parse_preferente(v) -> list[dict]:
    if not v:
        return []
    try:
        return [z for z in (json.loads(v) if isinstance(v, str) else v) if z.get("nombre")]
    except (ValueError, TypeError):
        return []


def _norm_agente_tipos(tipos: Optional[list[str]]) -> Optional[list[str]]:
    """Valida/normaliza el filtro ?tipo_agente=. None = sin filtro."""
    if not tipos:
        return None
    vals = sorted({t.strip().lower() for t in tipos if t and t.strip()})
    bad = [t for t in vals if t not in AGENTE_TIPOS]
    if bad:
        raise HTTPException(status_code=422, detail=f"tipo_agente inválido: {', '.join(bad)} (use {', '.join(AGENTE_TIPOS)})")
    return vals or None
