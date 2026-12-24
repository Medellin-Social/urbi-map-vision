"""Datos de listing.caracteristicas que NO son públicos.

La comisión que se ofrece a los agentes (`comision_pct`) es un acuerdo entre el dueño del aviso
y su realtor: solo el realtor dueño de ese listing la ve. Ni el público, ni otros usuarios, ni
otros agentes en las respuestas públicas del listing (mapa, drawer, página del aviso).

Los flujos de realtor que la muestran a propósito (pool abierto, comparador) tienen su propia
consulta y no pasan por aquí.
"""
from __future__ import annotations

from typing import Any, Optional

CLAVES_SOLO_DUENO = ("comision_pct",)


def es_realtor_dueno(user: Optional[dict], agente_usuario_id: Any) -> bool:
    """True si `user` es el usuario del agente al que pertenece el listing."""
    if not user or agente_usuario_id is None or user.get("id") is None:
        return False
    return str(user["id"]) == str(agente_usuario_id)


def sin_datos_del_dueno(c: dict | None, es_dueno: bool) -> dict | None:
    """Copia de caracteristicas para respuestas públicas, sin los datos que son solo del realtor dueño."""
    if es_dueno or not isinstance(c, dict):
        return c
    return {k: v for k, v in c.items() if k not in CLAVES_SOLO_DUENO}
