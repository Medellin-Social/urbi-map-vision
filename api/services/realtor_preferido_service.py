"""Realtor Preferido: slots por zona con rotación fija.

Reglas (Israel, 20-nov-2026):
  - 2 slots por barrio, 4 por comuna (Ken, dic-2026; igual al inventario de los productos de GHL).
  - Rotación en orden fijo y repetitivo por posición (sin regla de tiempo de respuesta).
  - El precio depende de la COMUNA o municipio (categoría A/B/C, ver CATEGORIA_COMUNA) y es el mismo
    del producto de GHL, que es donde se cobra. Además hay una activación única de un mes.
  - Toda zona arranca con >= 1 preferido, aunque no pague (tipo 'gratis').
  - El slot 'gratis' es un relleno: si la zona está llena y entra un pagador, lo reemplaza.

El slot SOLO se activa tras pago verificado (webhook de GHL/Stripe) o por admin;
nunca desde el redirect de "éxito" del front.
"""
from __future__ import annotations

import logging
import os
import re
import time
import unicodedata
import uuid
from datetime import date, timedelta

logger = logging.getLogger(__name__)

CAPACIDAD = {"barrio": 2, "comuna": 4}

# Categoría de precio por comuna (código del sitio) = la de los productos "Comuna Expert" y "Barrio Expert"
# de GHL. Un barrio usa la de su comuna.
CATEGORIA_COMUNA = {
    **dict.fromkeys(("14", "102", "104", "16", "11"), "A"),              # El Poblado, Envigado, Sabaneta, Belén, Laureles
    **dict.fromkeys(("101", "9", "15", "103", "10", "12", "7"), "B"),    # Bello, Buenos Aires, Guayabal, Itagüí, Candelaria, América, Robledo
    **dict.fromkeys(("4", "6", "105", "5", "13", "2", "3", "1", "8"), "C"),
    # San Antonio de Prado, Santa Elena, Caldas, Copacabana, Girardota, Barbosa: tarifa C (2026-12-22)
    **dict.fromkeys(("80", "90", "106", "107", "108", "109"), "C"),
}
# Zonas con precio que la página de pago de GHL todavía no lista (ella trae su propia lista de zonas).
# Se abren con GHL_ZONAS_NUEVAS=1 cuando estén en los dos checkouts; antes, el pago las rechazaría.
COMUNAS_NUEVAS = frozenset(("80", "90", "106", "107", "108", "109"))
# raw.barrios guarda el NOMBRE de la comuna (Medellín) o el municipio (resto del valle).
_CODIGO_POR_NOMBRE = {
    "popular": "1", "santa cruz": "2", "manrique": "3", "aranjuez": "4", "castilla": "5", "doce de octubre": "6",
    "robledo": "7", "villa hermosa": "8", "buenos aires": "9", "la candelaria": "10", "laureles estadio": "11",
    "la america": "12", "san javier": "13", "el poblado": "14", "guayabal": "15", "belen": "16",
    "bello": "101", "envigado": "102", "itagui": "103", "sabaneta": "104", "la estrella": "105",
    "san antonio de prado": "80", "santa elena": "90",
}
# Polígonos que no se venden como barrio: áreas sin desarrollar y los municipios que en el mapa son un solo
# polígono (Zona Caldas, etc.): esos se venden como comuna, no también a precio de barrio.
_NO_ES_BARRIO = re.compile(r"^(areas? |zona (en|sin) |zona (caldas|copacabana|girardota|barbosa)$)")
ROTACION_SEG = 20  # ventana de rotación: sin escrituras por vista, estable detrás de caché/CDN


class SlotError(Exception):
    """Error de negocio al asignar un slot (mensaje apto para el usuario)."""


def _validar_zona(zona_nivel: str) -> None:
    if zona_nivel not in CAPACIDAD:
        raise SlotError("zona_nivel debe ser 'barrio' o 'comuna'")


def _norm(s: str | None) -> str:
    s = unicodedata.normalize("NFD", (s or "").strip().lower())
    return "".join(c for c in s if unicodedata.category(c) != "Mn")


