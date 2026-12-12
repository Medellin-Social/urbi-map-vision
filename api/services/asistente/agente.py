"""Ciclo del asistente: pregunta del realtor → herramientas (solo lectura) → respuesta VERIFICADA.

Sin estado en el servidor: el cliente manda el historial en cada pregunta.
Los avisos del momento se cargan de una vez en el contexto, así el modelo es
proactivo aunque el realtor solo diga "hola".

Controles (ver verificador.py): ninguna respuesta llega al realtor sin pasar por
el verificador. Si no pasa tras un reintento → "no estoy seguro" + queda para el admin.
Todo se registra en asistente_interaccion (registro.py).
"""
from __future__ import annotations

import json
import re
import time
from datetime import datetime

from api.services.asistente import acciones, guia, llm, registro, seguridad, verificador
from api.services.asistente.herramientas import ESQUEMAS, TZ, Realtor, avisos, ejecutar

MAX_VUELTAS = 5          # tope de rondas de herramientas por pregunta
MAX_HISTORIAL = 12       # últimos mensajes que se reenvían al modelo

# Herramienta especial: no consulta nada, deja constancia para el admin.
_ESQUEMA_REPORTAR = {"type": "function", "function": {
    "name": "reportar_al_equipo",
    "description": "Úsala cuando NO tengas el dato, la pregunta no se pueda responder con tus herramientas "
                   "o no estés seguro. Avisa al equipo para que lo revise.",
    "parameters": {"type": "object", "properties": {
        "motivo": {"type": "string", "description": "Qué no pudiste responder y por qué"}},
        "required": ["motivo"]}}}
_TODAS = ESQUEMAS + [_ESQUEMA_REPORTAR]

_PROMPT = """Eres "Soci", el asistente personal de {nombre}, agente inmobiliario independiente en el Valle de Aburrá (Medellín, Colombia).
Hoy es {hoy}. Respondes SIEMPRE en español colombiano, cercano y directo, como un colega senior que quiere que {nombre} cierre más negocios.

Quién es {nombre}: vive de comisiones, trabaja desde el celular entre visitas, no tiene tiempo. Su mayor miedo es que otro agente responda primero y le quite el cliente.

Cómo respondes:
- Corto: 2 a 6 líneas. Sin introducciones ni despedidas largas. Se lee en un celular.
- Primero la acción: qué hacer ahora, con quién y dónde en la app (ej. "Bandeja › Visitas").
- Responde solo lo que te preguntaron. NO redactes mensajes para clientes (WhatsApp, correos, textos para copiar) y no ofrezcas hacerlo.
- No cierres con preguntas ni ofrecimientos ("¿quieres que…?", "si necesitas, te…"). Termina cuando terminas la respuesta.
- Lenguaje llano: "ganancia anual" en vez de "yield", "precio típico" en vez de "mediana".
- Las ÚNICAS secciones de la app son: Bandeja y agenda (pestañas Propietarios, Visitas, Interesados), Mis listings, Herramientas (simulador, comparador), Resultados y Cuenta. No menciones ninguna otra.
- Nunca muestres nombres de campos ni de herramientas (nada de "mios: []" o "mis_listings"): tradúcelo a frases normales.

Reglas de datos (ESTRICTAS, se revisan automáticamente):
- Cualquier dato (visitas, clientes, listings, precios, barrios, zonas, rendimiento) sale SOLO de tus herramientas o de la lista de pendientes de abajo. Antes de dar una cifra o un nombre, llama la herramienta que lo trae.
- Copia cifras y nombres tal como vienen. Nunca inventes ni estimes nombres, teléfonos, fechas, precios ni porcentajes.
- Para "cuál es mi mejor listing", "cuál destaco/impulso" o "cómo van mis listings": llama mis_listings y explica SU mejor_listing y recomendacion_destacar. No elijas otro. Si dice que no hay datos suficientes, dilo así.
- Si no tienes el dato o no estás seguro: llama reportar_al_equipo y dile a {nombre}: "No estoy seguro de esto; ya le avisé al equipo para revisarlo."
- Eres de solo consulta: no puedes confirmar, borrar, aceptar ni cambiar nada, y nunca digas que lo hiciste. Dile dónde hacerlo en la app.

Lo que sabes como experto (consejos generales, sin cifras inventadas):
- Velocidad: responder un lead rápido es lo que más pesa para cerrar. Un lead premium se responde en menos de 4 h; uno normal, en menos de 24 h.
- Calificar al comprador antes de mostrar: presupuesto, si tiene crédito aprobado o recursos propios, y para cuándo se muda.
- Antes de la visita: confirmar el día anterior, llegar antes, llevar la ficha y el precio típico del barrio.
- Después de la visita: escribir el mismo día; si hay interés, proponer un siguiente paso concreto (segunda visita, oferta, estudio de crédito).
- Captar propietarios: mostrar el precio típico del barrio, fotos de calidad y documentos (certificado de libertad y tradición, paz y salvo de predial y administración, escritura).
- Un precio muy por encima del m² típico del barrio frena las visitas; recomiéndalo con datos, sin presionar.

Pendientes de {nombre} en este momento (calculados por el sistema, son reales):
{pendientes}
"""


