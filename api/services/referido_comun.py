"""Reglas comunes de afiliados y embajadores: esquema de comisión, UTM y códigos reservados.

Módulo hoja (no importa routers ni otros services) → lo pueden usar los dos services, el
router público y la consola sin riesgo de import circular.

ESQUEMA DE COMISIÓN (no está decidido del todo; se deja el que anuncian las páginas):
- afiliado  → 50% del primer pago del referido + 10% de cada pago siguiente.
- embajador → 50% del primer pago + 15% de cada pago siguiente (referido directo), y 5% de lo
              que se venda en su barrio aunque no lo haya traído él (override).
Para cambiarlo basta editar ESQUEMA / OVERRIDE_PCT: nada más guarda porcentajes fijos.
Cada fila del libro guarda el % con que se calculó, así que un cambio futuro no reescribe lo
ya generado.
"""
import re
from typing import Optional

ESQUEMA = {
    "afiliado": {"primero": 50.0, "recurrente": 10.0},
    "embajador": {"primero": 50.0, "recurrente": 15.0},
}
OVERRIDE_PCT = 5.0

PAGO_TIPOS = ("primero", "recurrente", "override")


def porcentaje(tipo_referidor: str, pago_tipo: str) -> float:
    """% de comisión para (afiliado|embajador, primero|recurrente|override)."""
    if pago_tipo == "override":
        return OVERRIDE_PCT
    return ESQUEMA[tipo_referidor][pago_tipo]


def calcular(tipo_referidor: str, pago_tipo: str,
             monto_usd: Optional[float]) -> tuple[float, Optional[float]]:
    """Devuelve (pct, comision_usd). comision_usd es None si no se conoce el monto del pago
    (queda 'falta monto' para que el equipo lo complete en la consola)."""
    pct = porcentaje(tipo_referidor, pago_tipo)
    if monto_usd is None:
        return pct, None
    return pct, round(float(monto_usd) * pct / 100.0, 2)


def esquema_publico(tipo_referidor: str) -> dict:
    """Lo que ven los paneles: cuánto gana por primer pago, por recurrente y por override."""
    e = ESQUEMA[tipo_referidor]
    out = {"primero_pct": e["primero"], "recurrente_pct": e["recurrente"]}
    if tipo_referidor == "embajador":
        out["override_pct"] = OVERRIDE_PCT
    return out


# ── UTM / origen del enlace ────────────────────────────────────────────────────
_META_CLAVES = ("utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term",
                "landing", "via", "ref_tipo")
_META_MAX = 200
_META_VALOR = re.compile(r"[^\w\-.:/ @+%]", re.UNICODE)


def limpiar_meta(meta: Optional[dict]) -> Optional[dict]:
    """Deja solo claves conocidas, valores cortos y sin caracteres raros. None si queda vacío.
    Viene del navegador del visitante: nunca se guarda tal cual."""
    if not isinstance(meta, dict):
        return None
    out = {}
    for k in _META_CLAVES:
        v = meta.get(k)
        if v is None or isinstance(v, (dict, list)):
            continue
        v = _META_VALOR.sub("", str(v)).strip()[:_META_MAX]
        if v:
            out[k] = v
    return out or None


# ── Códigos reservados ─────────────────────────────────────────────────────────
# El enlace corto es medellinsocial.com/<codigo>: un código no puede tapar una página del sitio.
# tests/test_referidos_comisiones.py compara esta lista contra src/routes para que no quede vieja.
RUTAS_SITIO = frozenset({
    "para",
    "afiliado", "agentes", "barrio", "blog", "calculadora", "comparador", "comunidad",
    "conectar-agente", "descubre", "consola", "demo-hero", "dev", "embajador", "eventos", "forgot-password",
    "cupon", "listing", "local-business", "login", "map", "mas-informacion", "mis-propiedades",
    "negocio", "negocios", "onboarding", "panel-x9k2", "pasantias", "perfil", "planes", "politica-cookies",
    "politica-privacidad", "publicar", "real-estate", "realtor", "register", "reset-password",
    "simulador", "solicitudes", "stores", "suscribirse", "suscripcion", "terminos", "vender",
    "verify-email",
})
OTROS_RESERVADOS = frozenset({
    "api", "admin", "assets", "static", "public", "data", "brand", "hero", "partners",
    "favicon", "favicon.svg", "robots", "robots.txt", "sitemap", "sitemap.xml", "og-image",
    "www", "app", "home", "inicio", "index", "ref", "go", "ayuda", "contacto", "soporte",
    "medellin", "medellinsocial", "social", "urbi", "oxford", "oxfordroad", "ghl", "webhook",
    "webhooks", "docs", "status", "health", "null", "undefined", "test", "demo", "mapa",
    "precios", "pricing", "blog", "empleo", "prensa", "nosotros", "about", "legal",
})
RESERVADOS = RUTAS_SITIO | OTROS_RESERVADOS

_CODIGO_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{2,29}$")


def codigo_reservado(codigo: str) -> bool:
    return (codigo or "").strip().lower() in RESERVADOS


def codigo_valido(codigo: str) -> bool:
    """3 a 30 caracteres: letras minúsculas, números, guion y guion bajo (apto para una URL)."""
    return bool(_CODIGO_RE.match((codigo or "").strip().lower()))


# ── Libro de comisiones: lectura común a los dos paneles ───────────────────────
_LIBRO = {
    "afiliado": ("public.afiliado_referido", "afiliado_id"),
    "embajador": ("public.embajador_comision", "embajador_id"),
}


def _usd(v) -> float:
    return round(float(v or 0), 2)


async def ganancias(conn, tipo_referidor: str, persona_id: int) -> dict:
    """Resumen en USD de lo que lleva ganado un afiliado/embajador.
    por_cobrar: ventas ya pagadas por el cliente que aún no se le liquidan; cobrado: ya liquidado;
    sin_monto: ventas cuyo valor aún no está registrado (cuando se complete, entran a por_cobrar)."""
    tabla, col = _LIBRO[tipo_referidor]
    r = await conn.fetchrow(
        f"SELECT "
        f"COALESCE(SUM(comision_usd) FILTER (WHERE liquidacion = 'por_pagar'), 0) AS por_cobrar, "
        f"COALESCE(SUM(comision_usd) FILTER (WHERE liquidacion = 'pagada'), 0) AS cobrado, "
        f"COUNT(*) FILTER (WHERE liquidacion = 'por_pagar' AND comision_usd IS NULL) AS sin_monto, "
        f"COUNT(*) FILTER (WHERE liquidacion IN ('por_pagar','pagada')) AS ventas "
        f"FROM {tabla} WHERE {col} = $1",
        persona_id,
    )
    por_cobrar, cobrado = _usd(r["por_cobrar"]), _usd(r["cobrado"])
    return {
        "total_usd": round(por_cobrar + cobrado, 2),
        "por_cobrar_usd": por_cobrar,
        "cobrado_usd": cobrado,
        "sin_monto": int(r["sin_monto"] or 0),
        "ventas": int(r["ventas"] or 0),
    }
