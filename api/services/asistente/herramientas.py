"""Herramientas del asistente del realtor — SOLO LECTURA.

Reglas que no se negocian:
- Cada consulta corre dentro de una transacción `readonly=True`: si algo intentara
  escribir, Postgres lo rechaza ("cannot execute UPDATE in a read-only transaction").
- El realtor (`agent_id`) sale SIEMPRE de la sesión (objeto `Realtor`), nunca de los
  argumentos que manda el modelo. El modelo solo elige filtros (etapa, barrio…).
- Los avisos se calculan con reglas fijas, no con el modelo → no se inventan.

Las etapas de visita replican las del dashboard (src/routes/realtor/dashboard.tsx,
etapaDeVisita): pendiente → por_confirmar; confirmada → agendadas;
realizada (≠ descartado) → seguimiento; el resto → terminadas.
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Awaitable, Callable
from zoneinfo import ZoneInfo

from api.routers.realtor import _MIS_URLS_CTE, _ZONAS_SQL
from api.utils.like_escape import escape_like

TZ = ZoneInfo("America/Bogota")

# SLA de respuesta a una solicitud de visita (mismo criterio que el dashboard:
# lead pro/premium = 4 h, normal = 24 h).
SLA_HORAS_PRO = 4
SLA_HORAS_NORMAL = 24
# Días sin movimiento tras una visita con interés/oferta para recordar el seguimiento.
SEGUIMIENTO_DIAS = 3


@dataclass(frozen=True)
class Realtor:
    agent_id: Any       # uuid de public.agent
    usuario_id: int     # public.usuarios.id (para listings_propios del portal viejo)
    nombre: str


# ─────────────────────────── acceso a datos ───────────────────────────

async def _leer(pool, sql: str, *args) -> list[dict]:
    """Corre un SELECT en una transacción de solo lectura."""
    async with pool.acquire() as conn:
        async with conn.transaction(readonly=True):
            rows = await conn.fetch(sql, *args)
    return [dict(r) for r in rows]


def _hora(dt: datetime | None) -> str | None:
    """Fecha legible en hora de Colombia: 'jue 12/12 3:00 pm'."""
    if dt is None:
        return None
    d = dt.astimezone(TZ)
    dias = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"]
    h = d.strftime("%I:%M").lstrip("0")
    return f"{dias[d.weekday()]} {d.day:02d}/{d.month:02d} {h} {'am' if d.hour < 12 else 'pm'}"


def _plata(v) -> str | None:
    """$ 450.000.000 (formato colombiano)."""
    if v is None:
        return None
    return "$ " + f"{float(v):,.0f}".replace(",", ".")


def _etapa(estado: str, resultado: str | None) -> str:
    if estado == "pendiente":
        return "por_confirmar"
    if estado == "confirmada":
        return "agendadas"
    if estado == "realizada" and resultado != "descartado":
        return "seguimiento"
    return "terminadas"


# Visitas que le llegan al realtor: de un listing suyo, ruteadas directo a él,
# o de un listing scrapeado en una zona que su agencia patrocina (= /realtor/agenda).
_VISITAS_SQL = _MIS_URLS_CTE + """
    SELECT v.id::text AS id, v.estado, v.resultado, v.fecha_visita, v.created_at, v.updated_at,
           COALESCE(v.nombre, u.nombre, 'Visitante') AS nombre, v.telefono,
           v.mensaje, v.nota_realtor, v.intencion, v.presupuesto, v.plazo, v.credito,
           COALESCE(m.titulo,
                    initcap(s.tipo_inmueble::text) || ' en ' || COALESCE(b.nombre, s.barrio_raw, 'la zona'),
                    'Nuevo lead') AS inmueble,
           COALESCE(lst.barrio, b.nombre, s.barrio_raw) AS barrio,
           (COALESCE(s.tier = 'agente_premium', false)
            OR EXISTS (SELECT 1 FROM public.listing lo
                       JOIN public.owner ow2 ON ow2.id = lo.owner_id
                       JOIN public.usuarios ow ON ow.id = ow2.usuario_id
                       WHERE lo.id::text = v.listing_url AND ow.plan IN ('pro', 'agente'))
           ) AS es_pro
    FROM visita_solicitud v
    LEFT JOIN mis_urls m ON m.url = v.listing_url
    LEFT JOIN staging.stg_listings_unificado s ON s.url = v.listing_url
    LEFT JOIN raw.barrios b ON b.id = s.barrio_id
    LEFT JOIN analytics.barrios_cd bc ON bc.barrio_id = s.barrio_id
    LEFT JOIN public.usuarios u ON u.id = v.usuario_id
    LEFT JOIN public.listing lst ON lst.id::text = v.listing_url
    WHERE m.url IS NOT NULL
       OR v.agent_id = $1
       OR EXISTS (
            SELECT 1 FROM sponsorship sp
            JOIN agency_member am ON am.agency_id = sp.agency_id AND am.agent_id = $1
            WHERE sp.estado = 'activa' AND CURRENT_DATE BETWEEN sp.fecha_inicio AND sp.fecha_fin
              AND ((sp.zona_nivel = 'barrio' AND sp.zona_codigo = s.barrio_id::text)
                OR (sp.zona_nivel = 'comuna' AND sp.zona_codigo = bc.cd_comuna::text))
       )
    ORDER BY v.created_at DESC
    LIMIT 200