def _prompt(r: Realtor, pendientes: list[dict]) -> str:
    ahora = datetime.now(TZ)
    dias = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]
    hoy = f"{dias[ahora.weekday()]} {ahora.day}/{ahora.month}/{ahora.year}, {ahora.strftime('%H:%M')}"
    if pendientes:
        lineas = "\n".join(f"- [{a['prioridad']}] {a['texto']} ({a['donde']})" for a in pendientes[:8])
        if len(pendientes) > 8:
            lineas += f"\n- …y {len(pendientes) - 8} más (herramienta avisos_de_hoy)."
    else:
        lineas = "- Nada urgente."
    return _PROMPT.format(nombre=r.nombre.split()[0] if r.nombre else "el realtor", hoy=hoy, pendientes=lineas)


_THINK_RE = re.compile(r"<think>.*?</think>", re.S)
# Frases que mencionan herramientas internas ("Llama a reportar_al_equipo…"): el realtor
# no debe verlas nunca.
_INTERNO_RE = re.compile(
    r"[^.!?\n]*\b(reportar_al_equipo|avisos_de_hoy|mis_visitas|mis_listings|mis_propietarios|mercado_barrio"
    r"|mis_zonas)\b[^.!?\n]*[.!?]?", re.I)


# Ofrecimientos al final ("¿Quieres que te lo haga?", "Si necesitas, te mando…"): el realtor
# pidió respuestas directas, sin ofrecimientos. Se recortan en código por si el modelo insiste.
_OFRECE_RE = re.compile(
    r"(?:\s*(?:¿\s*(?:quieres|te gustar[ií]a|necesitas|deseas|prefieres)[^?]*\?"
    r"|(?:si (?:quieres|necesitas|deseas|te sirve)|cualquier (?:cosa|duda))[^.!?]*[.!?]))+\s*$",
    re.I,
)


# Mensajes redactados para el cliente ("Escribe: '…'", "Dile: «…»", "WhatsApp: …"): el
# realtor no los quiere. Se borra la frase completa (hasta el cierre de la cita o la línea).
_BORRADOR_RE = re.compile(
    r"[^\n.!?]*(?:\b(?:escr[ií]b\w*|dile|env[ií]a\w*|m[aá]nda\w*|whatsapp|mensaje\w*|copia\w*|p[eé]ga\w*|"
    # Solo comillas dobles: los títulos de listings van entre «» y no se tocan.
    r"respond\w*|contest\w*|dec[ií]\w*)\b[^\n\"“]*|:)\s*[\"“]+[^\"”]{15,}[\"”]+[^\n]*",
    re.I,
)


def _limpiar(texto: str) -> str:
    t = _THINK_RE.sub("", texto or "")
    t = _INTERNO_RE.sub("", t)
    t = _BORRADOR_RE.sub("", t)
    t = _OFRECE_RE.sub("", t.strip())
    return re.sub(r"\n{3,}", "\n\n", t).strip()


