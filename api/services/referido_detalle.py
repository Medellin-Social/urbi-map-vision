"""Detalle de referidos para los paneles de afiliado y embajador.

Convierte filas "usuario X pagó producto Y" en algo que se pueda mirar y abrir: el agente
(perfil público), los negocios que registró, y la entidad pagada (negocio destacado, evento
destacado, zona de realtor preferido, plan). Solo AGREGA campos al panel; es best-effort —
si una consulta falla, el panel sigue funcionando con lo básico (nunca levanta).
"""
import logging
from collections import defaultdict
from datetime import datetime
from typing import Any, Iterable, Optional

logger = logging.getLogger(__name__)

PRODUCTO_LABEL = {
    "negocio_featured": "Negocio destacado",
    "evento_destacado": "Evento destacado",
    "suscripcion": "Suscripción",
    "realtor_slot": "Agente preferido de zona",
    "plan": "Plan",
    "certificacion": "Certificación de agente",
    "inmueble_destacado": "Inmueble destacado",
    "zona_patrocinada": "Zona patrocinada",
    "vista_3d": "Vista 3D",
}
# Planes de /planes que se pagan por GHL (producto_ref de los pagos 'plan').
PLAN_NOMBRE = {"hot_spot": "Hot Spot", "business_pro": "Business Pro", "deal": "Deal", "listing_member": "Listing Member"}
# Productos cuyo producto_ref es una zona "barrio:<id>" / "comuna:<codigo>".
PRODUCTOS_DE_ZONA = ("realtor_slot", "zona_patrocinada")


def _ints(vals: Iterable[Any]) -> list[int]:
    out: list[int] = []
    for v in vals:
        if v is None:
            continue
        s = str(v)
        if s.isdigit():
            out.append(int(s))
    return sorted(set(out))


async def perfiles_por_usuario(conn, usuario_ids: Iterable[Optional[int]]) -> dict[int, dict]:
    """usuario_id → {"agente": {...}|None, "negocios": [{...}]} (lo que ese usuario es en la plataforma)."""
    ids = [u for u in set(usuario_ids) if u is not None]
    out: dict[int, dict] = {u: {"agente": None, "negocios": []} for u in ids}
    if not ids:
        return out
    try:
        rows = await conn.fetch(
            "SELECT a.usuario_id, a.id::text AS id, a.slug, a.nombre, a.foto_url, a.estado, "
            "(SELECT ag.nombre FROM agency_member am JOIN agency ag ON ag.id = am.agency_id "
            "  WHERE am.agent_id = a.id LIMIT 1) AS agencia "
            "FROM agent a WHERE a.usuario_id = ANY($1::bigint[])", ids)
        for r in rows:
            out[r["usuario_id"]]["agente"] = {
                "id": r["id"], "slug": r["slug"], "nombre": r["nombre"],
                "foto_url": r["foto_url"], "agencia": r["agencia"], "estado": r["estado"],
            }
    except Exception as e:  # noqa: BLE001
        logger.warning("referido_detalle.agentes falló: %s", e)
    try:
        rows = await conn.fetch(
            "SELECT t.subido_por, t.id, t.nombre, t.categoria, t.activo, t.barrio_id, "
            "b.nombre AS barrio_nombre "
            "FROM public.tiendas t LEFT JOIN raw.barrios b ON b.id = t.barrio_id "
            "WHERE t.subido_por = ANY($1::bigint[]) ORDER BY t.created_at DESC", ids)
        for r in rows:
            out[r["subido_por"]]["negocios"].append({
                "id": r["id"], "nombre": r["nombre"], "categoria": r["categoria"],
                "activo": r["activo"], "barrio_id": r["barrio_id"], "barrio_nombre": r["barrio_nombre"],
            })
    except Exception as e:  # noqa: BLE001
        logger.warning("referido_detalle.negocios falló: %s", e)
    return out


