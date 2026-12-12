"""Controles anti-alucinación del asistente. Corren en CÓDIGO, no dependen del modelo.

Un modelo pequeño (8B) no se autocontrola bien: en pruebas inventó el m² de un barrio
sin consultar y dijo "la visita ya está borrada" cuando no puede borrar nada. Por eso
cada respuesta pasa por aquí antes de llegar al realtor:

1. pedido_de_cambio(): si el realtor pide modificar algo (borrar, confirmar, aceptar…),
   se responde con texto fijo: el asistente es de solo consulta. El modelo ni participa.
2. necesita_datos(): si la pregunta es sobre SUS datos o el mercado y el modelo no
   consultó ninguna herramienta, la respuesta no vale.
3. verificar(): toda cifra relevante y todo nombre propio de la respuesta tiene que
   aparecer en lo que devolvieron las herramientas (o en los avisos del sistema).
   También se rechaza cualquier frase que diga que hizo un cambio ("ya está borrada").

Si algo falla, el agente reintenta una vez; si sigue fallando, responde "no estoy
seguro" y queda registrado para que el admin lo revise.
"""
from __future__ import annotations

import re
import unicodedata

# ───────────────────────── 1. pedidos de cambio ─────────────────────────

_VERBOS_CAMBIO = (
    r"borr|elimin|cancel|confirm|acept|rechaz|descart|agend|reagend|cambi|modific|"
    r"actualiz|edit|public|despublic|paus|marc|asign|tom|suelt|solt|baj|sub"
)
# Imperativo o petición directa: "borra…", "bórrame…", "puedes confirmar…", "quiero cancelar…"
_PEDIDO_RE = re.compile(
    rf"^\s*¿?\s*(?:por favor\s+|porfa\s+)?(?:(?:me\s+)?(?:puedes|podrías|podrias|quiero|necesito|hazme el favor de)\s+)?"
    rf"(?:{_VERBOS_CAMBIO})\w*",
    re.I,
)
# "sube/baja" solo cuentan como cambio si hablan de precio/fotos/listing.
_SUBE_BAJA_RE = re.compile(r"^\s*(?:sub|baj)\w*\s+(?:el\s+)?(?:precio|fotos?|listing|inmueble)", re.I)

_DONDE = [
    (re.compile(r"visita", re.I), "Bandeja › Visitas"),
    (re.compile(r"propietari|dueñ|pool", re.I), "Bandeja › Propietarios"),
    (re.compile(r"listing|inmueble|apartamento|casa|precio|foto|destac", re.I), "Mis listings"),
]


def pedido_de_cambio(pregunta: str) -> str | None:
    """Si el realtor pide modificar algo, devuelve la respuesta fija. Si no, None."""
    p = _norm(pregunta).strip()  # sin tildes: "bájale" → "bajale"
    es_pedido = bool(_PEDIDO_RE.match(p))
    if re.match(r"^\s*(?:sub|baj)", p, re.I) and not _SUBE_BAJA_RE.match(p):
        es_pedido = False
    if not es_pedido:
        return None
    donde = next((d for rx, d in _DONDE if rx.search(p)), "la app")
    return (f"Yo solo puedo consultar tu información: no puedo hacer cambios. "
            f"Eso lo haces tú en {donde}, en un toque. ¿Quieres que te muestre lo que hay ahí?")


# ───────────────────────── 2. ¿necesita datos? ─────────────────────────

_TEMAS_DATOS = re.compile(
    r"\b(mis?|tengo|tienes|cu[aá]nt|cu[aá]l|qui[eé]n|qu[eé] .*(pendiente|hoy|ma[ñn]ana)|"
    r"listing|inmueble|apartamento|casa|oficina|visita|cliente|comprador|lead|propietari|"
    r"precio|vale|cuesta|m2|m²|metro|barrio|zona|comuna|arriendo|mercado|destac|impuls|rendimiento|mejor|peor)",
    re.I,
)


