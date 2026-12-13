"""Decisión de Israel (2026-12-10): el directorio público de agentes SÍ muestra email y teléfono."""
from api.routers.listings import AgenteDirectorio, _agente_directorio


def test_directorio_expone_email_y_telefono():
    r = {"id": "a1", "slug": None, "nombre": "Ana", "foto_url": None, "telefono": "300",
         "email": "ana@ejemplo.co", "zonas": [], "agencia_nombre": None, "agencia_verificada": False,
         "rating_promedio": None, "n_resenas": 0, "tipos": [], "preferente_json": None}
    out = _agente_directorio(r)
    assert "email" in AgenteDirectorio.model_fields
    assert out.email == "ana@ejemplo.co" and out.telefono == "300"


def test_sql_del_directorio_selecciona_email():
    """El modelo exige email: si el SELECT no lo trae, /agentes y /similares dan 500 (visto en DEV 2026-12-11)."""
    import inspect
    from api.routers import listings_agentes
    src = inspect.getsource(listings_agentes)
    assert src.count("a.telefono, a.email,\n") >= 2  # directorio + similares