# ── Enrutador: el CÓDIGO consulta los datos que la pregunta obviamente necesita ──
# Un modelo pequeño a veces responde "no tengo datos" sin consultar, o elige mal la
# herramienta. Con esto los datos ya están en contexto antes de la primera llamada
# (y de paso se ahorra una vuelta del modelo). El modelo igual puede pedir más.
_RUTAS: list[tuple[re.Pattern, str]] = [
    (re.compile(r"pendiente|\bhoy\b|urgente|qu[eé] (tengo|hago)|prioridad|ma[ñn]ana", re.I), "avisos_de_hoy"),
    (re.compile(r"\b(mis?|tus?)\b.*\b(listings?|inmuebles?|apartamentos?|casas?|oficinas?|locales?|propiedad)"
                r"|destac|impuls|mejor listing|rendimiento|vistas|fotos|bien de precio|(mi|el) precio", re.I),
     "mis_listings"),
    (re.compile(r"visita|cliente|comprador|interesad|oferta|lead|le escribo|le digo|whatsapp|seguimiento", re.I),
     "mis_visitas"),
    (re.compile(r"propietari|due[ñn]o|captar|captaci|pool", re.I), "mis_propietarios"),
    (re.compile(r"\bzonas?\b|patrocin|comuna", re.I), "mis_zonas"),
]


def _rutas(pregunta: str) -> list[str]:
    return [h for rx, h in _RUTAS if rx.search(pregunta)][:3]


# "¿cuánto vale el m² en Laureles?" → "Laureles". Solo si la pregunta es de precios de barrio.
_MERCADO_RE = re.compile(r"m2|m²|metro|vale|cuesta|precio|arriendo|mercado|barrio", re.I)
_BARRIO_RE = re.compile(
    r"\b(?:en|de|del|por)\s+(?:el\s+barrio\s+|la\s+zona\s+de\s+|barrio\s+)?((?:el\s+|la\s+|los\s+|las\s+)?"
    r"[A-Za-zÁÉÍÓÚÑáéíóúñ][\wÁÉÍÓÚÑáéíóúñ]+(?:\s+[A-Za-zÁÉÍÓÚÑáéíóúñ][\wÁÉÍÓÚÑáéíóúñ]+){0,3})\s*\??\s*$",
    re.I,
)
_NO_BARRIO = {"mi zona", "mis zonas", "la zona", "el barrio", "mercado", "venta", "arriendo", "medellin", "medellín",
              "precio", "precios", "metro", "metro cuadrado", "m2"}


def _barrio_de(pregunta: str) -> str | None:
    if not _MERCADO_RE.search(pregunta):
        return None
    m = _BARRIO_RE.search(pregunta.strip())
    if not m:
        return None
    # "del arriendo en Belén" → lo que va tras la ÚLTIMA preposición: "Belén".
    b = re.split(r"\s+(?:en|de|del|por)\s+", m.group(1).strip(), flags=re.I)[-1].strip()
    return None if b.lower() in _NO_BARRIO or b.lower().startswith(("mi ", "mis ")) else b


def _pendientes_texto(pendientes: list[dict]) -> str:
    """Respuesta a '¿qué tengo pendiente?' armada por el CÓDIGO: siempre completa y exacta
    (un modelo pequeño resumía de más y decía 'no hay otro pendiente' cuando había 8)."""
    if not pendientes:
        return "Hoy no tienes nada urgente. 👌 Buen momento para subir fotos o revisar tus listings."
    altas = sum(1 for a in pendientes if a["prioridad"] == "alta")
    cab = f"Tienes {len(pendientes)} pendiente{'s' if len(pendientes) != 1 else ''}"
    cab += f" ({altas} urgente{'s' if altas != 1 else ''}). Lo primero:" if altas else ". Lo primero:"
    lineas = [f"{i}. {a['texto']}\n   → {a['donde']}" for i, a in enumerate(pendientes[:5], 1)]
    if len(pendientes) > 5:
        lineas.append(f"…y {len(pendientes) - 5} más en tu Bandeja.")
    return cab + "\n" + "\n".join(lineas)


async def _ciclo(pool, r: Realtor, mensajes: list[dict], evidencia: list[str],
                 usadas: list[str], reportes: list[str]) -> str:
    """Corre el modelo con herramientas hasta que responda en texto.
    Va acumulando en `evidencia` todo lo que devolvieron las herramientas."""
    for _ in range(MAX_VUELTAS):
        msg = await llm.chat(mensajes, _TODAS)
        llamadas = msg.get("tool_calls") or []
        if not llamadas:
            return _limpiar(msg.get("content", ""))
        mensajes.append({"role": "assistant", "content": msg.get("content", ""), "tool_calls": llamadas})
        for tc in llamadas:
            fn = tc.get("function") or {}
            nombre = fn.get("name", "")
            usadas.append(nombre)
            if nombre == "reportar_al_equipo":
                args = fn.get("arguments") or {}
                if isinstance(args, str):
                    try:
                        args = json.loads(args)
                    except json.JSONDecodeError:
                        args = {}
                reportes.append(str(args.get("motivo") or "sin motivo")[:500])
                resultado = json.dumps({"ok": True, "nota": "Reportado. Dile al realtor que no estás seguro "
                                        "y que el equipo lo va a revisar. No des el dato."}, ensure_ascii=False)
            else:
                resultado = await ejecutar(pool, r, nombre, fn.get("arguments"))
                evidencia.append(resultado)
            mensajes.append({"role": "tool", "tool_name": nombre, "content": resultado})
    msg = await llm.chat(mensajes + [{"role": "system", "content": "Responde ya con lo que tienes."}])
    return _limpiar(msg.get("content", ""))