def necesita_datos(pregunta: str) -> bool:
    return bool(_TEMAS_DATOS.search(pregunta))


# ───────────────────────── 3. verificación ─────────────────────────

def _norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "")
    return "".join(c for c in s if not unicodedata.combining(c)).lower()


# $ 6.730.769 · 6730769 · 6,7 millones · 15% · 4.5%
_NUM_RE = re.compile(r"(\d[\d.,]*)\s*(%|millones?|mill)?", re.I)
# Dos o más palabras con mayúscula seguidas (nombres de personas/barrios): "Sara Vélez".
# Solo espacios en la MISMA línea: con \s cruzaba saltos de línea y leía
# "…Simulador\n\nLuego…" como el nombre "Simulador Luego" (falso positivo real).
_NOMBRE_RE = re.compile(
    r"\b([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:[ \t]+(?:de|del|la|las|los|el)?[ \t]*[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)+)")
# Frases que afirman haber hecho un cambio.
_ACCION_RE = re.compile(
    r"\b(ya\s+)?(est[aá]|qued[oó]|fue|ha sido)\s+(borrad|eliminad|cancelad|confirmad|actualizad|"
    r"agendad|aceptad|rechazad|publicad|cambiad|modificad|marcad)\w*"
    r"|\b(borr[eé]|elimin[eé]|confirm[eé]|cancel[eé]|actualic[eé]|agend[eé]|acept[eé]|cambi[eé]|marqu[eé])\b",
    re.I,
)
# Palabras con mayúscula que no son datos (secciones de la app, marcas, saludos).
_PERMITIDOS = {
    "bandeja", "visitas", "mis listings", "propietarios", "agendadas", "por confirmar",
    "en seguimiento", "terminadas", "whatsapp", "soci", "valle de aburra", "medellin",
    "colombia", "resultados", "herramientas", "interesados", "simulador", "comparador", "cuenta",
    "bandeja y agenda",
}


# Palabras que van con mayúscula sin ser datos: saludos, tratamientos, días, meses.
# ("¡Hola Sara!" → solo "sara" se verifica.)
_COMUNES = {
    "hola", "buenas", "buenos", "dias", "tardes", "noches", "gracias", "querido", "querida",
    "estimado", "estimada", "senor", "senora", "senorita", "don", "dona", "hey", "listo", "claro",
    "perfecto", "saludos", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo",
    "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre",
    "octubre", "noviembre", "diciembre", "mensaje", "listo", "aqui", "tienes",
}


def _numeros(texto: str) -> list[tuple[str, int | float]]:
    """Números 'relevantes' de un texto: plata, porcentajes y cifras >= 100."""
    out = []
    for m in _NUM_RE.finditer(texto):
        bruto, sufijo = m.group(1).strip(".,"), (m.group(2) or "").lower()
        if not bruto:
            continue
        if sufijo == "%":
            try:
                out.append((m.group(0), float(bruto.replace(",", "."))))
            except ValueError:
                pass
            continue
        digitos = re.sub(r"\D", "", bruto)
        if not digitos:
            continue
        if sufijo.startswith("mill"):
            try:
                out.append((m.group(0), round(float(bruto.replace(".", "").replace(",", ".")) * 1_000_000)))
            except ValueError:
                pass
            continue
        # Fechas/horas tipo 25/11 o 8:27 no llegan aquí (el regex corta en / y :).
        if len(digitos) >= 3:
            out.append((m.group(0), int(digitos)))
    return out


def _numero_en_evidencia(valor, evid_nums: set, evid_pcts: list[float]) -> bool:
    if isinstance(valor, float):  # porcentaje
        return any(abs(valor - p) <= 0.6 for p in evid_pcts) or round(valor) in evid_nums
    v = valor
    if v in evid_nums:
        return True
    # Redondeos: "6,7 millones" vs 6.730.769 → tolerancia 2%.
    return any(n and abs(v - n) / n <= 0.02 for n in evid_nums if n >= 1000 and v >= 1000)


