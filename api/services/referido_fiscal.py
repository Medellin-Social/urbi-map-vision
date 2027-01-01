"""Datos fiscales y de cobro de afiliados y embajadores (uno por persona).

Para pagarle a alguien hay que saber quién es (documento, país, dirección) y a dónde enviarle el
dinero. Lo llena la propia persona en su panel. El panel NUNCA recibe de vuelta el número de
documento ni el de cuenta completos (solo los últimos 4 dígitos); el equipo los ve completos, con
registro en el audit log, solo cuando va a pagar.

«Completos» = lo mínimo para pagar: tipo de persona, país, documento, dirección, ciudad y una forma de
cobro (la que la persona eligió en su perfil, o un número de cuenta). Si es persona jurídica, también la
razón social. Mientras falten datos las comisiones se acumulan pero no se pagan: no se pierden.

Módulo hoja: solo depende de utilidades, así lo pueden usar el router de la cuenta, la consola y el
servicio de pagos sin import circular.
"""
import re
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator

from api.utils.urls import require_plain_text

TIPOS_PERSONA = ("natural", "juridica")
TIPOS_DOCUMENTO = ("CC", "CE", "NIT", "PASAPORTE", "TAX_ID", "OTRO")
TIPOS_CUENTA = ("ahorros", "corriente", "billetera", "paypal")

_DOC = re.compile(r"^[A-Za-z0-9.\- ]{3,40}$")
_CUENTA = re.compile(r"^[\w.\-@+ ]{3,80}$")

_CAMPOS = ("tipo_persona", "pais", "tipo_documento", "numero_documento", "razon_social", "direccion",
           "ciudad", "banco", "tipo_cuenta", "numero_cuenta", "titular")


class DatosFiscalesIn(BaseModel):
    tipo_persona: Literal["natural", "juridica"]
    pais: str = Field("CO", min_length=2, max_length=2)
    tipo_documento: Literal["CC", "CE", "NIT", "PASAPORTE", "TAX_ID", "OTRO"]
    # Vacío = dejar el que ya está guardado (la pantalla solo lo muestra enmascarado).
    numero_documento: str = Field("", max_length=40)
    razon_social: Optional[str] = Field(None, max_length=200)
    direccion: Optional[str] = Field(None, max_length=200)
    ciudad: Optional[str] = Field(None, max_length=100)
    banco: Optional[str] = Field(None, max_length=100)
    tipo_cuenta: Optional[Literal["ahorros", "corriente", "billetera", "paypal"]] = None
    numero_cuenta: str = Field("", max_length=80)   # vacío = dejar el que ya está
    titular: Optional[str] = Field(None, max_length=200)

    _v_rs = field_validator("razon_social")(require_plain_text(200))
    _v_dir = field_validator("direccion")(require_plain_text(200))
    _v_ciu = field_validator("ciudad")(require_plain_text(100))
    _v_ban = field_validator("banco")(require_plain_text(100))
    _v_tit = field_validator("titular")(require_plain_text(200))

    @field_validator("pais")
    @classmethod
    def _pais(cls, v: str) -> str:
        v = (v or "").strip().upper()
        if not re.fullmatch(r"[A-Z]{2}", v):
            raise ValueError("El país va con dos letras, por ejemplo CO")
        return v

    @field_validator("numero_documento")
    @classmethod
    def _doc(cls, v: str) -> str:
        v = (v or "").strip()
        if v and not _DOC.match(v):
            raise ValueError("El número de documento solo lleva letras, números, puntos y guiones")
        return v

    @field_validator("numero_cuenta")
    @classmethod
    def _cuenta(cls, v: str) -> str:
        v = (v or "").strip()
        if v and not _CUENTA.match(v):
            raise ValueError("El número de cuenta tiene caracteres que no reconocemos")
        return v


def mascara(valor: Optional[str]) -> Optional[str]:
    """Últimos 4 caracteres; el resto se oculta. None si no hay valor."""
    if not valor:
        return None
    return "••••" + valor[-4:] if len(valor) > 4 else "••••"


def faltan(fila, pago_metodo: Optional[str] = None) -> list[str]:
    """Campos que faltan para poder pagar. `fila` = registro de referido_datos_fiscales o None;
    `pago_metodo` = la forma de cobro que la persona eligió en su perfil."""
    if fila is None:
        return ["tipo_persona", "pais", "tipo_documento", "numero_documento", "direccion", "ciudad",
                "forma_de_cobro"]
    f = []
    for c in ("tipo_persona", "pais", "tipo_documento", "numero_documento", "direccion", "ciudad"):
        if not (fila[c] or "").strip():
            f.append(c)
    if fila["tipo_persona"] == "juridica" and not (fila["razon_social"] or "").strip():
        f.append("razon_social")
    if not pago_metodo and not (fila["numero_cuenta"] or "").strip():
        f.append("forma_de_cobro")
    return f


def estado(fila, pago_metodo: Optional[str] = None) -> str:
    """'incompletos' | 'completos' | 'verificados' (el equipo los revisó)."""
    if faltan(fila, pago_metodo):
        return "incompletos"
    return "verificados" if fila["verificado_at"] is not None else "completos"


