"""pago_ref 'null' (workflow GHL sin orden, p.ej. Test workflow) no debe contar como pago real."""
import pytest
from api.routers.ghl_webhook import _pago_ref_invalido


@pytest.mark.parametrize("v", ["", "  ", "simulado", "null", "NULL", "None", "undefined", "{{order.id}}", None])
def test_invalidos(v):
    assert _pago_ref_invalido(v)


@pytest.mark.parametrize("v", ["ZZ-TEST-SLOT-001", "65f1c2a9b3", "pi_3Abc"])
def test_validos(v):
    assert not _pago_ref_invalido(v)
