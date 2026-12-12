"""Documentos que el realtor pide para verificar un inmueble — CONTENIDO DE PRODUCTO.

Antes el checklist eran las respuestas del cuestionario (estado civil, "propiedad
horizontal"…) y era igual para venta y arriendo. Ahora son DOCUMENTOS reales y
dependen de la operación y de lo que declaró el propietario.

⚠️ Sujeto a validación de un ABOGADO, igual que intake_cuestionario.py.
⚠️ La migración 0167 replica estas reglas en SQL para el backfill: si cambian las
   reglas, los inmuebles nuevos toman las nuevas; los viejos no se recalculan solos.

Cada documento:
- clave        id estable (due_diligence_item.clave)
- texto        lo que ve el realtor
- ayuda        qué revisar en el documento, en lenguaje llano
- obligatorio  cuenta para el sello «Verificada»; los opcionales no lo bloquean
- declarado    lo que dijo el propietario sobre ese punto (para contrastar)
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional

DOCUMENTOS: Dict[str, Dict[str, str]] = {
    "certificado_tradicion": {
        "texto": "Certificado de tradición y libertad",
        "ayuda": "De menos de 30 días. Confirma quién es el dueño y si hay hipoteca o embargos.",
    },
    "cedula_propietario": {
        "texto": "Cédula del propietario",
        "ayuda": "Que el nombre coincida con el dueño que aparece en el certificado.",
    },
    "paz_salvo_predial": {
        "texto": "Paz y salvo del predial",
        "ayuda": "El impuesto predial al día. La deuda pasa al comprador.",
    },
    "paz_salvo_administracion": {
        "texto": "Paz y salvo de administración",
        "ayuda": "Lo da la administración del edificio o conjunto.",
    },
    "recibos_servicios": {
        "texto": "Recibos de servicios al día",
        "ayuda": "Último recibo de agua, luz y gas pagado.",
    },
    "camara_comercio": {
        "texto": "Certificado de cámara de comercio",
        "ayuda": "Si el dueño es una empresa: quién la representa y puede firmar.",
    },
    "poder_autorizacion": {
        "texto": "Poder o autorización",
        "ayuda": "Solo si firma alguien distinto al dueño.",
    },
}


def _admin(d: Dict[str, Any]) -> Optional[bool]:
    """Paz y salvo de administración: obligatorio si es PH, opcional si no se sabe
    (arriendo no pregunta PH), no aplica si dijo que no es PH. None = no aplica."""
    ph = d.get("en_propiedad_horizontal")
    if ph is False:
        return None
    return ph is True


def documentos_para(operacion: str, declaraciones: Dict[str, Any] | None) -> List[Dict[str, Any]]:
    """Puro: la lista ordenada de documentos para esta operación y estas declaraciones."""
    d = declaraciones or {}
    certificado = {k: d[k] for k in ("tiene_escritura", "tiene_hipoteca") if d.get(k) is not None} or None
    empresa = d.get("es_persona_juridica") is True
    admin = _admin(d)

    # (clave, obligatorio, declarado)
    if operacion == "arriendo":
        filas = [
            ("certificado_tradicion", True, certificado),
            ("cedula_propietario", True, None),
            ("recibos_servicios", True, d.get("servicios_al_dia")),
            ("paz_salvo_administracion", admin, d.get("al_dia_administracion")),
            ("camara_comercio", True if empresa else None, True if empresa else None),
            ("poder_autorizacion", False, None),
        ]
    else:  # venta (y cualquier operación desconocida: el set más completo)
        filas = [
            ("certificado_tradicion", True, certificado),
            ("cedula_propietario", True, None),
            ("paz_salvo_predial", True, d.get("al_dia_predial")),
            ("paz_salvo_administracion", admin, d.get("al_dia_administracion")),
            ("camara_comercio", True if empresa else None, True if empresa else None),
            ("recibos_servicios", False, d.get("servicios_al_dia")),
        ]
    return [
        {"clave": clave, "obligatorio": oblig, "declarado": decl, "orden": i,
         **DOCUMENTOS[clave]}
        for i, (clave, oblig, decl) in enumerate(f for f in filas if f[1] is not None)
    ]