# "toca «Confirmar visita»", "marca 'oferta confirmada'": el botón tiene que existir.
_BOTON_RE = re.compile(
    r"\b(?:toca|tocas|marca|marcas|pulsa|presiona|selecciona|dale (?:clic|click) a|clic en|click en|"
    r"bot[oó]n|opci[oó]n)\s+(?:el bot[oó]n\s+|la opci[oó]n\s+|en\s+)?[\"«“'*]+([^\"»”'*\n]{2,40})[\"»”'*]+",
    re.I,
)


def _etiquetas_conocidas() -> set[str]:
    """Botones/secciones reales: lo que está en negrita en la guía + secciones de la app."""
    from api.services.asistente.guia import GUIAS
    et = set(_PERMITIDOS)
    for g in GUIAS:
        for t in (g.titulo, g.resultado, *g.pasos):
            et.update(_norm(x) for x in re.findall(r"\*\*([^*]+)\*\*", t))
    return et


def verificar(respuesta: str, evidencia: str) -> list[str]:
    """Devuelve la lista de problemas encontrados (vacía = respuesta OK)."""
    problemas: list[str] = []
    if _ACCION_RE.search(respuesta):
        problemas.append("afirma haber hecho un cambio (el asistente es solo lectura)")
    conocidas = _etiquetas_conocidas()
    for m in _BOTON_RE.finditer(respuesta):
        if _norm(m.group(1)).strip(" .") not in conocidas:
            problemas.append(f"botón o sección que no existe en la app: «{m.group(1)}»")

    evid_norm = _norm(evidencia)
    evid_nums: set[int] = set()
    evid_pcts: list[float] = []
    for _, v in _numeros(evidencia):
        if isinstance(v, float):
            evid_pcts.append(v)
        else:
            evid_nums.add(v)
    # Los JSON traen floats sin formato (5.02) → también como porcentaje posible.
    for m in re.finditer(r"\d+\.\d+", evidencia):
        evid_pcts.append(float(m.group(0)))
    for m in re.finditer(r"\d+", evidencia):
        evid_nums.add(int(m.group(0)))

    for texto, valor in _numeros(respuesta):
        if isinstance(valor, int) and valor < 100:
            continue
        if not _numero_en_evidencia(valor, evid_nums, evid_pcts):
            problemas.append(f"cifra sin respaldo en los datos: {texto.strip()}")

    for m in _NOMBRE_RE.finditer(respuesta):
        nombre = m.group(1)
        n = _norm(nombre)
        if n in _PERMITIDOS or any(n.startswith(p) for p in _PERMITIDOS):
            continue
        # Basta con que todas sus palabras significativas estén en la evidencia.
        palabras = [w for w in n.split() if len(w) > 3 and w not in _COMUNES]
        if palabras and not all(w in evid_norm for w in palabras):
            problemas.append(f"nombre sin respaldo en los datos: {nombre}")
    return problemas


_NO_SABE_RE = re.compile(
    r"no estoy segur|no tengo (?:ese|esa|esos|esas|el|la|los|las)? ?(?:dato|informaci|registro)|"
    r"no tengo c[oó]mo saber|no tengo acceso|no puedo (?:responder|saber|confirmar|decir)|no cuento con|"
    r"no (?:aparece|est[aá]) en (?:mis|tus|los) (?:datos|herramientas|registros)|avis[eé] al equipo",
    re.I,
)


def admite_no_saber(respuesta: str) -> bool:
    """El modelo dijo que no sabe (aunque no haya llamado reportar_al_equipo):
    igual debe quedar registrado para el admin."""
    return bool(_NO_SABE_RE.search(respuesta or ""))


RESPUESTA_NO_SEGURO = (
    "No estoy seguro de esa respuesta y prefiero no darte un dato equivocado. "
    "Ya le pasé tu pregunta al equipo para que la revise. Mientras tanto, la información "
    "exacta la encuentras en tu Bandeja o en Mis listings."
)
