"""El directorio público de agentes no expone el email (solo teléfono)."""
from api.routers.listings import AgenteDirectorio, _agente_directorio


def test_directorio_no_expone_email():
    r = {"id": "a1", "slug": None, "nombre": "Ana", "foto_url": None, "telefono": "300",
         "email": "ana@secreto.co", "zonas": [], "agencia_nombre": None, "agencia_verificada": False,
         "rating_promedio": None, "n_resenas": 0, "tipos": [], "preferente_json": None}
    out = _agente_directorio(r)
    assert "email" not in AgenteDirectorio.model_fields
    assert "ana@secreto.co" not in out.model_dump_json()
    assert out.telefono == "300"
