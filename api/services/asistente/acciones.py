"""Ficha de acción de una visita: "¿qué hago con Camilo?", "¿qué le digo a Sara?".

La arma el CÓDIGO con los datos reales de la visita y pasos fijos según su etapa.
Un modelo pequeño daba consejos sin sentido ("llama a QA", "pregúntale a Ana Torres si
quiere comparar ofertas") o redactaba mensajes que el realtor no quiere.
"""
from __future__ import annotations

import re
import unicodedata
from datetime import datetime

from api.services.asistente.herramientas import TZ, Realtor, _hora, _visitas

_INTENCION_RE = re.compile(
    r"que (hago|le digo|le respondo|le contesto|sigue|hacer|debo hacer)|como (sigo|le respondo|le contesto|"
    r"lo manejo|la manejo|cierro|avanzo|le hago seguimiento)|siguiente paso|que paso sigue|como va|que pasa con",
)


def _norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "")
    return "".join(c for c in s if not unicodedata.combining(c)).lower()


def _dias(dt: datetime | None) -> int | None:
    return (datetime.now(TZ) - dt).days if dt else None


async def ficha(pool, r: Realtor, pregunta: str) -> tuple[str, str] | None:
    """(texto, nombre) si la pregunta es "qué hago con <cliente de una visita>", si no None."""
    q = _norm(pregunta)
    if not _INTENCION_RE.search(q):
        return None
    candidatas = []
    for v in await _visitas(pool, r):
        nombre = (v["nombre"] or "").strip()
        palabras = [w for w in _norm(nombre).split() if len(w) > 2]
        if palabras and re.search(rf"\b{re.escape(palabras[0])}\b", q):
            # Si también nombró el apellido, esa gana.
            puntaje = sum(1 for w in palabras if re.search(rf"\b{re.escape(w)}\b", q))
            candidatas.append((puntaje, v))
    if not candidatas:
        return None
    candidatas.sort(key=lambda x: (x[0], x[1]["created_at"]), reverse=True)
    v = candidatas[0][1]
    return _armar(v), v["nombre"]


def _armar(v: dict) -> str:
    n, inm = v["nombre"], v["inmueble"]
    primer = n.split()[0]
    datos = []
    if v.get("telefono"):
        datos.append(f"Teléfono: {v['telefono']}")
    for k, etiqueta in (("presupuesto", "Presupuesto"), ("credito", "Crédito"), ("plazo", "Para cuándo")):
        if v.get(k):
            datos.append(f"{etiqueta}: {v[k]}")
    if v.get("mensaje"):
        datos.append(f"Su mensaje: «{v['mensaje']}»")
    if v.get("nota_realtor"):
        datos.append(f"Tu nota: «{v['nota_realtor']}»")

    etapa, res = v["etapa"], v.get("resultado")
    if etapa == "por_confirmar":
        d = _dias(v["created_at"])
        titulo = f"**{n}** pidió visita a «{inm}»" + (f" hace {d} días" if d else " hoy") + " y no le has respondido."
        pasos = [
            f"Contacta a {primer} hoy: cada hora sin respuesta le da ventaja a otro agente.",
            "Acuerden día y hora" + (f" (pidió {_hora(v['fecha_visita'])})." if v.get("fecha_visita") else "."),
            "Antes de mostrar, confirma presupuesto, si tiene crédito aprobado o recursos propios, y para cuándo se muda.",
            "En **Bandeja y agenda** › **Visitas** › **Por confirmar**, abre la solicitud, pon la **Fecha y hora "
            "acordada** y toca **Confirmar visita**.",
        ]
    elif etapa == "agendadas":
        f = v["fecha_visita"]
        if f and f.astimezone(TZ) < datetime.now(TZ):
            titulo = f"La visita con **{n}** a «{inm}» fue el {_hora(f)} y sigue sin marcar."
            pasos = [
                "En **Bandeja y agenda** › **Visitas** › **Agendadas**, abre la visita y en **¿Cómo terminó la "
                "visita?** toca **Hará oferta**, **Interesado**, **No le interesó** o **No asistió**.",
                f"Si a {primer} le interesó, pasa a **En seguimiento**: proponle un siguiente paso concreto "
                "(segunda visita, oferta o estudio de crédito).",
            ]
        else:
            titulo = f"Tienes visita con **{n}** a «{inm}»" + (f" el {_hora(f)}." if f else ".")
            pasos = [
                f"Confírmale a {primer} el día anterior.",
                "Llega antes, con la ficha del inmueble y el precio típico del barrio.",
                "Después, en **Bandeja y agenda** › **Visitas** › **Agendadas**, responde **¿Cómo terminó la visita?**.",
            ]
    elif etapa == "seguimiento" and res == "oferta":
        d = _dias(v.get("updated_at") or v["created_at"])
        titulo = f"**{n}** hizo una oferta por «{inm}»" + (f" y lleva {d} días sin seguimiento." if d else ".")
        pasos = [
            f"Contacta a {primer} hoy: una oferta sin respuesta se enfría rápido.",
            "Confirma los términos por escrito: precio, qué incluye y la fecha que propone.",
            "Confirma cómo paga: crédito aprobado (de qué banco) o recursos propios.",
            "Lleva la oferta al propietario y dale a "
            f"{primer} su respuesta (acepta, contraoferta o no) apenas la tengas.",
        ]
    elif etapa == "seguimiento":
        d = _dias(v.get("updated_at") or v["created_at"])
        titulo = f"A **{n}** le interesó «{inm}» después de la visita" + (f"; lleva {d} días sin seguimiento." if d else ".")
        pasos = [
            f"Contacta a {primer} hoy.",
            "Pregúntale qué le gustó y qué le frena.",
            "Proponle un siguiente paso concreto: segunda visita, oferta o estudio de crédito.",
        ]
    else:
        estado = {"cancelada": "se canceló", "no_asistio": "no asistió"}.get(v["estado"], "no le interesó")
        titulo = f"La visita de **{n}** a «{inm}» terminó: {estado}."
        pasos = ["No requiere acción. Si quieres retomarlo, búscalo en **Bandeja y agenda** › **Visitas** › **Terminadas**."]

    out = titulo + "\n" + "\n".join(f"{i}. {p}" for i, p in enumerate(pasos, 1))
    if datos:
        out += "\n\n" + "\n".join(datos)
    return out