def categoria_barrio(nombre: str | None, comuna: str | None, municipio: str | None) -> str | None:
    """Categoría A/B/C de un barrio, o None si no se vende como barrio."""
    if _NO_ES_BARRIO.match(_norm(nombre)):
        return None
    muni = _norm(municipio)
    return CATEGORIA_COMUNA.get(_CODIGO_POR_NOMBRE.get(_norm(comuna) if muni == "medellin" else muni, ""))


def _zonas_nuevas_abiertas() -> bool:
    return (os.getenv("GHL_ZONAS_NUEVAS") or "").strip() == "1"


def comuna_en_checkout(codigo: str) -> bool:
    return _zonas_nuevas_abiertas() or str(codigo) not in COMUNAS_NUEVAS


def barrio_en_checkout(nombre: str | None, comuna: str | None) -> bool:
    nueva = _norm(nombre).startswith("vereda ") or _norm(comuna) in ("san antonio de prado", "santa elena")
    return _zonas_nuevas_abiertas() or not nueva


async def zona_en_checkout(conn, zona_nivel: str, zona_codigo: str) -> bool:
    """¿La página de pago de GHL ya lista esta zona? Llamar con una zona ya validada."""
    if zona_nivel == "comuna":
        return comuna_en_checkout(zona_codigo)
    r = await conn.fetchrow("SELECT nombre, comuna FROM raw.barrios WHERE id = $1", int(zona_codigo))
    return bool(r) and barrio_en_checkout(r["nombre"], r["comuna"])


async def nivel_zona(conn, zona_nivel: str, zona_codigo: str) -> str | None:
    """Categoría de precio de la zona, o None si no está a la venta."""
    if zona_nivel == "comuna":
        return CATEGORIA_COMUNA.get(str(zona_codigo))
    cod = str(zona_codigo)
    if not (cod.isascii() and cod.isdigit() and len(cod) <= 9):  # cabe en int4
        return None
    r = await conn.fetchrow("SELECT nombre, comuna, municipio FROM raw.barrios WHERE id = $1", int(cod))
    return categoria_barrio(r["nombre"], r["comuna"], r["municipio"]) if r else None


async def precios_zona(conn) -> dict:
    """{(zona_nivel, categoría): {mensual, activacion, moneda}}. La activación se cobra una sola vez."""
    rows = await conn.fetch(
        "SELECT zona_nivel, nivel, precio_mensual, cuota_activacion, moneda FROM realtor_preferido_precio "
        "WHERE nivel IN ('A', 'B', 'C')")
    return {(r["zona_nivel"], r["nivel"]): {"mensual": float(r["precio_mensual"]),
                                            "activacion": float(r["cuota_activacion"] or 0),
                                            "moneda": r["moneda"] or "USD"} for r in rows}


async def precio_slot(conn, zona_nivel: str, zona_codigo: str) -> float:
    """Precio mensual (sin la activación). 0 si la zona no está a la venta."""
    nivel = await nivel_zona(conn, zona_nivel, zona_codigo)
    if not nivel:
        return 0.0
    p = await conn.fetchval(
        "SELECT precio_mensual FROM realtor_preferido_precio WHERE zona_nivel = $1 AND nivel = $2",
        zona_nivel, nivel,
    )
    return float(p or 0)


async def vencer_slots(conn) -> int:
    """Marca 'vencido' los slots de pago cuya fecha_fin pasó. Idempotente."""
    r = await conn.execute(
        "UPDATE realtor_preferido_slot SET estado = 'vencido', updated_at = now() "
        "WHERE estado = 'activo' AND fecha_fin IS NOT NULL AND fecha_fin < CURRENT_DATE"
    )
    return int(r.split()[-1])


async def slots_activos(conn, zona_nivel: str, zona_codigo: str):
    return await conn.fetch(
        "SELECT s.id, s.posicion, s.agent_id, s.tipo, s.fecha_fin FROM realtor_preferido_slot s "
        "JOIN agent a ON a.id = s.agent_id AND a.estado::text = 'activo' "
        "WHERE s.zona_nivel = $1 AND s.zona_codigo = $2 AND s.estado = 'activo' "
        "AND (s.fecha_fin IS NULL OR s.fecha_fin >= CURRENT_DATE) ORDER BY s.posicion",
        zona_nivel, zona_codigo,
    )


