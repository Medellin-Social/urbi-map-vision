"""refresh_listings_cache: el rebuild pesado se salta si las fuentes no cambiaron."""
from api import cache


class _Conn:
    def __init__(self, comentarios):
        self.comentarios = comentarios

    async def fetch(self, sql, names):
        return [{"name": n, "c": self.comentarios.get(n)} for n in names]


def _marca(h, ts):
    return f"{cache._MARCA} huella={h} ts={int(ts)}"


def test_parse_marca():
    assert cache._parse_marca(_marca("abc", 100)) == ("abc", 100.0)
    assert cache._parse_marca(None) is None
    assert cache._parse_marca("comentario de dbt") is None
    assert cache._parse_marca(f"{cache._MARCA} huella=abc") is None  # sin ts


async def test_al_dia_si_las_tres_tablas_tienen_la_huella():
    todas = {t: _marca("h1", 1000) for t in cache._REFRESH_TARGETS}
    assert await cache._rebuild_al_dia(_Conn(todas), "h1", 1000 + 60)


async def test_rebuild_si_cambia_la_huella():
    todas = {t: _marca("h1", 1000) for t in cache._REFRESH_TARGETS}
    assert not await cache._rebuild_al_dia(_Conn(todas), "h2", 1000 + 60)


async def test_rebuild_si_una_tabla_perdio_la_marca():
    # dbt/migración recreó la tabla → sin COMMENT → hay que reconstruir.
    todas = {t: _marca("h1", 1000) for t in cache._REFRESH_TARGETS}
    todas[cache._REFRESH_TARGETS[-1]] = None
    assert not await cache._rebuild_al_dia(_Conn(todas), "h1", 1000 + 60)


async def test_rebuild_forzado_si_la_marca_es_vieja():
    todas = {t: _marca("h1", 1000) for t in cache._REFRESH_TARGETS}
    assert not await cache._rebuild_al_dia(_Conn(todas), "h1", 1000 + cache._REBUILD_MAX_AGE + 1)
