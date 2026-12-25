"""Saca el GOOGLE_REFRESH_TOKEN para que la API mande correos por Gmail (se hace UNA vez).

Correr en TU computador, no en Railway. Antes, en Google Cloud Console (mismo proyecto y mismo
cliente OAuth «Aplicación web» del botón «Continuar con Google»):
  1. APIs y servicios → Biblioteca → activar «Gmail API».
  2. Credenciales → ese cliente OAuth → «URI de redireccionamiento autorizados» → agregar
     exactamente  http://localhost:8765/
  3. Pantalla de consentimiento → estado «En producción» (en «Prueba» el token vence a los 7 días).

Luego, en PowerShell (las credenciales viven solo en esa ventana; no se guardan en ningún archivo):
    $env:GOOGLE_CLIENT_ID = "<id del cliente OAuth>"
    $env:GOOGLE_CLIENT_SECRET = "<secreto del cliente OAuth>"
    python scripts/gmail_refresh_token.py --login-hint tu_correo_remitente@gmail.com --railway-env production

Se abre el navegador: entra con la cuenta que enviará los correos y acepta «Enviar correo en tu
nombre». Con --railway-env el script escribe GMAIL_SENDER, GOOGLE_REFRESH_TOKEN y GOOGLE_CLIENT_SECRET
directo en Social-api de Railway (con la CLI `railway`, ya iniciada sesión) y hace UN solo redeploy; no
imprime el token. Sin esa opción, imprime los valores para pegarlos tú a mano en Railway.
Nunca pegues esos valores en un archivo del repo.
"""
from __future__ import annotations

import argparse
import html
import os
import secrets
import sys
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlencode, urlparse

import httpx

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
# Solo `gmail.send` (permiso mínimo: enviar, no leer) + `openid email` para saber qué cuenta autorizó.
# No pedir gmail.readonly: es un permiso «restringido» que obliga a una revisión de seguridad de Google.
SCOPE = "openid email https://www.googleapis.com/auth/gmail.send"
PORT = 8765
REDIRECT_URI = f"http://localhost:{PORT}/"


def build_auth_url(client_id: str, state: str, login_hint: str | None = None) -> str:
    """URL de consentimiento. `access_type=offline` + `prompt=consent` fuerzan que Google entregue un
    refresh_token aunque esta cuenta ya haya autorizado la app antes."""
    params = {
        "client_id": client_id,
        "redirect_uri": REDIRECT_URI,
        "response_type": "code",
        "scope": SCOPE,
        "access_type": "offline",
        "prompt": "consent",
        "state": state,
    }
    if login_hint:
        params["login_hint"] = login_hint
    return f"{AUTH_URL}?{urlencode(params)}"


def poner_en_railway(ambiente: str, servicio: str, valores: dict[str, str]) -> None:
    """Escribe las variables en Railway con la CLI. El valor viaja por stdin (no queda en la línea de
    comandos ni en el historial) y solo el ÚLTIMO set dispara redeploy: las demás van con --skip-deploys."""
    import shutil
    import subprocess

    railway = shutil.which("railway")
    if not railway:
        sys.exit("No encuentro la CLI `railway` en esta ventana. Instálala/inicia sesión o pega los valores a mano.")
    items = list(valores.items())
    for i, (nombre, valor) in enumerate(items):
        cmd = [railway, "variable", "set", nombre, "--stdin", "--service", servicio, "--environment", ambiente]
        if i < len(items) - 1:
            cmd.append("--skip-deploys")
        r = subprocess.run(cmd, input=valor, text=True, capture_output=True)
        if r.returncode != 0:
            sys.exit(f"Railway rechazó {nombre}: {r.stderr.strip()[:300]}")
        print(f"  ✓ {nombre} guardada en {servicio} / {ambiente}")


def correo_del_id_token(id_token: str) -> str:
    """Correo de la cuenta que autorizó, leído del id_token que Google devuelve en el intercambio
    (llega por HTTPS directo desde Google; no se usa para autenticar a nadie, solo para mostrarlo)."""
    import base64
    import json
    try:
        payload = id_token.split(".")[1]
        payload += "=" * (-len(payload) % 4)
        return json.loads(base64.urlsafe_b64decode(payload)).get("email") or "<no se pudo leer>"
    except (IndexError, ValueError):
        return "<no se pudo leer>"