async def slots_ocupados(conn, zona_nivel: str, zona_codigo: str):
    """Posiciones realmente tomadas (uq_realtor_preferido_pos), INCLUYENDO las de agentes
    suspendidos/rechazados: slots_activos() las oculta de la rotación pero siguen ocupando el
    índice único, y asignar sobre ellas daba UniqueViolation (500) después de cobrar."""
    return await conn.fetch(
        "SELECT s.id, s.posicion, s.agent_id, s.tipo, s.fecha_fin FROM realtor_preferido_slot s "
        "WHERE s.zona_nivel = $1 AND s.zona_codigo = $2 AND s.estado = 'activo' "
        "AND (s.fecha_fin IS NULL OR s.fecha_fin >= CURRENT_DATE) ORDER BY s.posicion",
        zona_nivel, zona_codigo,
    )


async def realtors_de_zona(conn, zona_nivel: str, zona_codigo: str):
    """Lista enriquecida de preferidos activos de la zona, en orden de posición.
    Solo lectura — NO avanza la rotación (a diferencia de siguiente_realtor). La usa
    el carrusel del mapa para mostrarlos deslizando uno por uno."""
    _validar_zona(zona_nivel)
    return await conn.fetch(
        "SELECT a.id::text AS id, a.nombre, a.foto_url, a.telefono, "
        "       a.certificado, COALESCE(a.certificado, false) AS verificado, a.licencias, a.anios_experiencia, "
        "       ag.nombre AS agencia_nombre, rev.rating_promedio, rev.n_resenas, s.tipo "
        "FROM realtor_preferido_slot s "
        "JOIN agent a ON a.id = s.agent_id AND a.estado::text = 'activo' "
        "LEFT JOIN agency_member am ON am.agent_id = a.id "
        "LEFT JOIN agency ag ON ag.id = am.agency_id "
        "LEFT JOIN LATERAL ("
        "  SELECT ROUND(AVG(calificacion)::numeric, 1)::float8 AS rating_promedio, COUNT(*)::int AS n_resenas "
        "  FROM agent_review WHERE agent_id = a.id) rev ON true "
        "WHERE s.zona_nivel = $1 AND s.zona_codigo = $2 AND s.estado = 'activo' "
        "AND (s.fecha_fin IS NULL OR s.fecha_fin >= CURRENT_DATE) ORDER BY s.posicion",
        zona_nivel, zona_codigo,
    )


