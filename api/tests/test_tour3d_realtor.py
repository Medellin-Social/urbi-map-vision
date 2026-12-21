"""Vista 3D: lo que guarda el realtor (foto por espacio) y la validación del cuerpo."""
import pytest
from pydantic import ValidationError

from api.routers.realtor import Tour3DIn, mezclar_tour3d


def test_espacio_nuevo_queda_pendiente():
    assert mezclar_tour3d(None, {"sala": "https://cdn/a.jpg"}) == {"rooms": {"sala": {"foto": "https://cdn/a.jpg", "estado": "pendiente"}}}


def test_misma_foto_conserva_el_video_y_foto_nueva_lo_reinicia():
    antes = {"rooms": {
        "sala": {"foto": "https://cdn/a.jpg", "video": "https://cdn/a.mp4", "poster": "https://cdn/a.jpg", "estado": "listo"},
        "cocina": {"foto": "https://cdn/b.jpg", "video": "https://cdn/b.mp4", "estado": "listo"},
        "balcon": {"foto": "https://cdn/c.jpg", "video": "https://cdn/c.mp4", "estado": "listo"},
    }}
    out = mezclar_tour3d(antes, {"sala": "https://cdn/a.jpg", "cocina": "https://cdn/NUEVA.jpg"})
    assert out["rooms"]["sala"] == antes["rooms"]["sala"]
    assert out["rooms"]["cocina"] == {"foto": "https://cdn/NUEVA.jpg", "estado": "pendiente"}
    assert "balcon" not in out["rooms"]            # ya no viene → se quita


def test_tolera_basura_guardada():
    assert mezclar_tour3d({"rooms": "x"}, {}) == {"rooms": {}}
    assert mezclar_tour3d("x", {"a": "https://cdn/a.jpg"})["rooms"]["a"]["estado"] == "pendiente"


def test_cuerpo_rechaza_claves_raras_y_exceso():
    with pytest.raises(ValidationError):
        Tour3DIn(rooms={"sala'; DROP": "https://cdn/a.jpg"})
    with pytest.raises(ValidationError):
        Tour3DIn(rooms={f"e{i}": "https://cdn/a.jpg" for i in range(65)})   # el tope real (16) se aplica al guardar
    assert Tour3DIn(rooms={"alcoba-2": "https://cdn/a.jpg"}).rooms


def test_misma_foto_conserva_un_clip_en_curso_y_reintenta_uno_fallido():
    antes = {"rooms": {"sala": {"foto": "https://cdn/a.jpg", "estado": "generando", "desde": 100},
                       "cocina": {"foto": "https://cdn/b.jpg", "estado": "error"}}}
    out = mezclar_tour3d(antes, {"sala": "https://cdn/a.jpg", "cocina": "https://cdn/b.jpg"})
    assert out["rooms"]["sala"] == antes["rooms"]["sala"]          # no se pisa lo que el generador está haciendo
    assert out["rooms"]["cocina"] == {"foto": "https://cdn/b.jpg", "estado": "pendiente"}
