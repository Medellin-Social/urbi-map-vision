"""Plano del inmueble en listing.caracteristicas: qué puede ver el público.

  floorplan      dibujo editable ({..., auto: true} = estimado por el sistema)
  plano_url      foto del plano (solo la escribe POST /realtor/listings/{id}/plano)
  mostrar_plano  casilla del realtor: sin su visto bueno no se publica
  tour3d         vista 3D del plano + medios por espacio ({rooms: {clave: {foto, video, poster}}}).
                 Beneficio de las agencias con patrocinio de COMUNA activo: el público solo la
                 recibe (con on: true) si el aviso es de una de ellas y el plano dibujado es visible.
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


_MEDIA_KEYS = ("foto", "video", "poster")


def con_tour3d(c: dict | None, habilitado: bool) -> dict | None:
    """Caracteristicas públicas con la vista 3D resuelta. Llamar DESPUÉS de sin_plano_oculto.

    Solo queda `tour3d` (con on: true) si la agencia tiene el beneficio y hay un plano dibujado
    visible (una foto del plano no se puede levantar en 3D). En cualquier otro caso se quita,
    para que el front no dependa de recordar la regla.
    """
    if not isinstance(c, dict):
        return c
    out = {k: v for k, v in c.items() if k != "tour3d"}
    fp = c.get("floorplan")
    if not habilitado or not isinstance(fp, dict) or c.get("plano_url"):
        return out
    guardado = c.get("tour3d") if isinstance(c.get("tour3d"), dict) else {}
    rooms = guardado.get("rooms") if isinstance(guardado.get("rooms"), dict) else {}
    limpio = {}
    for clave, m in rooms.items():
        if not isinstance(m, dict):
            continue
        item = {k: m[k] for k in _MEDIA_KEYS if isinstance(m.get(k), str) and m[k].startswith("https://")}
        if item:
            limpio[str(clave)] = item
    out["tour3d"] = {"on": True, "rooms": limpio}
    return out