async def asignar_slot(conn, agent_id: str, zona_nivel: str, zona_codigo: str,
                       tipo: str = "pago", meses: int = 1, pago_ref: str | None = None) -> dict:
    """Asigna o renueva un slot. Correr dentro de una transacción.
    - Renovación: si el agente ya tiene slot activo en la zona, extiende fecha_fin.
    - Si hay posición libre → la menor libre. Si no, un pagador reemplaza un slot 'gratis'.
    - Si no hay lugar → SlotError."""
    _validar_zona(zona_nivel)
    if tipo not in ("pago", "gratis"):
        raise SlotError("tipo debe ser 'pago' o 'gratis'")
    hoy = date.today()

    # Serializa asignaciones concurrentes de la misma zona (evita carreras de posición).
    await conn.execute("SELECT pg_advisory_xact_lock(hashtext($1))", f"slot:{zona_nivel}:{zona_codigo}")
    await vencer_slots(conn)

    fin = None if tipo == "gratis" else hoy + timedelta(days=30 * meses)
    precio = 0.0 if tipo == "gratis" else await precio_slot(conn, zona_nivel, zona_codigo)
    if tipo == "pago" and not precio:
        # Ya se cobró: se respeta el pago, pero queda en el log para revisarlo.
        logger.error("slot pagado en una zona sin precio de venta: %s %s agente=%s ref=%s",
                     zona_nivel, zona_codigo, agent_id, pago_ref)

    propio = await conn.fetchrow(
        "SELECT id, tipo, fecha_fin FROM realtor_preferido_slot WHERE zona_nivel = $1 AND zona_codigo = $2 "
        "AND agent_id = $3 AND estado = 'activo'", zona_nivel, zona_codigo, agent_id,
    )
    if propio:
        if tipo == "gratis":
            return {"slot_id": str(propio["id"]), "accion": "sin_cambio"}
        base = max(propio["fecha_fin"] or hoy, hoy) if propio["tipo"] == "pago" else hoy
        await conn.execute(
            "UPDATE realtor_preferido_slot SET tipo = 'pago', precio_mensual = COALESCE(NULLIF($1::numeric, 0), precio_mensual), fecha_fin = $2, "
            "pago_ref = COALESCE($3, pago_ref), aviso_vencimiento_at = NULL, updated_at = now() WHERE id = $4",
            precio, base + timedelta(days=30 * meses), pago_ref, propio["id"],
        )
        return {"slot_id": str(propio["id"]), "accion": "renovado"}

    activos = await slots_ocupados(conn, zona_nivel, zona_codigo)
    ocupadas = {r["posicion"] for r in activos}
    # Posiciones altas de cuando había más cupos también cuentan: no se vende por encima de la capacidad.
    libres = [p for p in range(1, CAPACIDAD[zona_nivel] + 1) if p not in ocupadas] \
        if len(ocupadas) < CAPACIDAD[zona_nivel] else []
    if libres:
        pos = libres[0]
    else:
        gratis = [r for r in activos if r["tipo"] == "gratis"]
        pagos = len(activos) - len(gratis)
        if tipo != "pago" or not gratis or pagos >= CAPACIDAD[zona_nivel]:
            raise SlotError("La zona no tiene slots disponibles")
        pos = gratis[-1]["posicion"]
        await conn.execute("UPDATE realtor_preferido_slot SET estado = 'cancelado', updated_at = now() WHERE id = $1",
                           gratis[-1]["id"])

    sid = await conn.fetchval(
        "INSERT INTO realtor_preferido_slot (zona_nivel, zona_codigo, posicion, agent_id, tipo, precio_mensual, "
        "fecha_inicio, fecha_fin, pago_ref) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id",
        zona_nivel, zona_codigo, pos, agent_id, tipo, precio, hoy, fin, pago_ref,
    )
    return {"slot_id": str(sid), "accion": "asignado", "posicion": pos}


async def liberar_slot(conn, slot_id: str) -> bool:
    r = await conn.execute(
        "UPDATE realtor_preferido_slot SET estado = 'cancelado', updated_at = now() WHERE id = $1 AND estado = 'activo'",
        slot_id,
    )
    return r.endswith(" 1")


async def siguiente_realtor(conn, zona_nivel: str, zona_codigo: str):
    """Próximo preferido en la rotación (orden fijo por posición, vuelve al inicio).
    Avanza el puntero de forma atómica. None si la zona no tiene preferidos."""
    _validar_zona(zona_nivel)
    activos = await slots_activos(conn, zona_nivel, zona_codigo)
    if not activos:
        return None
    contador = await conn.fetchval(
        "INSERT INTO realtor_preferido_rotacion (zona_nivel, zona_codigo, contador) VALUES ($1, $2, 1) "
        "ON CONFLICT (zona_nivel, zona_codigo) DO UPDATE SET contador = realtor_preferido_rotacion.contador + 1 "
        "RETURNING contador - 1", zona_nivel, zona_codigo,
    )
    elegido = activos[contador % len(activos)]
    return await conn.fetchrow(
        "SELECT a.id::text AS id, a.nombre, a.foto_url, a.telefono, "
        "       a.certificado, COALESCE(a.certificado, false) AS verificado, a.licencias, a.anios_experiencia, "
        "       ag.nombre AS agencia_nombre, rev.rating_promedio, rev.n_resenas, $1::text AS tipo "
        "FROM agent a "
        "LEFT JOIN agency_member am ON am.agent_id = a.id "
        "LEFT JOIN agency ag ON ag.id = am.agency_id "
        "LEFT JOIN LATERAL ("
        "  SELECT ROUND(AVG(calificacion)::numeric, 1)::float8 AS rating_promedio, COUNT(*)::int AS n_resenas "
        "  FROM agent_review WHERE agent_id = a.id) rev ON true "
        "WHERE a.id = $2 LIMIT 1",
        elegido["tipo"], elegido["agent_id"],
    )


