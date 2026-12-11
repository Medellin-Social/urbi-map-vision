"""Decisión de Israel (2026-12-10): el directorio público de agentes SÍ muestra email y teléfono."""
from api.routers.listings import AgenteDirectorio, _agente_directorio


def test_directorio_expone_email_y_telefono():
    r = {"id": "a1", "slug": None, "nombre": "Ana", "foto_url": None, "telefono": "300",
         "email": "ana@ejemplo.co", "zonas": [], "agencia_nombre": None, "agencia_verificada": False,
         "rating_promedio": None, "n_resenas": 0, "tipos": [], "preferente_json": None}
    out = _agente_directorio(r)
    assert "email" in AgenteDirectorio.model_fields
    assert out.email == "ana@ejemplo.co" and out.telefono == "300"