def _esperar_codigo(state: str, timeout: int = 300) -> str:
    """Levanta un servidor local de un solo uso y devuelve el `code` que Google le manda al navegador."""
    resultado: dict[str, str] = {}

    class _Handler(BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            q = parse_qs(urlparse(self.path).query)
            if "code" not in q and "error" not in q:
                self.send_response(404)
                self.end_headers()
                return
            if q.get("state", [""])[0] != state:
                resultado["error"] = "state distinto: se descarta la respuesta"
            elif "error" in q:
                resultado["error"] = q["error"][0]
            else:
                resultado["code"] = q["code"][0]
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            msg = resultado.get("error")
            cuerpo = ("Algo falló: " + html.escape(msg)) if msg else "Listo. Ya puedes cerrar esta pestaña y volver a la terminal."
            self.wfile.write(f"<html><body style='font-family:sans-serif;padding:40px'>{cuerpo}</body></html>".encode())

        def log_message(self, *a):  # silencio: la URL trae el code
            pass

    srv = HTTPServer(("127.0.0.1", PORT), _Handler)
    srv.timeout = 1
    fin = threading.Event()

    def _loop():
        waited = 0
        while not resultado and waited < timeout:
            srv.handle_request()
            waited += 1
        fin.set()

    threading.Thread(target=_loop, daemon=True).start()
    fin.wait(timeout + 5)
    srv.server_close()
    if "code" not in resultado:
        raise SystemExit(f"No llegó el código de Google ({resultado.get('error', 'tiempo agotado')}).")
    return resultado["code"]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--login-hint", help="correo de la cuenta que enviará los correos (opcional)")
    ap.add_argument("--railway-env", help="ambiente de Railway donde guardar las 3 variables (p. ej. production)")
    ap.add_argument("--railway-service", default="Social-api", help="servicio de Railway (por defecto Social-api)")
    args = ap.parse_args()

    client_id = os.environ.get("GOOGLE_CLIENT_ID", "").strip()
    client_secret = os.environ.get("GOOGLE_CLIENT_SECRET", "").strip()
    if not client_id or not client_secret:
        sys.exit("Faltan GOOGLE_CLIENT_ID y/o GOOGLE_CLIENT_SECRET en esta ventana (ver instrucciones arriba).")

    state = secrets.token_urlsafe(16)
    url = build_auth_url(client_id, state, args.login_hint)
    print("Abriendo el navegador para que autorices el envío de correos…")
    print("Si no se abre, copia esta dirección en el navegador:\n" + url + "\n")
    webbrowser.open(url)
    code = _esperar_codigo(state)

    r = httpx.post(TOKEN_URL, timeout=20, data={
        "code": code, "client_id": client_id, "client_secret": client_secret,
        "redirect_uri": REDIRECT_URI, "grant_type": "authorization_code",
    })
    if r.status_code != 200:
        sys.exit(f"Google rechazó el intercambio ({r.status_code}): {r.json().get('error_description', r.text[:200])}")
    tok = r.json()
    refresh = tok.get("refresh_token")
    if not refresh:
        sys.exit("Google no entregó refresh_token. Quita el acceso de la app en https://myaccount.google.com/permissions y repite.")

    remitente = correo_del_id_token(tok.get("id_token", ""))

    if args.railway_env:
        if "@" not in remitente:
            sys.exit("No pude leer el correo que autorizó; no escribo nada en Railway. Repite el proceso.")
        print(f"\nGuardando en Railway ({args.railway_service} / {args.railway_env})…")
        poner_en_railway(args.railway_env, args.railway_service, {
            "GMAIL_SENDER": remitente,
            "GOOGLE_REFRESH_TOKEN": refresh,
            "GOOGLE_CLIENT_SECRET": client_secret,   # último: dispara el único redeploy
        })
        print(f"\nListo: los correos saldrán desde {remitente} cuando termine el redeploy.")
        return

    print("\n" + "=" * 70)
    print("Variables para Social-api en Railway (producción y, si quieres, DEV):")
    print(f"  GMAIL_SENDER         = {remitente}")
    print(f"  GOOGLE_REFRESH_TOKEN = {refresh}")
    print("  GOOGLE_CLIENT_SECRET = (el mismo secreto que acabas de usar)")
    print("=" * 70)
    print("Este token da permiso de enviar correo desde esa cuenta: trátalo como una contraseña.")


if __name__ == "__main__":
    main()
