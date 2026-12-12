"""Visitas del realtor como calendario .ics (RFC 5545) para suscribirse desde
Google Calendar / Apple / Outlook. Solo va de la app al calendario (no lee nada
de Google). Puro: recibe filas de la agenda y devuelve el texto.

- Confirmadas → CONFIRMED; pendientes con fecha propuesta → TENTATIVE ("Por confirmar").
- Canceladas, no asistió, realizadas: fuera (no ocupan agenda).
- Duración fija de 1 h (la visita no guarda hora de fin).
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Iterable

DURACION = timedelta(hours=1)
_PRODID = "-//Medellin Social//Visitas//ES"


def _esc(s: Any) -> str:
    """Escapa texto según RFC 5545 (\\, ; , y saltos de línea)."""
    t = str(s or "")
    return (t.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,")
             .replace("\r\n", "\\n").replace("\n", "\\n"))


def _utc(d: datetime) -> str:
    if d.tzinfo is None:
        d = d.replace(tzinfo=timezone.utc)  # asyncpg: naive = UTC
    return d.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def _plegar(linea: str) -> str:
    """Líneas de máx. 75 octetos (RFC 5545 §3.1): continuación con espacio."""
    b = linea.encode("utf-8")
    if len(b) <= 75:
        return linea
    partes, actual = [], b""
    for ch in linea:
        c = ch.encode("utf-8")
        if len(actual) + len(c) > (75 if not partes else 74):
            partes.append(actual.decode("utf-8"))
            actual = b""
        actual += c
    partes.append(actual.decode("utf-8"))
    return "\r\n ".join(partes)


def construir_ics(visitas: Iterable[dict], nombre_agente: str, ahora: datetime | None = None) -> str:
    stamp = _utc(ahora or datetime.now(timezone.utc))
    out = [
        "BEGIN:VCALENDAR", "VERSION:2.0", f"PRODID:{_PRODID}", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
        f"X-WR-CALNAME:{_esc(f'Visitas · {nombre_agente}'.strip(' ·'))}",
        "X-WR-TIMEZONE:America/Bogota",
        # Pide a los clientes refrescar cada hora (Google decide su propio ritmo).
        "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H",
    ]
    for v in visitas:
        fecha = v.get("fecha_visita")
        estado = v.get("estado")
        if not fecha or estado not in ("confirmada", "pendiente"):
            continue
        if isinstance(fecha, str):
            fecha = datetime.fromisoformat(fecha)
        confirmada = estado == "confirmada"
        titulo = f"{'' if confirmada else 'Por confirmar · '}Visita: {v.get('nombre') or 'Comprador'}"
        lugar = " · ".join(x for x in (v.get("direccion"), v.get("barrio")) if x)
        detalle = [f"Inmueble: {v.get('listing_titulo') or ''}"]
        if v.get("telefono"):
            detalle.append(f"Teléfono: {v['telefono']}")
        if v.get("email"):
            detalle.append(f"Correo: {v['email']}")
        if v.get("mensaje"):
            detalle.append(f"Mensaje: {v['mensaje']}")
        if not confirmada:
            detalle.append("Aún no la confirmas: hazlo en Leads por visita.")
        out += [
            "BEGIN:VEVENT",
            f"UID:visita-{v.get('id')}@medellinsocial",
            f"DTSTAMP:{stamp}",
            f"DTSTART:{_utc(fecha)}",
            f"DTEND:{_utc(fecha + DURACION)}",
            f"SUMMARY:{_esc(titulo)}",
            f"DESCRIPTION:{_esc(chr(10).join(detalle))}",
            *([f"LOCATION:{_esc(lugar)}"] if lugar else []),
            f"STATUS:{'CONFIRMED' if confirmada else 'TENTATIVE'}",
            "END:VEVENT",
        ]
    out.append("END:VCALENDAR")
    return "\r\n".join(_plegar(l) for l in out) + "\r\n"