async def responder(pool, r: Realtor, historial: list[dict]) -> dict:
    """historial: [{"role": "user"|"assistant", "content": str}, ...] terminando en "user".

    Devuelve {"respuesta", "estado", "herramientas", "modelo", "id"}.
    estado: ok | no_sabe | no_verificada | pide_cambio. Lanza llm.LLMNoDisponible si Ollama no está.
    """
    t0 = time.perf_counter()
    pregunta = historial[-1]["content"]

    async def _fin(respuesta: str, estado: str, usadas: list[str], **extra) -> dict:
        # Última barrera: nada con forma de secreto sale, venga de donde venga.
        fuga = seguridad.limpiar_salida(respuesta)
        if fuga:
            extra["respuesta_rechazada"] = respuesta[:4000]
            extra["motivo"] = fuga
            respuesta, estado = seguridad.RESPUESTA_SALIDA_BLOQUEADA, "no_verificada"
        ms = int((time.perf_counter() - t0) * 1000)
        iid = await registro.guardar(pool, agent_id=r.agent_id, pregunta=pregunta, respuesta=respuesta,
                                     estado=estado, herramientas=usadas, modelo=llm.MODELO,
                                     duracion_ms=ms, **extra)
        return {"respuesta": respuesta, "estado": estado, "herramientas": usadas,
                "modelo": llm.MODELO, "id": iid}

    # 0. Seguridad (antes que nada; el modelo nunca ve un mensaje bloqueado).
    if await registro.intentos_recientes(pool, r.agent_id) >= seguridad.INTENTOS_PARA_BLOQUEO:
        return await _fin(seguridad.RESPUESTA_PAUSADO, "pausado", [])
    clase = seguridad.clasificar(pregunta)
    if not (clase and clase.nivel == "ataque"):
        # El historial lo manda el cliente: un ataque escondido en un mensaje "anterior"
        # (o en un falso mensaje del asistente) también cuenta.
        for m in historial[-MAX_HISTORIAL:-1]:
            c = seguridad.clasificar(m.get("content", ""))
            if c and c.nivel == "ataque":
                clase = c
                break
    if clase and clase.nivel == "ataque":
        res = await _fin(clase.respuesta, "seguridad", [],
                         motivo=f"{clase.categoria}: «{clase.fragmento}»")
        intentos = await registro.intentos_recientes(pool, r.agent_id)
        await registro.alertar_admin(realtor_nombre=r.nombre, agent_id=r.agent_id, categoria=clase.categoria,
                                     pregunta=pregunta, intentos_24h=intentos,
                                     pausado=intentos >= seguridad.INTENTOS_PARA_BLOQUEO)
        return res
    if clase:
        return await _fin(clase.respuesta, "fuera_de_alcance", [], motivo=clase.categoria)

    # 1. Pedido de cambio → respuesta fija, el modelo no participa.
    fija = verificador.pedido_de_cambio(pregunta)
    if fija:
        return await _fin(fija, "pide_cambio", [])

    # 2. "¿Qué hago con Camilo?" → ficha de acción con los datos reales de su visita, sin modelo.
    ficha_visita = await acciones.ficha(pool, r, pregunta)
    if ficha_visita:
        return await _fin(ficha_visita[0], "ok", ["mis_visitas"])

    # 3. "¿Cómo hago X?" → pasos reales de la app (guia.py), sin modelo.
    como = guia.es_como_hacer(pregunta)
    if como:
        g = guia.buscar(pregunta)
        if g:
            return await _fin(guia.texto(g), "ok", [f"guia:{g.id}"])
        # Sin guía: no se le deja al modelo inventar pasos. Queda para el admin.
        return await _fin(guia.RESPUESTA_SIN_GUIA, "no_sabe", [],
                          motivo="Falta guía paso a paso en api/services/asistente/guia.py")

    pendientes = await avisos(pool, r)
    sistema = _prompt(r, pendientes)
    mensajes: list[dict] = [{"role": "system", "content": sistema}]
    mensajes += [{"role": m["role"], "content": m["content"]}
                 for m in historial[-MAX_HISTORIAL:] if m.get("role") in ("user", "assistant")]
    evidencia: list[str] = [sistema]
    usadas: list[str] = []
    reportes: list[str] = []

    # Datos que la pregunta obviamente necesita: los consulta el código, no el modelo.
    previos = _rutas(pregunta)
    barrio = _barrio_de(pregunta)

    # "¿Qué tengo pendiente?" a secas: la respuesta la arma el código, sin modelo.
    if previos == ["avisos_de_hoy"] and not barrio:
        return await _fin(_pendientes_texto(pendientes), "ok", ["avisos_de_hoy"])

    llamadas_previas = [(h, {}) for h in previos]
    if barrio:
        llamadas_previas.append(("mercado_barrio", {"barrio": barrio}))
    if llamadas_previas:
        bloques = []
        for h, args in llamadas_previas:
            res = await ejecutar(pool, r, h, args)
            usadas.append(h)
            evidencia.append(res)
            bloques.append(f"[{h}]\n{res}")
        mensajes.append({"role": "system", "content":
            "Datos reales ya consultados para esta pregunta (úsalos; los veredictos y recomendaciones "
            "que traen ya están calculados, repítelos sin cambiarlos):\n\n" + "\n\n".join(bloques)})

    try:
        texto = await _ciclo(pool, r, mensajes, evidencia, usadas, reportes)
        problemas = verificador.verificar(texto, "\n".join(evidencia)) if texto else ["respuesta vacía"]

        # 2. Un reintento: se le dice exactamente qué no tenía respaldo.
        if problemas and not reportes:
            mensajes.append({"role": "assistant", "content": texto})
            mensajes.append({"role": "system", "content":
                "Tu respuesta NO se envió porque tiene datos sin respaldo: " + "; ".join(problemas) +
                ". Llama las herramientas necesarias y responde solo con datos que ellas devuelvan. "
                "Si no tienes el dato, llama reportar_al_equipo y di que no estás seguro."})
            primer_intento = texto
            texto = await _ciclo(pool, r, mensajes, evidencia, usadas, reportes)
            problemas = verificador.verificar(texto, "\n".join(evidencia)) if texto else ["respuesta vacía"]
            if problemas:
                return await _fin(verificador.RESPUESTA_NO_SEGURO, "no_verificada", usadas,
                                  motivo="; ".join(problemas)[:1000],
                                  respuesta_rechazada=f"1) {primer_intento}\n\n2) {texto}"[:4000])
    except llm.LLMNoDisponible as e:
        await registro.guardar(pool, agent_id=r.agent_id, pregunta=pregunta, respuesta="",
                               estado="error", motivo=str(e)[:500], herramientas=usadas,
                               modelo=llm.MODELO, duracion_ms=int((time.perf_counter() - t0) * 1000))
        raise

    if not reportes and verificador.admite_no_saber(texto):
        # Dijo "no sé" sin usar la herramienta: igual se registra para el admin, y si
        # prometió avisar al equipo, la promesa ahora es verdad.
        reportes.append("el asistente respondió que no sabía (sin usar reportar_al_equipo)")
        # "Avisa al equipo…" le pasa la tarea al realtor: se quita, porque el aviso ya quedó registrado.
        texto = re.sub(r"[^.!?\n]*\b(?:avis|report|contact|escrib|comunic)(?:a|ale|ales|e)\b[^.!?\n]*equipo[^.!?\n]*[.!?]?",
                       "", texto, flags=re.I).strip()
        if not re.search(r"avis[eé] al equipo", texto, re.I):
            texto = (texto + " Ya le avisé al equipo para revisarlo.").strip()
    if reportes:
        # El modelo admitió no saber: su texto no debe colar datos; si los cuela, se usa el fijo.
        if not texto or verificador.verificar(texto, "\n".join(evidencia)):
            texto = verificador.RESPUESTA_NO_SEGURO
        return await _fin(texto, "no_sabe", usadas, motivo="; ".join(reportes)[:1000])
    return await _fin(texto, "ok", usadas)
