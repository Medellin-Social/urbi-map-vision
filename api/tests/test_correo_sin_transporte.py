"""Correo sin transporte configurado: en producción no sale NI deja links en el log; en DEV sí hay stub.
También cubre el script que saca el refresh token de Gmail."""
import base64
import importlib.util
import json
import logging
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import api.utils.email as email_mod

HTML = '<a href="https://medellinsocial.com/reset-password?token=SECRETO123">Restablecer</a>'


def _sin_transporte(monkeypatch, ambiente):
    monkeypatch.setattr(email_mod, "_SMTP_USER", "")
    monkeypatch.setattr(email_mod, "_SMTP_PASS", "")
    for k in ("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REFRESH_TOKEN", "EMAIL_TRANSPORT"):
        monkeypatch.delenv(k, raising=False)
    if ambiente is None:
        monkeypatch.delenv("RAILWAY_ENVIRONMENT_NAME", raising=False)
    else:
        monkeypatch.setenv("RAILWAY_ENVIRONMENT_NAME", ambiente)


def test_produccion_sin_transporte_no_imprime_links_y_deja_un_error(monkeypatch, capsys, caplog):
    _sin_transporte(monkeypatch, "production")
    with caplog.at_level(logging.ERROR, logger=email_mod.logger.name):
        email_mod._send_sync("ana@example.com", "Restablecer contraseña", HTML)
    salida = capsys.readouterr().out
    assert "SECRETO123" not in salida and "EMAIL STUB" not in salida
    assert any("EMAIL NO ENVIADO" in r.getMessage() for r in caplog.records)
    assert "ana@example.com" not in caplog.text          # el correo va enmascarado


def test_dev_y_local_siguen_imprimiendo_el_stub(monkeypatch, capsys):
    for ambiente in ("Medellin social DEV", None):
        _sin_transporte(monkeypatch, ambiente)
        email_mod._send_sync("ana@example.com", "Restablecer contraseña", HTML)
        assert "SECRETO123" in capsys.readouterr().out


def test_transporte_configurado(monkeypatch):
    _sin_transporte(monkeypatch, "production")
    assert email_mod.transporte_configurado() is False
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "id")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "secreto")
    assert email_mod.transporte_configurado() is False            # falta el refresh token
    monkeypatch.setenv("GOOGLE_REFRESH_TOKEN", "refresh")
    assert email_mod.transporte_configurado() is True
    _sin_transporte(monkeypatch, "production")
    monkeypatch.setattr(email_mod, "_SMTP_USER", "u@example.com")
    monkeypatch.setattr(email_mod, "_SMTP_PASS", "clave")
    assert email_mod.transporte_configurado() is True


def _script():
    ruta = Path(__file__).resolve().parents[2] / "scripts" / "gmail_refresh_token.py"
    spec = importlib.util.spec_from_file_location("gmail_refresh_token", ruta)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_script_pide_solo_enviar_y_fuerza_refresh_token():
    mod = _script()
    q = parse_qs(urlparse(mod.build_auth_url("cid", "estado1", "yo@example.com")).query)
    assert q["access_type"] == ["offline"] and q["prompt"] == ["consent"]
    assert q["redirect_uri"] == ["http://localhost:8765/"] and q["state"] == ["estado1"]
    assert q["login_hint"] == ["yo@example.com"]
    scopes = q["scope"][0].split()
    assert "https://www.googleapis.com/auth/gmail.send" in scopes
    assert not any("readonly" in s or "modify" in s or "mail.google.com" in s for s in scopes)


def test_script_guarda_en_railway_por_stdin_y_con_un_solo_redeploy(monkeypatch):
    import subprocess
    mod = _script()
    llamadas = []

    class _R:
        returncode, stderr = 0, ""

    def _run(cmd, input=None, **kw):
        llamadas.append((cmd, input))
        return _R()

    monkeypatch.setattr("shutil.which", lambda n: "railway.exe")
    monkeypatch.setattr(subprocess, "run", _run)
    mod.poner_en_railway("production", "Social-api",
                         {"GMAIL_SENDER": "a@b.c", "GOOGLE_REFRESH_TOKEN": "TOKEN-X", "GOOGLE_CLIENT_SECRET": "SECRETO-Y"})
    assert [c[0][3] for c in llamadas] == ["GMAIL_SENDER", "GOOGLE_REFRESH_TOKEN", "GOOGLE_CLIENT_SECRET"]
    assert [c[1] for c in llamadas] == ["a@b.c", "TOKEN-X", "SECRETO-Y"]            # el valor va por stdin
    assert all("--stdin" in c[0] for c in llamadas)
    assert not any("TOKEN-X" in a or "SECRETO-Y" in a for c in llamadas for a in c[0])  # nunca en argv
    assert ["--skip-deploys" in c[0] for c in llamadas] == [True, True, False]       # solo el último redespliega
    assert all(c[0][c[0].index("--environment") + 1] == "production" for c in llamadas)


def test_script_lee_el_correo_del_id_token():
    mod = _script()
    payload = base64.urlsafe_b64encode(json.dumps({"email": "envia@example.com"}).encode()).decode().rstrip("=")
    assert mod.correo_del_id_token(f"x.{payload}.y") == "envia@example.com"
    assert mod.correo_del_id_token("") == "<no se pudo leer>"
    assert mod.correo_del_id_token("basura") == "<no se pudo leer>"