async def programa_y_cobro(conn, usuario_id: int) -> Optional[dict]:
    """A qué programa pertenece la persona y cómo eligió cobrar. None si no es afiliado ni embajador."""
    emb = await conn.fetchrow(
        "SELECT pago_metodo, pago_detalle FROM public.embajadores WHERE usuario_id = $1", usuario_id)
    afi = await conn.fetchrow(
        "SELECT pago_metodo, pago_detalle FROM public.afiliados WHERE usuario_id = $1", usuario_id)
    if not emb and not afi:
        return None
    base = emb or afi
    return {"programa": "embajador" if emb else "afiliado",
            "pago_metodo": (emb and emb["pago_metodo"]) or (afi and afi["pago_metodo"]) or None,
            "pago_detalle": base["pago_detalle"]}


async def leer(conn, usuario_id: int):
    return await conn.fetchrow("SELECT * FROM public.referido_datos_fiscales WHERE usuario_id = $1", usuario_id)


async def vista_panel(conn, usuario_id: int) -> Optional[dict]:
    """Lo que ve la propia persona: sin números completos."""
    p = await programa_y_cobro(conn, usuario_id)
    if p is None:
        return None
    fila = await leer(conn, usuario_id)
    from api.services.referido_comun import PAGO_MINIMO_USD
    datos = None
    if fila is not None:
        datos = {
            "tipo_persona": fila["tipo_persona"], "pais": fila["pais"], "tipo_documento": fila["tipo_documento"],
            "numero_documento_mask": mascara(fila["numero_documento"]), "razon_social": fila["razon_social"],
            "direccion": fila["direccion"], "ciudad": fila["ciudad"], "banco": fila["banco"],
            "tipo_cuenta": fila["tipo_cuenta"], "numero_cuenta_mask": mascara(fila["numero_cuenta"]),
            "titular": fila["titular"],
        }
    pendientes = faltan(fila, p["pago_metodo"])
    return {
        "programa": p["programa"], "completos": not pendientes, "faltan": pendientes,
        "verificado": bool(fila is not None and fila["verificado_at"] is not None and not pendientes),
        "datos": datos, "minimo_pago_usd": PAGO_MINIMO_USD,
    }


class FiscalError(Exception):
    def __init__(self, status: int, mensaje: str):
        super().__init__(mensaje)
        self.status = status


async def guardar(conn, usuario_id: int, d: DatosFiscalesIn) -> None:
    """Crea o actualiza los datos de la persona. Un cambio en documento o cuenta quita la verificación."""
    if await programa_y_cobro(conn, usuario_id) is None:
        raise FiscalError(403, "Solo los afiliados y embajadores guardan datos para recibir pagos.")
    actual = await leer(conn, usuario_id)
    doc = d.numero_documento or (actual["numero_documento"] if actual else "")
    if not doc:
        raise FiscalError(422, "Escribe el número de documento.")
    cuenta = d.numero_cuenta or (actual["numero_cuenta"] if actual else None)
    cambio_sensible = actual is not None and (
        doc != actual["numero_documento"] or (cuenta or None) != actual["numero_cuenta"]
        or d.tipo_documento != actual["tipo_documento"] or d.pais != actual["pais"])
    await conn.execute(
        """
        INSERT INTO public.referido_datos_fiscales
            (usuario_id, tipo_persona, pais, tipo_documento, numero_documento, razon_social, direccion,
             ciudad, banco, tipo_cuenta, numero_cuenta, titular)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
        ON CONFLICT (usuario_id) DO UPDATE SET
            tipo_persona = EXCLUDED.tipo_persona, pais = EXCLUDED.pais,
            tipo_documento = EXCLUDED.tipo_documento, numero_documento = EXCLUDED.numero_documento,
            razon_social = EXCLUDED.razon_social, direccion = EXCLUDED.direccion, ciudad = EXCLUDED.ciudad,
            banco = EXCLUDED.banco, tipo_cuenta = EXCLUDED.tipo_cuenta, numero_cuenta = EXCLUDED.numero_cuenta,
            titular = EXCLUDED.titular, updated_at = NOW(),
            verificado_por = CASE WHEN $13 THEN NULL ELSE referido_datos_fiscales.verificado_por END,
            verificado_at = CASE WHEN $13 THEN NULL ELSE referido_datos_fiscales.verificado_at END
        """,
        usuario_id, d.tipo_persona, d.pais, d.tipo_documento, doc,
        d.razon_social if d.tipo_persona == "juridica" else None, d.direccion, d.ciudad, d.banco,
        d.tipo_cuenta, cuenta, d.titular, cambio_sensible)


async def vista_admin(conn, usuario_id: int) -> dict:
    """Datos completos para quien va a pagar. El llamador deja el registro en el audit log."""
    fila = await leer(conn, usuario_id)
    p = await programa_y_cobro(conn, usuario_id) or {"pago_metodo": None, "pago_detalle": None}
    base = {c: (fila[c] if fila is not None else None) for c in _CAMPOS}
    return {**base, "verificado": bool(fila is not None and fila["verificado_at"] is not None),
            "pago_metodo": p["pago_metodo"], "pago_detalle": p["pago_detalle"]}


async def verificar(conn, usuario_id: int, admin_email: str) -> None:
    fila = await leer(conn, usuario_id)
    if fila is None:
        raise FiscalError(404, "Esta persona todavía no dejó sus datos fiscales.")
    await conn.execute(
        "UPDATE public.referido_datos_fiscales SET verificado_por = $2, verificado_at = NOW() WHERE usuario_id = $1",
        usuario_id, admin_email)