async def actual_realtor(conn, zona_nivel: str, zona_codigo: str):
    """El realtor que toca AHORA sin avanzar el puntero (peek). Para congruencia:
    el carrusel avanza con `siguiente_realtor`; el listing lee con éste para mostrar
    EL MISMO agente que el usuario ya vio afuera. None si la zona no tiene preferidos."""
    _validar_zona(zona_nivel)
    activos = await slots_activos(conn, zona_nivel, zona_codigo)
    if not activos:
        return None
    contador = await conn.fetchval(
        "SELECT contador FROM realtor_preferido_rotacion WHERE zona_nivel = $1 AND zona_codigo = $2",
        zona_nivel, zona_codigo,
    ) or 0
    # siguiente_realtor devuelve el índice (contador-1) al avanzar → el "actual" es ese.
    # Sin avances aún (contador 0 o 1) → el primero (índice 0).
    idx = (max(contador, 1) - 1) % len(activos)
    elegido = activos[idx]
    return await conn.fetchrow(
        "SELECT a.id::text AS id, a.nombre, a.foto_url, a.telefono, "
        "       a.certificado, COALESCE(a.certificado, false) AS verificado, a.licencias, a.anios_experiencia, "
        "       ag.nombre AS agencia_nombre, rev.rating_promedio, rev.n_resenas, $1::text AS tipo "
        "FROM agent a "
        "LEFT JOIN agency_member am ON am.agent_id = a.id "
        "LEFT JOIN agency ag ON ag.id = am.agency_id "
        "LEFT JOIN LATERAL ("
        "  SELECT ROUND(AVG(calificacion)::numeric, 1)::float8 AS rating_promedio, COUNT(*)::int AS n_resenas "
        "  FROM agent_review WHERE agent_id = a.id) rev ON true "
        "WHERE a.id = $2 LIMIT 1",
        elegido["tipo"], elegido["agent_id"],
    )


async def validar_zona(conn, zona_nivel: str, zona_codigo: str) -> None:
    """La zona debe existir: evita cobrar/asignar slots en códigos inventados o mal escritos."""
    _validar_zona(zona_nivel)
    if zona_nivel == "comuna":
        if not (zona_codigo.isdigit() and 1 <= int(zona_codigo) <= 999):
            raise SlotError("zona_codigo de comuna inválido")
        return
    if not zona_codigo.isdigit():
        raise SlotError("zona_codigo de barrio inválido")
    try:
        ok = await conn.fetchval("SELECT 1 FROM raw.barrios WHERE id = $1", int(zona_codigo))
    except Exception:
        logger.warning("validar_zona: excepción suprimida (best-effort)", exc_info=True)
        return  # raw.barrios ausente en este env: no bloquear
    if not ok:
        raise SlotError("El barrio no existe")


INTENCION_HORAS = 72


async def registrar_intencion_slot(conn, agent_id: str, zona_nivel: str, zona_codigo: str, meses: int = 1) -> None:
    """Al pedir el link de pago: deja asentado qué zona iba a pagar el agente."""
    await conn.execute(
        "INSERT INTO realtor_slot_intencion (agent_id, zona_nivel, zona_codigo, meses) VALUES ($1::uuid, $2, $3, $4)",
        agent_id, zona_nivel, zona_codigo, max(1, int(meses or 1)))