async def entidades_producto(conn, pares: Iterable[tuple[Optional[str], Optional[str]]]) -> dict[tuple, dict]:
    """(producto_tipo, producto_ref) → entidad pagada. Una consulta por tipo (sin N+1)."""
    pares = [(t, r) for t, r in set(pares) if t]
    out: dict[tuple, dict] = {}

    for t, r in pares:
        if t == "suscripcion":
            out[(t, r)] = {"tipo": "plan", "nombre": r}
        elif t == "plan":
            out[(t, r)] = {"tipo": "plan", "nombre": PLAN_NOMBRE.get(r or "", r)}

    ids_tienda = _ints(r for t, r in pares if t == "negocio_featured")
    if ids_tienda:
        try:
            rows = await conn.fetch(
                "SELECT t.id, t.nombre, t.categoria, t.barrio_id, b.nombre AS barrio_nombre "
                "FROM public.tiendas t LEFT JOIN raw.barrios b ON b.id = t.barrio_id "
                "WHERE t.id = ANY($1::bigint[])", ids_tienda)
            for r in rows:
                out[("negocio_featured", str(r["id"]))] = {
                    "tipo": "negocio", "id": r["id"], "nombre": r["nombre"], "categoria": r["categoria"],
                    "barrio_id": r["barrio_id"], "barrio_nombre": r["barrio_nombre"]}
        except Exception as e:  # noqa: BLE001
            logger.warning("referido_detalle.tiendas falló: %s", e)

    ids_evento = _ints(r for t, r in pares if t == "evento_destacado")
    if ids_evento:
        try:
            rows = await conn.fetch(
                "SELECT e.id, e.titulo, e.fecha_inicio::text AS fecha, e.barrio_id, b.nombre AS barrio_nombre "
                "FROM public.eventos e LEFT JOIN raw.barrios b ON b.id = e.barrio_id "
                "WHERE e.id = ANY($1::bigint[])", ids_evento)
            for r in rows:
                out[("evento_destacado", str(r["id"]))] = {
                    "tipo": "evento", "id": r["id"], "nombre": r["titulo"], "fecha": r["fecha"],
                    "barrio_id": r["barrio_id"], "barrio_nombre": r["barrio_nombre"]}
        except Exception as e:  # noqa: BLE001
            logger.warning("referido_detalle.eventos falló: %s", e)

    zonas = [(t, r) for t, r in pares if t in PRODUCTOS_DE_ZONA and r and ":" in r]
    ids_barrio = _ints(r.split(":", 1)[1] for _, r in zonas if r.startswith("barrio:"))
    nombres_barrio: dict[int, str] = {}
    if ids_barrio:
        try:
            rows = await conn.fetch("SELECT id, nombre FROM raw.barrios WHERE id = ANY($1::bigint[])", ids_barrio)
            nombres_barrio = {r["id"]: r["nombre"] for r in rows}
        except Exception as e:  # noqa: BLE001
            logger.warning("referido_detalle.zonas falló: %s", e)
    for t, r in zonas:
        nivel, codigo = r.split(":", 1)
        if nivel == "barrio" and codigo.isdigit():
            nombre = nombres_barrio.get(int(codigo)) or f"Barrio {codigo}"
        else:
            nombre = f"Comuna {codigo}"
        out[(t, r)] = {"tipo": "zona", "nivel": nivel, "codigo": codigo, "nombre": nombre,
                       "barrio_id": int(codigo) if nivel == "barrio" and codigo.isdigit() else None}
    return out


def _iso(v: Optional[datetime]) -> Optional[str]:
    return v.isoformat() if v else None


async def detalle_referidos(conn, filas: list[dict]) -> list[dict]:
    """filas: dicts con usuario_id, producto_tipo, producto_ref. Devuelve, en el mismo orden,
    los campos nuevos a mezclar en cada item del panel."""
    try:
        perfiles = await perfiles_por_usuario(conn, (f.get("usuario_id") for f in filas))
        ents = await entidades_producto(conn, ((f.get("producto_tipo"), f.get("producto_ref")) for f in filas))
    except Exception as e:  # noqa: BLE001
        logger.warning("referido_detalle falló: %s", e)
        return [{} for _ in filas]
    out = []
    for f in filas:
        p = perfiles.get(f.get("usuario_id")) or {"agente": None, "negocios": []}
        tipo = f.get("producto_tipo")
        out.append({
            "producto_label": PRODUCTO_LABEL.get(tipo, tipo),
            "producto_ref": f.get("producto_ref"),
            "entidad": ents.get((tipo, f.get("producto_ref"))),
            "agente": p["agente"],
            "negocios": p["negocios"],
            "tipo_cuenta": "agente" if p["agente"] else ("negocio" if p["negocios"] else "usuario"),
            "usuario_desde": _iso(f.get("usuario_desde")),
        })
    return out


def pago_vigente(r) -> bool:
    """Un pago cuenta como «pagando» si el cliente pagó, no se anuló, no fue un reembolso y no lo reembolsaron."""
    return (r["estado"] == "pagado" and r["liquidacion"] != "anulada"
            and r["pago_tipo"] != "ajuste" and r["reembolsado_at"] is None)


def contar_personas(filas, meses: int = 6) -> dict:
    """Conteo de PERSONAS de un referidor sobre TODO su libro (no sobre las últimas N filas que muestra la
    lista). `filas`: created_at, estado, es_atribucion, referido_usuario_id, liquidacion, pago_tipo,
    reembolsado_at. total = personas atribuidas; pagados = personas distintas con algún pago vigente;
    pagos = pagos vigentes (renovaciones incluidas)."""
    filas = list(filas)
    total = sum(1 for r in filas if r["es_atribucion"])
    pagadores = {r["referido_usuario_id"] for r in filas if pago_vigente(r)}
    return {
        "total": total,
        "pendientes": sum(1 for r in filas if r["es_atribucion"] and r["estado"] == "pendiente"),
        "pagados": len(pagadores),
        "pagos": sum(1 for r in filas if pago_vigente(r)),
        "conversion_pct": round(100 * len(pagadores) / total) if total else None,
        "por_mes": serie_mensual(
            ((r["created_at"], "pagado" if pago_vigente(r) else "otro", r["es_atribucion"]) for r in filas), meses),
    }


def serie_mensual(fechas_estado: Iterable[tuple[Optional[datetime], str, bool]], meses: int = 6) -> list[dict]:
    """[(fecha, estado, es_atribucion)] → últimos `meses` meses con registros y pagos (para el gráfico)."""
    hoy = datetime.utcnow()
    claves: list[str] = []
    y, m = hoy.year, hoy.month
    for _ in range(meses):
        claves.append(f"{y:04d}-{m:02d}")
        m -= 1
        if m == 0:
            y, m = y - 1, 12
    claves.reverse()
    reg: dict[str, int] = defaultdict(int)
    pag: dict[str, int] = defaultdict(int)
    for fecha, estado, es_atrib in fechas_estado:
        if not fecha:
            continue
        k = f"{fecha.year:04d}-{fecha.month:02d}"
        if es_atrib:
            reg[k] += 1
        if estado == "pagado":
            pag[k] += 1
    return [{"mes": k, "registros": reg[k], "pagos": pag[k]} for k in claves]
