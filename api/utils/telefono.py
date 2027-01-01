"""Validación de teléfonos que terminan en un botón público de llamar o de WhatsApp."""
from __future__ import annotations

import re
from typing import Optional


def _completo(v: str) -> bool:
    """Misma regla que conIndicativo() en src/lib/whatsapp.ts, más las líneas 01 8000."""
    d = re.sub(r"[^0-9]", "", v)
    if v.startswith("00"):
        d = d[2:]
    elif not v.startswith("+"):
        if re.fullmatch(r"018000[0-9]{5,7}", d):
            return True
        if len(d) < 11:
            return bool(re.fullmatch(r"[36][0-9]{9}", d))
    if d.startswith("57"):
        return bool(re.fullmatch(r"57[36][0-9]{9}", d))
    return bool(re.fullmatch(r"[1-9][0-9]{7,14}", d))


def telefono_valido(v: Optional[str]) -> Optional[str]:
    """Vacío → None. Colombiano de 10 dígitos o con indicativo (+57…, +1…): si no, ValueError.

    Un número incompleto guardado aquí es un botón que no llama a nadie."""
    v = re.sub(r"\s", " ", v or "").strip()
    if not v:
        return None
    limpio = re.sub(r"[()]", "", v).strip()
    if not (len(v) <= 30 and re.fullmatch(r"[+]?[0-9 .-]{7,30}", limpio) and _completo(limpio)):
        raise ValueError("escribe el teléfono completo: 10 dígitos, o con indicativo si es de otro país (+1…)")
    return v


def whatsapp_valido(v: Optional[str]) -> Optional[str]:
    """Igual que telefono_valido, pero sin líneas 01 8000: no tienen WhatsApp."""
    v = telefono_valido(v)
    if v and re.sub(r"[^0-9]", "", v).startswith("018000"):
        raise ValueError("las líneas 01 8000 no tienen WhatsApp: escríbela en el campo de teléfono")
    return v