async def resolver_zona_pago(conn, agent_id: str, zona_nivel: str | None, pago_ref: str,
                             zona_codigo: str | None = None) -> tuple[str, str]:
    """¿Qué zona paga esta orden, si GHL no la mandó completa? Nunca se adivina:
      1. el pago ya aplicado (reenvío): su misma zona;
      2. un pago que ya quedó para revisión manual no se resuelve solo más tarde;
      3. las zonas elegidas en el sitio sin usar (72 h) MÁS los cupos de pago vigentes o recién
         vencidos del agente: GHL no distingue compra nueva de renovación, así que debe quedar UNA.
    Lo que GHL sí mandó (nivel o código) tiene que coincidir. Si no, SlotError → 409: lo ve una persona."""
    ya = await conn.fetchrow(
        "SELECT zona_nivel, zona_codigo FROM realtor_preferido_pago WHERE pago_ref = $1 AND agent_id = $2::uuid",
        pago_ref, agent_id)
    if ya:
        return ya["zona_nivel"], ya["zona_codigo"]
    if await conn.fetchval(
            "SELECT 1 FROM realtor_pago_huerfano WHERE pago_ref = $1 AND motivo <> 'agente activo no encontrado'", pago_ref):
        raise SlotError("Este pago ya está en revisión manual")
    filas = await conn.fetch(
        "SELECT zona_nivel, zona_codigo FROM realtor_slot_intencion "
        "WHERE agent_id = $1::uuid AND pago_ref IS NULL AND created_at > now() - make_interval(hours => $2) "
        "UNION "
        "SELECT zona_nivel, zona_codigo FROM realtor_preferido_slot "
        "WHERE agent_id = $1::uuid AND tipo = 'pago' AND estado <> 'cancelado' AND fecha_fin > CURRENT_DATE - 10",
        agent_id, INTENCION_HORAS)
    zonas = {(f["zona_nivel"], f["zona_codigo"]) for f in filas
             if (not zona_nivel or f["zona_nivel"] == zona_nivel) and (not zona_codigo or f["zona_codigo"] == zona_codigo)}
    if len(zonas) == 1:
        return next(iter(zonas))
    raise SlotError("El agente tiene varias zonas posibles para este pago: no se sabe cuál activar" if zonas
                    else "No se sabe qué zona activar con este pago (sin elección reciente en el sitio)")


async def marcar_intencion_slot(conn, agent_id: str, zona_nivel: str, zona_codigo: str, pago_ref: str) -> None:
    await conn.execute(
        "UPDATE realtor_slot_intencion SET pago_ref = $4 WHERE agent_id = $1::uuid AND zona_nivel = $2 "
        "AND zona_codigo = $3 AND pago_ref IS NULL", agent_id, zona_nivel, zona_codigo, pago_ref)


async def procesar_pago_slot(pool, agent_id: str, zona_nivel: str, zona_codigo: str,
                             meses: int = 1, pago_ref: str | None = None) -> dict:
    """Punto único: webhook de pago APROBADO (GHL/Stripe) o confirmador simulado en dev.
    Idempotente por pago_ref (ledger realtor_preferido_pago, atómico en la misma transacción)."""
    async with pool.acquire() as conn:
        async with conn.transaction():
            await validar_zona(conn, zona_nivel, zona_codigo)
            if pago_ref and pago_ref != "simulado":
                nuevo = await conn.fetchval(
                    "INSERT INTO realtor_preferido_pago (pago_ref, agent_id, zona_nivel, zona_codigo) "
                    "VALUES ($1,$2,$3,$4) ON CONFLICT (pago_ref) DO NOTHING RETURNING 1",
                    pago_ref, agent_id, zona_nivel, zona_codigo)
                if not nuevo:
                    return {"accion": "duplicado"}
            r = await asignar_slot(conn, agent_id, zona_nivel, zona_codigo, "pago", meses, pago_ref)
            if pago_ref and pago_ref != "simulado":
                await conn.execute("UPDATE realtor_preferido_pago SET slot_id = $1 WHERE pago_ref = $2",
                                   r["slot_id"], pago_ref)
    # Atribución y comisión (best-effort, fuera de la transacción). Nunca levanta.
    from api.services.comisiones_service import acreditar_venta
    ref = f"{zona_nivel}:{zona_codigo}"
    # Comisión del embajador = una por PAGO. El simulado (DEV) no trae id → uno único por pago.
    cred_ref = pago_ref if pago_ref and pago_ref != "simulado" else f"simulado:{uuid.uuid4().hex}"
    try:
        async with pool.acquire() as conn:
            monto = await precio_slot(conn, zona_nivel, zona_codigo) * max(1, int(meses or 1))
    except Exception:
        monto = None
    # afiliado directo + embajador directo + override del barrio (no si ya pagó como directo)
    await acreditar_venta("realtor_slot", ref, cred_ref, monto or None, agent_id=agent_id,
                          barrio_id=int(zona_codigo) if zona_nivel == "barrio" and str(zona_codigo).isdigit() else None)
    return r