"""


async def _visitas(pool, r: Realtor) -> list[dict]:
    rows = await _leer(pool, _VISITAS_SQL, r.agent_id, r.usuario_id)
    for v in rows:
        v["etapa"] = _etapa(v["estado"], v["resultado"])
    return rows


# ─────────────────────────────── avisos ───────────────────────────────

async def avisos(pool, r: Realtor) -> list[dict]:
    """Recordatorios accionables, lo más urgente primero. Sin LLM.

    Cada aviso: {prioridad: alta|media|baja, tipo, texto, donde}.
    `donde` = dónde lo resuelve en la app (un tap desde ahí).
    """
    ahora = datetime.now(TZ)
    hoy = ahora.date()
    out: list[dict] = []

    for v in await _visitas(pool, r):
        nombre, inmueble = v["nombre"], v["inmueble"]
        if v["estado"] == "pendiente":
            horas = int((ahora - v["created_at"]).total_seconds() // 3600)
            sla = SLA_HORAS_PRO if v["es_pro"] else SLA_HORAS_NORMAL
            if horas >= sla:
                out.append({
                    "prioridad": "alta", "tipo": "visita_sin_responder",
                    "texto": f"{nombre} pidió visita a «{inmueble}» hace {_tiempo(horas)} y no le has respondido.",
                    "donde": "Bandeja › Visitas › Por confirmar",
                })
            else:
                out.append({
                    "prioridad": "alta", "tipo": "visita_nueva",
                    "texto": f"Nueva solicitud: {nombre} quiere ver «{inmueble}». Respóndele antes de que pasen {sla} h.",
                    "donde": "Bandeja › Visitas › Por confirmar",
                })
        elif v["estado"] == "confirmada" and v["fecha_visita"]:
            f = v["fecha_visita"].astimezone(TZ)
            if f < ahora:
                out.append({
                    "prioridad": "media", "tipo": "visita_sin_cerrar",
                    "texto": f"La visita con {nombre} ({_hora(v['fecha_visita'])}) ya pasó. Marca cómo te fue.",
                    "donde": "Bandeja › Visitas › Agendadas",
                })
            elif f.date() == hoy:
                out.append({
                    "prioridad": "alta", "tipo": "visita_hoy",
                    "texto": f"Hoy: visita con {nombre} a las {_hora(v['fecha_visita']).split(' ', 2)[2]} en «{inmueble}».",
                    "donde": "Bandeja › Visitas › Agendadas",
                })
            elif (f.date() - hoy).days == 1:
                out.append({
                    "prioridad": "media", "tipo": "visita_manana",
                    "texto": f"Mañana: visita con {nombre} ({_hora(v['fecha_visita'])}). Confírmale por WhatsApp.",
                    "donde": "Bandeja › Visitas › Agendadas",
                })
        elif v["etapa"] == "seguimiento":
            ultimo = v["updated_at"] or v["created_at"]
            dias = (ahora - ultimo).days
            if dias >= SEGUIMIENTO_DIAS:
                que = "hizo una oferta" if v["resultado"] == "oferta" else "quedó interesado/a"
                out.append({
                    "prioridad": "alta" if v["resultado"] == "oferta" else "media",
                    "tipo": "seguimiento",
                    "texto": f"{nombre} {que} en «{inmueble}» y lleva {dias} días sin seguimiento.",
                    "donde": "Bandeja › Visitas › En seguimiento",
                })

    prop = await _leer(pool, """
        SELECT o.nombre, COALESCE(i.barrio, b.nombre, '') AS barrio, i.created_at,
               i.tipo_inmueble::text AS tipo
        FROM intake i JOIN owner o ON o.id = i.owner_id
        LEFT JOIN raw.barrios b ON b.id::text = i.zona_codigo
        WHERE i.agent_id = $1 AND i.estado = 'asignado'
        ORDER BY i.created_at
    """, r.agent_id)
    for p in prop:
        horas = int((ahora - p["created_at"]).total_seconds() // 3600)
        out.append({
            "prioridad": "alta", "tipo": "propietario_por_decidir",
            "texto": f"El propietario {p['nombre']} ({p['tipo']} en {p['barrio'] or 'tu zona'}) espera tu respuesta "
                     f"hace {_tiempo(horas)}. Si no lo aceptas en 24 h vuelve al pool.",
            "donde": "Bandeja › Propietarios",
        })

    lst = await _leer(pool, """
        SELECT COALESCE(l.titulo, initcap(l.tipo_inmueble::text) || ' en ' || COALESCE(l.barrio, '')) AS titulo,
               l.estado::text AS estado,
               (SELECT COUNT(*) FROM listing_media m WHERE m.listing_id = l.id) AS fotos
        FROM listing l
        WHERE l.agent_id = $1 AND l.deleted_at IS NULL
          AND l.estado IN ('borrador', 'rechazado', 'publicado')
    """, r.agent_id)
    for l in lst:
        if l["estado"] == "rechazado":
            out.append({"prioridad": "media", "tipo": "listing_rechazado",
                        "texto": f"«{l['titulo']}» fue rechazado. Corrígelo para que vuelva a salir.",
                        "donde": "Mis listings"})
        elif l["estado"] == "borrador":
            out.append({"prioridad": "baja", "tipo": "listing_borrador",
                        "texto": f"«{l['titulo']}» sigue en borrador: nadie lo ve todavía.",
                        "donde": "Mis listings"})
        elif l["fotos"] < 5:
            out.append({"prioridad": "baja", "tipo": "listing_pocas_fotos",
                        "texto": f"«{l['titulo']}» tiene {l['fotos']} foto(s). Súbele al menos 5 para que la gente se anime a visitarlo.",
                        "donde": "Mis listings"})

    orden = {"alta": 0, "media": 1, "baja": 2}
    out.sort(key=lambda a: orden[a["prioridad"]])
    return out


def _tiempo(horas: int) -> str:
    if horas < 1:
        return "menos de 1 hora"
    if horas < 48:
        return f"{horas} h"
    return f"{horas // 24} días"


# ───────────────────────── herramientas del modelo ─────────────────────────

async def t_avisos_de_hoy(pool, r: Realtor, **_) -> dict:
    a = await avisos(pool, r)
    return {"total": len(a), "avisos": a[:15]}


async def t_mis_visitas(pool, r: Realtor, etapa: str = "todas", **_) -> dict:
    etapas = {"por_confirmar", "agendadas", "seguimiento", "terminadas"}
    todas = await _visitas(pool, r)
    conteo = {e: 0 for e in etapas}
    for v in todas:
        conteo[v["etapa"]] += 1
    vs = [v for v in todas if v["etapa"] == etapa] if etapa in etapas else todas
    return {
        "conteo_por_etapa": conteo,
        "visitas": [{
            "nombre": v["nombre"], "telefono": v["telefono"], "inmueble": v["inmueble"],
            "barrio": v["barrio"], "etapa": v["etapa"], "resultado": v["resultado"],
            "fecha_visita": _hora(v["fecha_visita"]), "pidio": _hora(v["created_at"]),
            "mensaje": v["mensaje"], "nota": v["nota_realtor"],
            "presupuesto": v["presupuesto"], "plazo": v["plazo"], "credito": v["credito"],
            "es_lead_premium": v["es_pro"],
        } for v in vs[:12]],
    }


# Pesos del puntaje de rendimiento (30 días). Una visita pedida o un contacto valen
# mucho más que una vista: son gente que quiere comprar/arrendar. PRODUCTO: tunear aquí.
_PESOS_RENDIMIENTO = {"visitas": 8, "contactos": 5, "guardados": 3, "vistas": 1}
_MIN_VISTAS_CON_DATOS = 10   # por debajo, no hay datos suficientes para rankear
_MIN_INTERES_CON_DATOS = 3   # …salvo que haya 3+ señales de interés real (contactos/guardados/visitas)
_PRECIO_ALTO_PCT = 15        # % sobre el m² típico del barrio que frena las visitas


async def t_mis_listings(pool, r: Realtor, **_) -> dict:
    """Listings del realtor con rendimiento de los últimos 30 días, ranking y
    recomendación de cuál destacar. Ranking y recomendación se calculan AQUÍ
    (reglas fijas), no los decide el modelo."""
    rows = await _leer(pool, """
        SELECT l.id,
               COALESCE(l.titulo, initcap(l.tipo_inmueble::text) || ' en ' || COALESCE(l.barrio, '')) AS titulo,
               l.estado::text AS estado, l.operacion::text AS operacion,
               l.tipo_inmueble::text AS tipo, l.barrio, l.precio, l.area_m2, l.published_at,
               (l.destacado AND (l.destacado_tipo = 'gratis' OR l.destacado_fecha_fin >= CURRENT_DATE)) AS destacado,
               l.destacado_fecha_fin,
               (SELECT COUNT(*) FROM listing_media m WHERE m.listing_id = l.id) AS fotos,
               ev.vistas, ev.vistas_mapa, ev.contactos,
               (SELECT COUNT(*) FROM raw.favoritos_listings fl
                 WHERE fl.url IN (l.id::text, l.slug) AND fl.created_at >= NOW() - INTERVAL '30 days') AS guardados,
               (SELECT COUNT(*) FROM visita_solicitud v
                 WHERE v.listing_url IN (l.id::text, l.slug) AND v.created_at >= NOW() - INTERVAL '30 days') AS visitas,
               mk.precio_venta_m2_p50, mk.barrio_id
        FROM listing l
        LEFT JOIN LATERAL (
            SELECT COUNT(*) FILTER (WHERE e.event_type = 'listing_view')    AS vistas,
                   COUNT(*) FILTER (WHERE e.event_type = 'listing_preview') AS vistas_mapa,
                   COUNT(*) FILTER (WHERE e.event_type IN ('listing_contact_wa', 'listing_contact_call')) AS contactos
            FROM public.user_events e
            WHERE e.entity_id IN (l.id::text, l.slug) AND e.created_at >= NOW() - INTERVAL '30 days'
        ) ev ON TRUE
        LEFT JOIN LATERAL (
            SELECT bm.precio_venta_m2_p50, b.id AS barrio_id
            FROM raw.barrios b JOIN analytics.barrios_mercado bm ON bm.barrio_id = b.id
            WHERE unaccent(lower(b.nombre)) = unaccent(lower(l.barrio))
            LIMIT 1
        ) mk ON TRUE
        WHERE l.agent_id = $1 AND l.deleted_at IS NULL
        ORDER BY l.created_at DESC
        LIMIT 20
    """, r.agent_id)
    caps = {c["nivel"]: c["precio_mensual"] for c in await _leer(
        pool, "SELECT nivel, precio_mensual FROM listing_featured_cap")}
    # Rango típico de m² por (barrio, tipo): el veredicto de precio lo da el código.
    rangos = {(m["barrio_id"], m["tipo_inmueble"]): m for m in await _leer(pool, """
        SELECT barrio_id, tipo_inmueble, m2_p25, m2_mediana, m2_p75 FROM analytics.barrios_medianas
        WHERE barrio_id = ANY($1::int[])
    """, list({l["barrio_id"] for l in rows if l["barrio_id"]}))}

    out = []
    for l in rows:
        precio_m2 = (float(l["precio"]) / float(l["area_m2"])
                     if l["precio"] and l["area_m2"] else None)
        dif_pct = None
        if l["operacion"] == "venta" and precio_m2 and l["precio_venta_m2_p50"]:
            dif_pct = round((precio_m2 / float(l["precio_venta_m2_p50"]) - 1) * 100)
        veredicto = None
        rg = rangos.get((l["barrio_id"], l["tipo"]))
        if l["operacion"] == "venta" and precio_m2 and rg and rg["m2_p25"] and rg["m2_p75"]:
            p25, p75 = float(rg["m2_p25"]), float(rg["m2_p75"])
            rango = f"{_plata(p25)} – {_plata(p75)}"
            if precio_m2 < p25:
                veredicto = (f"POR DEBAJO del rango típico de {l['tipo']} en {l['barrio']} ({rango} por m²): "
                             "precio atractivo; si no llegan visitas, el problema no es el precio.")
            elif precio_m2 > p75:
                veredicto = (f"POR ENCIMA del rango típico de {l['tipo']} en {l['barrio']} ({rango} por m²): "
                             "puede estar frenando visitas.")
            else:
                veredicto = f"DENTRO del rango típico de {l['tipo']} en {l['barrio']} ({rango} por m²)."
        puntaje = sum(_PESOS_RENDIMIENTO[k] * int(l[k] or 0) for k in _PESOS_RENDIMIENTO)
        interes = int(l["contactos"] or 0) + int(l["visitas"] or 0) + int(l["guardados"] or 0)
        vistas = int(l["vistas"] or 0)
        out.append({
            "titulo": l["titulo"], "estado": l["estado"], "operacion": l["operacion"],
            "barrio": l["barrio"], "precio": _plata(l["precio"]),
            "precio_m2": _plata(precio_m2),
            "m2_tipico_barrio": _plata(l["precio_venta_m2_p50"]),
            "precio_vs_barrio": (f"{abs(dif_pct)}% {'por encima' if dif_pct > 0 else 'por debajo'} del m² típico"
                                 if dif_pct is not None else None),
            "veredicto_precio": veredicto,
            "fotos": l["fotos"],
            "ultimos_30_dias": {
                "vistas_ficha": vistas, "vistas_en_mapa": int(l["vistas_mapa"] or 0),
                "contactos_whatsapp_o_llamada": int(l["contactos"] or 0),
                "guardados": int(l["guardados"] or 0), "visitas_pedidas": int(l["visitas"] or 0),
            },
            # Solo con vistas suficientes: muchas visitas llegan sin abrir la ficha y
            # con 1 vista daría "500 de cada 100".
            "personas_interesadas_por_cada_100_vistas": (min(100, round(interes * 100 / vistas))
                                                         if vistas >= _MIN_VISTAS_CON_DATOS else None),
            "destacado_ahora": bool(l["destacado"]),
            "dias_publicado": (datetime.now(TZ) - l["published_at"]).days if l["published_at"] else None,
            "_puntaje": puntaje, "_dif_pct": dif_pct, "_vistas": vistas, "_interes": interes,
        })

    publicados = [x for x in out if x["estado"] == "publicado"]
    # Hay señal si algún listing tiene vistas suficientes o interés real (contactos,
    # guardados, visitas pedidas) suficiente para comparar.
    hay_datos = any(x["_vistas"] >= _MIN_VISTAS_CON_DATOS or x["_interes"] >= _MIN_INTERES_CON_DATOS
                    for x in publicados)
    ranking = sorted(publicados, key=lambda x: x["_puntaje"], reverse=True)

    mejor = None
    if hay_datos and ranking and ranking[0]["_puntaje"] > 0:
        mejor = {"titulo": ranking[0]["titulo"],
                 "por_que": f"más interés real en 30 días ({ranking[0]['_interes']} personas entre contactos, "
                            f"guardados y visitas pedidas)"}

    recomendacion = _recomendar_destacado(publicados, hay_datos, caps)
    for x in out:
        for k in ("_puntaje", "_dif_pct", "_vistas", "_interes"):
            x.pop(k)
    return {
        "total": len(out),
        "hay_datos_suficientes": hay_datos,
        "nota_datos": None if hay_datos else
            f"Ningún listing tiene aún {_MIN_VISTAS_CON_DATOS}+ vistas ni {_MIN_INTERES_CON_DATOS}+ personas "
            "interesadas en 30 días: no hay datos suficientes para decir cuál rinde mejor. No adivines.",
        "mejor_listing": mejor,
        "recomendacion_destacar": recomendacion,
        "precio_destacado_mensual": {k: _plata(v) for k, v in caps.items()} or None,
        "listings": out,
    }


def _recomendar_destacado(publicados: list[dict], hay_datos: bool, caps: dict) -> dict:
    """Cuál destacar, por reglas fijas:
    1. Solo publicados, no destacados ya, con 5+ fotos y precio no más de 15% sobre el barrio
       (destacar algo caro o sin fotos es botar la plata).
    2. Con datos: el que mejor convierte vistas en interés → más vistas = más interesados.
    3. Sin datos: no se recomienda (se dice por qué)."""
    candidatos, descartados = [], []
    for x in publicados:
        if x["destacado_ahora"]:
            descartados.append(f"«{x['titulo']}» ya está destacado")
        elif x["fotos"] < 5:
            descartados.append(f"«{x['titulo']}» tiene {x['fotos']} foto(s): primero súbele al menos 5")
        elif x["_dif_pct"] is not None and x["_dif_pct"] > _PRECIO_ALTO_PCT:
            descartados.append(f"«{x['titulo']}» está {x['_dif_pct']}% sobre el m² del barrio: "
                               "destacarlo no arregla un precio alto")
        else:
            candidatos.append(x)
    if not publicados:
        return {"listing": None, "por_que": "No tienes listings publicados.", "descartados": []}
    if not candidatos:
        return {"listing": None, "por_que": "Ninguno está listo para destacar todavía.", "descartados": descartados}
    if not hay_datos:
        return {"listing": None,
                "por_que": "Aún no hay suficientes vistas para saber cuál rinde mejor; "
                           "espera unos días de datos antes de pagar un destacado.",
                "descartados": descartados}
    def tasa(x):  # solo con vistas suficientes; si no, no hay tasa confiable
        return min(1.0, x["_interes"] / x["_vistas"]) if x["_vistas"] >= _MIN_VISTAS_CON_DATOS else None

    con_tasa = [x for x in candidatos if tasa(x) is not None]
    if con_tasa:
        elegido = max(con_tasa, key=lambda x: (tasa(x), x["_puntaje"]))
        por_que = (f"De cada 100 personas que lo ven, {round(tasa(elegido) * 100)} muestran interés: es el que "
                   "mejor convierte. Con más vistas (destacado) deberían llegar más interesados.")
    else:
        elegido = max(candidatos, key=lambda x: x["_puntaje"])
        por_que = (f"Es el que más interés real tiene en 30 días ({elegido['_interes']} personas entre contactos, "
                   "guardados y visitas pedidas); destacarlo le daría más vistas.")
    return {"listing": elegido["titulo"], "por_que": por_que, "descartados": descartados}


async def t_mis_propietarios(pool, r: Realtor, **_) -> dict:
    asig = await _leer(pool, """
        SELECT o.nombre, i.estado::text AS estado, i.tipo_inmueble::text AS tipo,
               i.operacion::text AS operacion, i.precio_esperado,
               COALESCE(i.barrio, b.nombre, '') AS barrio, i.created_at
        FROM intake i JOIN owner o ON o.id = i.owner_id
        LEFT JOIN raw.barrios b ON b.id::text = i.zona_codigo
        LEFT JOIN listing l ON l.id = i.listing_id
        WHERE i.agent_id = $1
          AND (i.estado IN ('asignado', 'en_verificacion')
               OR (i.estado = 'aceptado' AND (l.estado IS NULL OR l.estado IN ('borrador', 'rechazado'))))
        ORDER BY i.created_at DESC LIMIT 15
    """, r.agent_id)
    pool_zona = await _leer(pool, """
        SELECT COUNT(*) AS n FROM intake i
        WHERE i.estado = 'en_pool' AND NOT i.abierto
          AND EXISTS (
            SELECT 1 FROM sponsorship s
            JOIN agency_member am ON am.agency_id = s.agency_id AND am.agent_id = $1
            WHERE s.estado = 'activa' AND CURRENT_DATE BETWEEN s.fecha_inicio AND s.fecha_fin
              AND ((s.zona_nivel = 'barrio' AND s.zona_codigo = i.zona_codigo)
                OR (s.zona_nivel = 'comuna' AND s.zona_codigo IN (
                      SELECT bc.cd_comuna::text FROM analytics.barrios_cd bc
                      WHERE bc.barrio_id::text = i.zona_codigo))))
    """, r.agent_id)
    return {
        "mios": [{
            "propietario": p["nombre"], "estado": p["estado"], "tipo": p["tipo"],
            "operacion": p["operacion"], "precio_esperado": _plata(p["precio_esperado"]),
            "barrio": p["barrio"], "llego": _hora(p["created_at"]),
        } for p in asig],
        "disponibles_en_el_pool_de_mi_zona": pool_zona[0]["n"] if pool_zona else 0,
    }


async def t_mercado_barrio(pool, r: Realtor, barrio: str = "", **_) -> dict:
    q = (barrio or "").strip()[:80]
    if len(q) < 3:
        return {"error": "Dime el nombre del barrio (mínimo 3 letras)."}
    rows = await _leer(pool, """
        SELECT b.id, initcap(lower(b.nombre)) AS nombre, initcap(lower(b.comuna)) AS comuna,
               initcap(lower(b.municipio)) AS municipio,
               bm.precio_venta_m2_p50, bm.precio_arriendo_p50, bm.yield_bruto, bm.estado_precio
        FROM raw.barrios b
        JOIN analytics.barrios_mercado bm ON bm.barrio_id = b.id
        WHERE unaccent(lower(b.nombre)) LIKE '%' || unaccent(lower($1)) || '%'
        ORDER BY (unaccent(lower(b.nombre)) = unaccent(lower($1))) DESC, length(b.nombre)
        LIMIT 3
    """, escape_like(q))
    if not rows:
        return {"error": f"No encontré datos de mercado para «{q}». Revisa el nombre del barrio."}
    med = await _leer(pool, """
        SELECT barrio_id, tipo_inmueble, m2_mediana, m2_p25, m2_p75, arr_mediana
        FROM analytics.barrios_medianas WHERE barrio_id = ANY($1::int[])
    """, [x["id"] for x in rows])
    out = []
    for b in rows:
        out.append({
            "barrio": b["nombre"], "comuna": b["comuna"], "municipio": b["municipio"],
            "venta_m2_tipico": _plata(b["precio_venta_m2_p50"]),
            "arriendo_mensual_tipico": _plata(b["precio_arriendo_p50"]),
            "ganancia_anual_arriendo_pct": float(b["yield_bruto"]) if b["yield_bruto"] is not None else None,
            "nivel_de_precios": b["estado_precio"],
            "por_tipo": [{
                "tipo": m["tipo_inmueble"], "venta_m2_tipico": _plata(m["m2_mediana"]),
                "rango_m2": f"{_plata(m['m2_p25'])} – {_plata(m['m2_p75'])}",
                "arriendo_tipico": _plata(m["arr_mediana"]),
            } for m in med if m["barrio_id"] == b["id"]],
        })
    return {"resultados": out}


async def t_mis_zonas(pool, r: Realtor, **_) -> dict:
    zonas = await _leer(pool, _ZONAS_SQL, r.agent_id)
    return {"zonas": [{"nombre": z["nombre"], "nivel": z["nivel"], "plan": z["tier"],
                       "pago_mensual": _plata(z["precio_mensual"])} for z in zonas]}


# ─────────────────────── registro para el modelo ───────────────────────

Herramienta = Callable[..., Awaitable[dict]]

HERRAMIENTAS: dict[str, Herramienta] = {
    "avisos_de_hoy": t_avisos_de_hoy,
    "mis_visitas": t_mis_visitas,
    "mis_listings": t_mis_listings,
    "mis_propietarios": t_mis_propietarios,
    "mercado_barrio": t_mercado_barrio,
    "mis_zonas": t_mis_zonas,
}

# Esquemas en formato de tool calling de Ollama (compatible OpenAI).
ESQUEMAS: list[dict] = [
    {"type": "function", "function": {
        "name": "avisos_de_hoy",
        "description": "Lo que el realtor debe hacer YA: visitas sin responder, visitas de hoy/mañana, "
                       "seguimientos atrasados, propietarios esperando respuesta, listings con problemas.",
        "parameters": {"type": "object", "properties": {}, "required": []}}},
    {"type": "function", "function": {
        "name": "mis_visitas",
        "description": "Solicitudes de visita del realtor con nombre, teléfono, inmueble, fecha y datos del comprador "
                       "(presupuesto, plazo, crédito).",
        "parameters": {"type": "object", "properties": {
            "etapa": {"type": "string",
                      "enum": ["todas", "por_confirmar", "agendadas", "seguimiento", "terminadas"],
                      "description": "por_confirmar=sin responder, agendadas=confirmadas, "
                                     "seguimiento=ya visitaron y siguen interesados, terminadas=perdidas"}},
            "required": []}}},
    {"type": "function", "function": {
        "name": "mis_listings",
        "description": "Inmuebles del realtor con su rendimiento de 30 días (vistas, contactos, guardados, "
                       "visitas pedidas), precio frente al barrio, cuál es su MEJOR listing y cuál conviene "
                       "DESTACAR/impulsar (ya calculado). Úsala para cualquier pregunta sobre sus listings.",
        "parameters": {"type": "object", "properties": {}, "required": []}}},
    {"type": "function", "function": {
        "name": "mis_propietarios",
        "description": "Propietarios que le llegaron al realtor para captar su inmueble y cuántos hay "
                       "disponibles en el pool de su zona.",
        "parameters": {"type": "object", "properties": {}, "required": []}}},
    {"type": "function", "function": {
        "name": "mercado_barrio",
        "description": "Precios de mercado de un barrio del Valle de Aburrá: m² de venta típico, arriendo típico, "
                       "ganancia anual por arriendo y rangos por tipo de inmueble.",
        "parameters": {"type": "object", "properties": {
            "barrio": {"type": "string", "description": "Nombre del barrio, ej. 'Laureles', 'El Poblado'"}},
            "required": ["barrio"]}}},
    {"type": "function", "function": {
        "name": "mis_zonas",
        "description": "Zonas (barrios o comunas) que el realtor patrocina y cuánto paga por cada una.",
        "parameters": {"type": "object", "properties": {}, "required": []}}},
]


_PARAMS: dict[str, set[str]] = {
    e["function"]["name"]: set(e["function"]["parameters"]["properties"]) for e in ESQUEMAS
}


async def ejecutar(pool, r: Realtor, nombre: str, argumentos: dict | str | None) -> str:
    """Corre una herramienta por nombre y devuelve JSON (texto) para el modelo.
    Nunca lanza: los errores vuelven como {"error": ...} para que el modelo se recupere."""
    fn = HERRAMIENTAS.get(nombre)
    if fn is None:
        return json.dumps({"error": f"No existe la herramienta {nombre}"}, ensure_ascii=False)
    if isinstance(argumentos, str):
        try:
            argumentos = json.loads(argumentos or "{}")
        except (json.JSONDecodeError, ValueError):
            argumentos = {}
    # Lista blanca: solo los parámetros declarados en el esquema de ESA herramienta, y
    # solo texto corto. Así el modelo nunca puede colar un agent_id, pool, etc.
    permitidos = _PARAMS.get(nombre, set())
    args = {k: v[:100] for k, v in (argumentos if isinstance(argumentos, dict) else {}).items()
            if k in permitidos and isinstance(v, str)}
    try:
        res = await fn(pool, r, **args)
    except Exception as e:  # noqa: BLE001 — el modelo recibe el error y sigue
        res = {"error": f"La consulta falló: {type(e).__name__}"}
    return json.dumps(res, ensure_ascii=False, default=str)
