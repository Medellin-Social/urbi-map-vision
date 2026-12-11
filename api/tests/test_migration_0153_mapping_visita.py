"""0153: ghl_object_mapping.object_type admite 'visita' (push_visita_to_ghl guarda ahí el id de la cita)."""
import importlib.util
import pathlib
import sys
import types

PATH = pathlib.Path(__file__).resolve().parents[2] / "alembic/versions/0162_ghl_mapping_visita.py"


def _sql(fn):
    out = []
    fake = types.ModuleType("alembic")
    fake.op = types.SimpleNamespace(execute=out.append)
    saved = sys.modules.get("alembic")
    sys.modules["alembic"] = fake
    try:
        spec = importlib.util.spec_from_file_location("m0153", PATH)
        m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(m)
        getattr(m, fn)()
    finally:
        if saved is not None:
            sys.modules["alembic"] = saved
        else:
            del sys.modules["alembic"]
    return "\n".join(out)


def test_upgrade_allows_visita_and_keeps_previous_types():
    sql = _sql("upgrade")
    for t in ("listing", "tienda", "evento", "deal", "agent", "owner", "agency", "visita"):
        assert f"'{t}'" in sql


def test_downgrade_removes_visita_rows_before_restoring_constraint():
    sql = _sql("downgrade")
    assert sql.index("DELETE FROM public.ghl_object_mapping") < sql.index("ADD CONSTRAINT")
    assert "'visita'" not in sql.split("ADD CONSTRAINT")[1]
