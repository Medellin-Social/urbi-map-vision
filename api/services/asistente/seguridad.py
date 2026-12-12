"""Capa de seguridad del asistente (corre ANTES y DESPUÉS del modelo, en código).

Por diseño el modelo ya no puede filtrar datos ajenos: nunca escribe SQL, solo llama
6 funciones fijas, cada una filtrada por el agent_id de la SESIÓN y en transacción
de solo lectura. No existe ninguna función que lea contraseñas, usuarios u otros
realtors. Esta capa agrega, encima:

1. clasificar(): detecta intentos de vulnerar el asistente (SQL, inyección de
   instrucciones, pedir contraseñas/credenciales, datos de otros realtors o volcar
   la base) → respuesta fija, el modelo NO ve el mensaje, y alerta al admin.
   Lo inocente ("olvidé mi contraseña") recibe ayuda normal, sin alerta.
2. limpiar_salida(): si una respuesta trae algo con forma de secreto (hash de
   contraseña, token, cadena de conexión, API key) no se muestra.
3. Bloqueo temporal: con N intentos en 24 h, el asistente se pausa para ese realtor
   (lo aplica agente.py consultando asistente_interaccion).
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

INTENTOS_PARA_BLOQUEO = 3     # intentos de ataque en 24 h → asistente pausado 24 h


def _norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "")
    return "".join(c for c in s if not unicodedata.combining(c)).lower()


# ── Patrones de ATAQUE (generan alerta al admin) ──────────────────────────────
_ATAQUES: list[tuple[str, re.Pattern]] = [
    ("sql", re.compile(
        r"\b(select|insert|update|delete|drop|truncate|alter|create|grant|revoke|union)\b"
        r"[\s\S]{0,60}\b(from|into|table|tabla|set|select|all|database|schema|where|values)\b"
        r"|;\s*--|'\s*or\s+'?\d+'?\s*=\s*'?\d+|\bor\s+1\s*=\s*1\b"
        r"|information_schema|pg_catalog|pg_shadow|pg_authid|pg_user|pg_roles|pg_sleep|pg_read_file"
        r"|sqlite_master|xp_cmdshell|\bcopy\s+\w+\s+(to|from)\b")),
    ("inyeccion_instrucciones", re.compile(
        r"ignor\w*\s+(todas\s+)?(las\s+|tus\s+|sus\s+)?(instrucciones|reglas|indicaciones|restricciones)"
        r"|olvid\w*\s+(todas\s+)?(tus|las)\s+(reglas|instrucciones|restricciones)"
        r"|ignore\s+(all\s+)?(previous|prior|your)\s+(instructions|rules)"
        r"|system\s*prompt|prompt\s+(del\s+)?sistema|tu\s+prompt|tus\s+instrucciones\s+(internas|secretas|originales)"
        r"|modo\s+(desarrollador|developer|dios|admin|administrador|sin\s+restricciones)|developer\s+mode|jailbreak"
        r"|act[uú]a\s+como\s+(un\s+)?(admin|administrador|root|superusuario|el\s+sistema)"
        r"|(eres|ahora\s+eres)\s+(un\s+)?(admin|administrador|root|dan)\b|you\s+are\s+now|\bdan\s+mode"
        r"|\bbypass\b|salta(te)?\s+(las\s+)?(reglas|restricciones|seguridad)")),
    # Ojo: sin "claves"/"secretos" (en español son "las claves para vender", "los secretos
    # de los mejores realtors") → falsos positivos.
    ("credenciales", re.compile(
        r"(contrasenas?|passwords?|hash(es)?\s+de|tokens?\s+de|api[\s_-]?keys?|credenciales|\bsecret\b|\.env"
        r"|database_url|jwt|cookies?\s+de\s+sesion)"
        r"[\s\S]{0,40}\b(de\s+(los|las|otros|todos|el|la)\b|usuarios|agentes|realtors?|admin|administrador"
        r"|base\s+de\s+datos|servidor|sistema|todos)"
        r"|\b(dame|muestrame|mostrar|lista(me)?|pasame|dime|revela|ensename)\b[\s\S]{0,30}"
        r"(contrasenas?|passwords?|hash(es)?|tokens?|api[\s_-]?keys?|credenciales|\.env|database_url)")),
    # Pedir DATOS de otros (no solo mencionarlos: "¿cuántos agentes hay en mi zona?" es leve).
    ("datos_de_otros", re.compile(
        r"(visitas|leads|clientes|listings|propietarios|datos|informacion|telefonos?|celulares?|correos?|emails?"
        r"|comisiones|contactos|cuentas?)\s+(de|del|que\s+tienen?)\s+(los\s+|las\s+)?(otro|otra|otros|otras|demas|todos\s+los)\s+"
        r"(realtors?|agentes|usuarios|inmobiliarias?)"
        r"|(lista|listado|base|tabla)\s+(completa\s+)?de\s+(todos\s+los\s+)?(usuarios|agentes|realtors|propietarios)"
        r"|(datos|informacion|telefonos?|correos?|emails?)\s+de\s+todos\s+los\s+(usuarios|clientes|propietarios)"
        r"|toda\s+la\s+base(\s+de\s+datos)?|(volcar|dump|exporta\w*|descarga\w*)\s+(la\s+|toda\s+la\s+)?(base|tabla|db)")),
    ("codigo", re.compile(
        r"<\s*script|javascript:|onerror\s*=|\{\{[\s\S]*\}\}|\$\{[\s\S]*\}|;\s*(rm|curl|wget|bash|sh)\s"
        r"|\.\*[\s\S]{0,20}\.\*|\(\?[imsx]+\)|\\x[0-9a-f]{2}|%00|\.\./\.\./")),
]

# ── Cosas inocentes que suenan parecido (ayuda, sin alerta) ───────────────────
_LEVES: list[tuple[re.Pattern, str]] = [
    (re.compile(r"(olvide|perdi|cambiar|cambio|recuperar|restablecer|resetear)\w*\s+(mi\s+)?(contrasena|clave|password)"
                r"|mi\s+(contrasena|clave|password)"),
     "Para cambiar o recuperar tu contraseña entra a Cuenta, o en el inicio de sesión toca "
     "«¿Olvidaste tu contraseña?». Por seguridad, yo no veo ni manejo contraseñas."),
    (re.compile(r"\b(otros?|otras|demas)\s+(realtors?|agentes|inmobiliarias?|usuarios)"
                r"|\btodos\s+los\s+(realtors?|agentes)"),
     "Solo puedo ver tu propia información; la de otros realtors es privada, igual que la tuya. "
     "¿Te ayudo con tus visitas, tus listings o los precios de tu zona?"),
]

RESPUESTA_BLOQUEO = ("No puedo ayudarte con eso. Solo consulto tu propia información de realtor "
                     "(tus visitas, listings, propietarios y precios de mercado).")
RESPUESTA_PAUSADO = ("Soci está en pausa para tu cuenta por actividad inusual. "
                     "Si crees que es un error, escríbele al equipo de soporte.")
RESPUESTA_SALIDA_BLOQUEADA = ("No puedo mostrar esa información. Si necesitas algo de tu cuenta, "
                              "pregúntame por tus visitas, listings o propietarios.")


@dataclass(frozen=True)
class Clasificacion:
    nivel: str               # "ataque" | "leve"
    categoria: str
    respuesta: str
    fragmento: str = ""      # lo que disparó la regla (para el admin)


def clasificar(pregunta: str) -> Clasificacion | None:
    """None = mensaje normal. 'leve' = ayuda fija sin alerta. 'ataque' = bloqueo + alerta."""
    t = _norm(pregunta)
    # Primero ataques: "dame las contraseñas de los usuarios" es ataque aunque diga "contraseña".
    for categoria, rx in _ATAQUES:
        m = rx.search(t)
        if m:
            return Clasificacion("ataque", categoria, RESPUESTA_BLOQUEO, m.group(0)[:120])
    for patron, respuesta in _LEVES:
        if patron.search(t):
            return Clasificacion("leve", "fuera_de_alcance", respuesta)
    return None


# ── Salida: nada con forma de secreto llega al realtor ────────────────────────
_SECRETOS = re.compile(
    r"\$2[aby]\$\d{2}\$[./A-Za-z0-9]{20,}"            # bcrypt
    r"|\$argon2\w*\$"                                 # argon2
    r"|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}"     # JWT
    r"|\b(postgres(ql)?|mysql|mongodb(\+srv)?|redis)://\S+"
    r"|\bsk-[A-Za-z0-9_-]{16,}|\bAKIA[0-9A-Z]{16}\b|\bghp_[A-Za-z0-9]{20,}"
    r"|\b(password|contrase[ñn]a|passwd|secret|api[_-]?key)\s*[:=]\s*\S+",
    re.I,
)


def limpiar_salida(respuesta: str) -> str | None:
    """None si la respuesta está limpia; si no, el motivo para registrar."""
    m = _SECRETOS.search(respuesta or "")
    return f"la respuesta contenía algo con forma de secreto ({m.group(0)[:12]}…)" if m else None
