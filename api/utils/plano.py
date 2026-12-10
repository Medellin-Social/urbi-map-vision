"""Plano del inmueble en listing.caracteristicas: qué puede ver el público.

  floorplan      dibujo editable ({..., auto: true} = estimado por el sistema)
  plano_url      foto del plano (solo la escribe POST /realtor/listings/{id}/plano)
  mostrar_plano  casilla del realtor: sin su visto bueno no se publica
Misma regla en el front: planoPublico (src/lib/floorplan.ts).
"""
from __future__ import annotations


def plano_visible(c: dict) -> bool:
    flag = c.get("mostrar_plano")
    if isinstance(flag, bool):
        return flag
    # Avisos de antes de la casilla: vale el dibujo que el realtor ya había confirmado.
    fp = c.get("floorplan")
    return not c.get("plano_url") and isinstance(fp, dict) and fp.get("auto") is not True


def sin_plano_oculto(c: dict | None) -> dict | None:
    """Copia de caracteristicas para respuestas públicas, sin el plano si no está aprobado."""
    if not isinstance(c, dict) or plano_visible(c):
        return c
    return {k: v for k, v in c.items() if k not in ("floorplan", "plano_url")}
