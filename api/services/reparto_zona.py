"""Regla ÚNICA de reparto de leads de propietario entre comuna y barrio.

Decidida 2026-12-09 (dueño del producto): la comuna es lo más importante, pero el
realtor de barrio no puede quedarse sin nada (si no, pagar barrio no sirve y nadie
lo compra). Por eso, en cada barrio, los leads se reparten por TURNOS entre los dos
niveles con peso 2:1 a favor de la comuna, y la comuna toma el primer turno:

    turno 0 → comuna · turno 1 → comuna · turno 2 → barrio · turno 3 → comuna …

- Si un nivel no tiene a nadie, el otro recibe todo (y el turno no avanza: no hay
  nada que repartir).
- Dentro de cada nivel se conserva su propia rotación (preferentes: round-robin de
  realtor_preferido_service; patrocinios: el más antiguo con owner activo).
- El turno vive en realtor_preferido_rotacion con zona_nivel = 'mix_preferido' /
  'mix_patrocinio' y zona_codigo = barrio_id (la columna es TEXT libre → sin migración).
- El peso es configurable por env (REPARTO_PESO_COMUNA / REPARTO_PESO_BARRIO) para
  ajustar la proporción sin tocar lógica.
"""
from __future__ import annotations

import os
from typing import Any, Optional

PESO_COMUNA = max(1, int(os.getenv("REPARTO_PESO_COMUNA", "2")))
PESO_BARRIO = max(1, int(os.getenv("REPARTO_PESO_BARRIO", "1")))

CLAVE_PREFERIDO = "mix_preferido"
CLAVE_PATROCINIO = "mix_patrocinio"


def nivel_del_turno(turno: int, hay_comuna: bool, hay_barrio: bool) -> Optional[str]:
    """Nivel al que le toca el lead en este turno. Pura (sin DB) → testeable.

    Con ambos niveles: ciclo de PESO_COMUNA + PESO_BARRIO turnos, los primeros
    PESO_COMUNA son de la comuna. Con uno solo: ese. Sin ninguno: None.
    """
    if hay_comuna and hay_barrio:
        ciclo = PESO_COMUNA + PESO_BARRIO
        return "comuna" if (turno % ciclo) < PESO_COMUNA else "barrio"
    if hay_comuna:
        return "comuna"
    if hay_barrio:
        return "barrio"
    return None


async def comuna_de_barrio(conn: Any, barrio_id: Any) -> Optional[str]:
    """cd_comuna del barrio (mismo join key que zona_cubierta / el pool). None fuera
    de Medellín (municipios sin comunas) → solo compite el nivel barrio."""
    cd = await conn.fetchval(
        "SELECT cd_comuna FROM analytics.barrios_cd WHERE barrio_id::text = $1",
        str(barrio_id),
    )
    return str(cd) if cd is not None else None


async def avanzar_turno(conn: Any, clave: str, barrio_id: Any) -> int:
    """Turno a usar AHORA (0, 1, 2…) y avanza el contador de forma atómica."""
    return int(await conn.fetchval(
        "INSERT INTO realtor_preferido_rotacion (zona_nivel, zona_codigo, contador) VALUES ($1, $2, 1) "
        "ON CONFLICT (zona_nivel, zona_codigo) DO UPDATE SET contador = realtor_preferido_rotacion.contador + 1 "
        "RETURNING contador - 1",
        clave, str(barrio_id),
    ))


async def siguiente_preferido(conn: Any, barrio_id: Any) -> Optional[tuple[dict, str]]:
    """(realtor, nivel) preferido al que le toca el lead del barrio, avanzando los
    turnos (nivel + rotación interna del nivel). None si ningún nivel tiene slots.
    Llamar dentro de una transacción: si el claim del intake falla, el caller revierte."""
    from api.services.realtor_preferido_service import siguiente_realtor, slots_activos

    cd = await comuna_de_barrio(conn, barrio_id)
    hay_comuna = bool(cd) and bool(await slots_activos(conn, "comuna", cd))
    hay_barrio = bool(await slots_activos(conn, "barrio", str(barrio_id)))
    if not (hay_comuna or hay_barrio):
        return None
    turno = await avanzar_turno(conn, CLAVE_PREFERIDO, barrio_id) if (hay_comuna and hay_barrio) else 0
    nivel = nivel_del_turno(turno, hay_comuna, hay_barrio)
    codigo = cd if nivel == "comuna" else str(barrio_id)
    r = await siguiente_realtor(conn, nivel, codigo)
    return (dict(r), nivel) if r else None
