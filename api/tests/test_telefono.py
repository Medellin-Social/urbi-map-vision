import pytest

from api.utils.telefono import telefono_valido, whatsapp_valido


@pytest.mark.parametrize("v", ["3105550000", "310 555 0000", "+57 310 555 0000", "0057 3105550000", "604 555 0000",
                               "+1 305 555 0100", "13055550100", "01 8000 123456", "00441234567890123", "(+57) 310 555 0000", "(604) 555 0000"])
def test_completo(v):
    assert telefono_valido(v) == v


@pytest.mark.parametrize("v", ["+57 310555", "44412345", "4441234", "abc", "123", "+12", "1234567890", "<b>3105550000", "abc3105550000"])
def test_incompleto(v):
    with pytest.raises(ValueError):
        telefono_valido(v)


def test_vacio():
    assert telefono_valido("") is None and telefono_valido(None) is None


def test_linea_gratuita_no_es_whatsapp():
    assert whatsapp_valido("3105550000") == "3105550000"
    with pytest.raises(ValueError):
        whatsapp_valido("01 8000 123456")
