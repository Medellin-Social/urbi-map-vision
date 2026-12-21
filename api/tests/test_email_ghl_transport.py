"""Correo transaccional por GHL (EMAIL_TRANSPORT=ghl)."""
import asyncio

import pytest

import api.utils.email as email_mod
import api.utils.gmail_api as gmail_api
from api.utils import ghl_client


class _Resp:
    content = b"{}"

    def __init__(self, data):
        self._data = data

    def json(self):
        return self._data


@pytest.fixture
def ghl(monkeypatch):
    calls = []

    async def fake_request(method, path, **kw):
        calls.append((method, path, kw.get("json"), kw.get("retry", True)))
        if path == "/contacts/upsert":
            return _Resp({"contact": {"id": "c1"}})
        return _Resp({"messageId": "m1"})

    monkeypatch.setattr(ghl_client, "_GHL_PRIVATE_TOKEN", "tok")
    monkeypatch.setattr(ghl_client, "_GHL_LOCATION_ID", "loc1")
    monkeypatch.setattr(ghl_client, "_request", fake_request)
    monkeypatch.setattr(gmail_api, "is_configured", lambda: False)
    return calls


def _smtp_spy(monkeypatch):
    sent = []
    monkeypatch.setattr(email_mod, "_send_sync", lambda to, subject, html: sent.append(to))
    return sent


def test_ghl_transport_manda_por_conversations(monkeypatch, ghl):
    monkeypatch.setenv("EMAIL_TRANSPORT", "ghl")
    monkeypatch.setenv("GHL_EMAIL_FROM", "Medellín Social <hola@medellinsocial.com>")
    smtp = _smtp_spy(monkeypatch)
    asyncio.run(email_mod.send_email("ana@x.co", "Tu\nenlace", "<p>hola</p>"))
    assert ghl[0][:3] == ("POST", "/contacts/upsert", {"locationId": "loc1", "email": "ana@x.co"})
    method, path, body, _ = ghl[1]
    assert (method, path) == ("POST", "/conversations/messages")
    assert ghl[1][3] is False  # el POST del mensaje no se reintenta
    assert body == {"type": "Email", "contactId": "c1", "emailTo": "ana@x.co", "subject": "Tu enlace",
                    "html": "<p>hola</p>", "emailFrom": "Medellín Social <hola@medellinsocial.com>"}
    assert smtp == []


def test_sin_opt_in_no_usa_ghl(monkeypatch, ghl):
    monkeypatch.delenv("EMAIL_TRANSPORT", raising=False)
    smtp = _smtp_spy(monkeypatch)
    asyncio.run(email_mod.send_email("ana@x.co", "s", "<p>h</p>"))
    assert ghl == [] and smtp == ["ana@x.co"]


def test_opt_in_sin_token_no_usa_ghl(monkeypatch, ghl):
    monkeypatch.setenv("EMAIL_TRANSPORT", "ghl")
    monkeypatch.setattr(ghl_client, "_GHL_PRIVATE_TOKEN", None)
    smtp = _smtp_spy(monkeypatch)
    asyncio.run(email_mod.send_email("ana@x.co", "s", "<p>h</p>"))
    assert ghl == [] and smtp == ["ana@x.co"]


def test_ghl_falla_cae_a_smtp(monkeypatch, ghl):
    monkeypatch.setenv("EMAIL_TRANSPORT", "ghl")
    monkeypatch.setattr(email_mod, "_SMTP_USER", "u@x.co")
    monkeypatch.setattr(email_mod, "_SMTP_PASS", "p")

    async def boom(method, path, **kw):
        raise RuntimeError("DND")

    monkeypatch.setattr(ghl_client, "_request", boom)
    smtp = _smtp_spy(monkeypatch)
    asyncio.run(email_mod.send_email("ana@x.co", "s", "<p>h</p>"))
    assert smtp == ["ana@x.co"]


def test_conversations_messages_en_allowlist():
    assert "/conversations/messages".startswith(ghl_client._ALLOWED_PATH_PREFIXES)


def test_ghl_falla_sin_plan_b_levanta_y_no_imprime_link(monkeypatch, ghl, capsys):
    """Sin Gmail ni SMTP, un fallo de GHL no se da por enviado ni deja el link en logs."""
    monkeypatch.setenv("EMAIL_TRANSPORT", "ghl")
    monkeypatch.setattr(email_mod, "_SMTP_USER", "")
    monkeypatch.setattr(email_mod, "_SMTP_PASS", "")

    async def boom(method, path, **kw):
        raise RuntimeError("DND")

    monkeypatch.setattr(ghl_client, "_request", boom)
    with pytest.raises(RuntimeError):
        asyncio.run(email_mod.send_email("ana@x.co", "s", '<a href="https://x.co/magic?t=SECRET">x</a>'))
    assert "SECRET" not in capsys.readouterr().out


def test_respuesta_sin_id_de_mensaje_es_fallo(monkeypatch, ghl):
    async def sin_id(method, path, **kw):
        return _Resp({"contact": {"id": "c1"}} if path == "/contacts/upsert" else {})

    monkeypatch.setattr(ghl_client, "_request", sin_id)
    with pytest.raises(RuntimeError):
        asyncio.run(ghl_client.send_email("ana@x.co", "s", "<p>h</p>"))