def elegir_rotados(activos: list, k: int = 2, ahora: float | None = None) -> list:
    """k slots consecutivos de la rotación fija, por ventana de tiempo (sin escribir en DB).
    Orden por posición, vuelve al inicio; cada realtor recibe la misma exposición."""
    if not activos:
        return []
    ventana = int((time.time() if ahora is None else ahora) // ROTACION_SEG)
    n = len(activos)
    return [activos[(ventana + i) % n] for i in range(min(k, n))]


async def sincronizar_tier(conn) -> int:
    """agent.tier = preferred (slot de pago activo) > certified (certificado) > member."""
    r = await conn.execute(
        "UPDATE agent a SET tier = x.nuevo FROM ("
        "  SELECT a2.id, CASE WHEN EXISTS (SELECT 1 FROM realtor_preferido_slot s WHERE s.agent_id = a2.id "
        "     AND s.estado = 'activo' AND s.tipo = 'pago' AND (s.fecha_fin IS NULL OR s.fecha_fin >= CURRENT_DATE)) "
        "     THEN 'preferred' WHEN a2.certificado THEN 'certified' ELSE 'member' END AS nuevo FROM agent a2"
        ") x WHERE a.id = x.id AND a.tier IS DISTINCT FROM x.nuevo"
    )
    return int(r.split()[-1])


async def seed_gratis(conn) -> dict:
    """Arranque: todo barrio sin preferido recibe un slot 'gratis' de un realtor de la casa
    (agent.es_realtor_casa). Idempotente. Sin realtor de la casa → no hace nada (se avisa)."""
    casa = [str(r["id"]) for r in await conn.fetch(
        "SELECT id FROM agent WHERE es_realtor_casa AND estado::text = 'activo' ORDER BY created_at, id")]
    if not casa:
        logger.warning("seed_gratis: no hay agent.es_realtor_casa activo; barrios sin preferido quedan vacíos")
        return {"asignados": 0, "sin_casa": True}
    vacios = await conn.fetch(
        "SELECT b.id::text AS codigo FROM raw.barrios b WHERE NOT EXISTS (SELECT 1 FROM realtor_preferido_slot s "
        "WHERE s.zona_nivel = 'barrio' AND s.zona_codigo = b.id::text AND s.estado = 'activo' "
        "AND (s.fecha_fin IS NULL OR s.fecha_fin >= CURRENT_DATE)) ORDER BY b.id")
    n = 0
    for i, r in enumerate(vacios):
        async with conn.transaction():
            res = await asignar_slot(conn, casa[i % len(casa)], "barrio", r["codigo"], "gratis", 1, None)
        n += res.get("accion") == "asignado"
    return {"asignados": n, "sin_casa": False}


async def por_vencer(conn, dias: int = 5) -> list:
    """Slots de pago que vencen en <= dias y aún sin aviso. Marca aviso_vencimiento_at al devolverlos."""
    return await conn.fetch(
        "UPDATE realtor_preferido_slot s SET aviso_vencimiento_at = now() FROM agent a "
        "WHERE a.id = s.agent_id AND s.estado = 'activo' AND s.tipo = 'pago' AND s.aviso_vencimiento_at IS NULL "
        "AND s.fecha_fin BETWEEN CURRENT_DATE AND CURRENT_DATE + $1::int "
        "RETURNING a.email, a.nombre, s.zona_nivel, s.zona_codigo, s.fecha_fin", dias)
