import json
"""scripts/tour3d_videos.py: qué espacios entran a la cola de clips."""
import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location("tour3d_videos", Path(__file__).resolve().parents[2] / "scripts" / "tour3d_videos.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


def test_solo_entran_fotos_https_sin_video_ni_error():
    t = {"rooms": {
        "sala": {"foto": "https://cdn/a.jpg", "estado": "pendiente"},
        "cocina": {"foto": "https://cdn/b.jpg", "video": "https://cdn/b.mp4", "estado": "listo"},
        "bano": {"foto": "https://cdn/c.jpg", "estado": "error"},
        "patio": {"foto": "http://inseguro/d.jpg"},
        "rara": "x",
    }}
    assert mod.pendientes(t) == [("sala", "https://cdn/a.jpg")]
    assert mod.pendientes({}) == [] and mod.pendientes(None) == []


def test_un_clip_en_curso_no_se_repite_salvo_que_este_caido():
    t = {"rooms": {"a": {"foto": "https://cdn/a.jpg", "estado": "generando", "desde": 1000},
                   "b": {"foto": "https://cdn/b.jpg", "estado": "generando", "desde": 1000 - mod.RECLAMO_VENCE_S - 1}}}
    assert mod.pendientes(t, ahora=1000 + 60) == [("b", "https://cdn/b.jpg")]


def test_la_reserva_vuelve_a_exigir_vista_asignada_y_foto_del_aviso():
    sql = " ".join(mod.RECLAMAR_SQL.split())
    for trozo in ("FROM listing_tour3d t3", "t3.agency_id = l.agency_id AND t3.activa", "FROM listing_media m",
                  "s.zona_nivel = 'comuna'", "->>'video' IS NULL", "RETURNING 1"):
        assert trozo in sql
    assert "t3.agency_id = l.agency_id AND t3.activa" in " ".join(mod.PENDIENTES_SQL.split())
    assert "t3.clips < $2" in mod.PENDIENTES_SQL          # una vista en su tope no ocupa la cola


def test_cada_clip_cuenta_contra_el_tope_de_su_vista_y_solo_escribe_quien_reservo():
    assert "clips < $2" in mod.CONTAR_SQL and "AND activa" in mod.CONTAR_SQL
    assert "->>'ficha' = $4" in mod.TERMINAR_SQL and "'ficha', $6::text" in mod.RECLAMAR_SQL
    assert mod.TIMEOUT_S < mod.RECLAMO_VENCE_S          # una corrida viva nunca sobrevive a su reserva


class _Conn:
    """reservar(): bloquea, reserva y cuenta en UNA transacción; si algo no aplica, no queda nada."""
    PLAN = {"mostrar_plano": True, "plano_confirmado": True,
            "floorplan": {"v": 2, "W": 5, "H": 5, "levels": [{"n": "P1", "rooms": [{"t": "social", "n": "Sala", "x": 0, "y": 0, "w": 5, "h": 5}]}]}}

    def __init__(self, reserva=1, cuenta=1, plan=None):
        self.reserva, self.cuenta, self.log, self.rolled = reserva, cuenta, [], False
        self.plan = self.PLAN if plan is None else plan

    def transaction(self):
        conn = self

        class Tx:
            async def __aenter__(self):
                return self

            async def __aexit__(self, et, e, tb):
                conn.rolled = et is not None
                return False
        return Tx()

    async def execute(self, sql, *a):
        self.log.append("lock" if "FOR UPDATE" in sql else "otro")

    async def fetchval(self, sql, *a):
        if "FOR UPDATE" in sql:                 # bloquea el aviso y trae su plano de una vez
            self.log.append("lock")
            return json.dumps(self.plan)
        self.log.append("reserva" if sql is mod.RECLAMAR_SQL else "cuenta")
        return self.reserva if sql is mod.RECLAMAR_SQL else self.cuenta


def test_reservar_bloquea_primero_y_deshace_si_no_aplica():
    import asyncio
    c = _Conn()
    ficha = asyncio.run(mod.reservar(c, "L", "sala", "https://cdn/a.jpg"))
    assert ficha and c.log == ["lock", "reserva", "cuenta"] and not c.rolled
    c = _Conn(reserva=None)
    assert asyncio.run(mod.reservar(c, "L", "sala", "https://cdn/a.jpg")) is None and c.log == ["lock", "reserva"] and c.rolled
    c = _Conn(cuenta=None)                      # tope de clips de la vista: la reserva se deshace
    assert asyncio.run(mod.reservar(c, "L", "sala", "https://cdn/a.jpg")) is None and c.rolled
    # con el aviso bloqueado: plano oculto, o un espacio que ya no está → ni reserva ni cobra
    c = _Conn(plan={**_Conn.PLAN, "mostrar_plano": False})
    assert asyncio.run(mod.reservar(c, "L", "sala", "https://cdn/a.jpg")) is None and c.log == ["lock"]
    c = _Conn()
    assert asyncio.run(mod.reservar(c, "L", "cuarto-borrado", "https://cdn/a.jpg")) is None and c.log == ["lock"]


def test_upload_clip_mp4_rechaza_lo_que_no_es_mp4_y_no_finge_sin_bucket(monkeypatch):
    import asyncio
    import pytest
    from api.utils import storage

    with pytest.raises(ValueError):
        asyncio.run(storage.upload_clip_mp4(b"<html>no soy un video</html>"))
    mp4 = b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 64
    monkeypatch.setattr(storage, "_BUCKET", "")
    with pytest.raises(RuntimeError):          # sin bucket el clip pagado se perdería
        asyncio.run(storage.upload_clip_mp4(mp4))
    subidos = []
    monkeypatch.setattr(storage, "_BUCKET", "b")
    monkeypatch.setattr(storage, "_upload_sync", lambda b, key, ct: subidos.append((key, ct)) or f"https://cdn/{key}")
    url = asyncio.run(storage.upload_clip_mp4(mp4))
    assert url.endswith(".mp4") and "/tour3d/" in url and subidos[0][1] == "video/mp4"
