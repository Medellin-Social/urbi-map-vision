"""Perfil editable de afiliados y embajadores (lo edita la propia persona desde su panel).

Una vez aprobada la solicitud, la persona ya tiene cuenta tipo afiliado/embajador y puede ajustar
su perfil: nombre, teléfono, foto, bio, Instagram y cómo quiere recibir sus comisiones. Del
embajador, foto/bio/video salen en la página pública de su barrio: por eso todo pasa por los mismos
validadores de texto y URL que usa el resto del sitio (sin HTML, solo http/https).
"""
import re
from typing import Optional

from pydantic import BaseModel, Field, field_validator

from api.utils.urls import require_plain_text, require_safe_url

PAGO_METODOS = ("transferencia", "nequi", "daviplata", "paypal", "otro")
_IG_HANDLE = re.compile(r"^[A-Za-z0-9._]{1,30}$")
_IG_URL = re.compile(r"^(?:https?://)?(?:www\.)?instagram\.com/([A-Za-z0-9._]{1,30})/?(?:\?.*)?$", re.I)


def _instagram(v: Optional[str]) -> Optional[str]:
    """Acepta @usuario, usuario o el enlace del perfil; guarda solo el usuario."""
    if v is None:
        return None
    v = v.strip()
    if not v:
        return None
    m = _IG_URL.match(v)
    h = m.group(1) if m else v.lstrip("@")
    if not _IG_HANDLE.match(h):
        raise ValueError("Instagram: escribe tu usuario (por ejemplo @tunombre) o el enlace de tu perfil")
    return h


class PerfilIn(BaseModel):
    nombre: str = Field(min_length=1, max_length=120)
    telefono: Optional[str] = Field(None, max_length=30)
    foto_url: Optional[str] = Field(None, max_length=500)
    bio: Optional[str] = Field(None, max_length=600)
    instagram: Optional[str] = Field(None, max_length=120)
    pago_metodo: Optional[str] = Field(None, max_length=20)
    pago_detalle: Optional[str] = Field(None, max_length=300)

    _v_nombre = field_validator("nombre")(require_plain_text(120, required=True))
    _v_tel = field_validator("telefono")(require_plain_text(30))
    _v_foto = field_validator("foto_url")(require_safe_url)
    _v_bio = field_validator("bio")(require_plain_text(600))
    _v_ig = field_validator("instagram")(_instagram)
    _v_pago_detalle = field_validator("pago_detalle")(require_plain_text(300))

    @field_validator("pago_metodo")
    @classmethod
    def _metodo(cls, v):
        v = (v or "").strip().lower() or None
        if v is not None and v not in PAGO_METODOS:
            raise ValueError("Elige una forma de pago de la lista")
        return v


class PerfilEmbajadorIn(PerfilIn):
    video_url: Optional[str] = Field(None, max_length=500)
    _v_video = field_validator("video_url")(require_safe_url)


_TABLA = {"afiliado": "public.afiliados", "embajador": "public.embajadores"}
_CAMPOS = {
    "afiliado": ("foto_url", "bio", "instagram", "pago_metodo", "pago_detalle"),
    "embajador": ("foto_url", "bio", "instagram", "video_url", "pago_metodo", "pago_detalle"),
}


async def leer(conn, tipo: str, usuario_id: int) -> Optional[dict]:
    """Perfil actual, o None si la persona no es afiliado/embajador."""
    cols = ", ".join(f"p.{c}" for c in _CAMPOS[tipo])
    r = await conn.fetchrow(
        f"SELECT u.nombre, u.telefono, {cols} FROM {_TABLA[tipo]} p JOIN usuarios u ON u.id = p.usuario_id "
        "WHERE p.usuario_id = $1", usuario_id)
    if not r:
        return None
    return {"nombre": r["nombre"], "telefono": r["telefono"], **{c: r[c] for c in _CAMPOS[tipo]}}


async def guardar(conn, tipo: str, usuario_id: int, datos: dict) -> Optional[dict]:
    """Guarda el perfil completo (los campos que no vienen quedan vacíos: es un formulario).
    None si la persona no es afiliado/embajador."""
    campos = _CAMPOS[tipo]
    async with conn.transaction():
        sets = ", ".join(f"{c} = ${i + 2}" for i, c in enumerate(campos))
        ok = await conn.fetchval(
            f"UPDATE {_TABLA[tipo]} SET {sets} WHERE usuario_id = $1 RETURNING id",
            usuario_id, *[datos.get(c) for c in campos])
        if ok is None:
            return None
        await conn.execute("UPDATE usuarios SET nombre = $2, telefono = $3 WHERE id = $1",
                           usuario_id, datos["nombre"], datos.get("telefono"))
    return await leer(conn, tipo, usuario_id)
