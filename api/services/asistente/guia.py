"""Guía paso a paso de la app para el realtor ("¿cómo hago X?").

Los pasos se responden TAL CUAL, sin modelo: un modelo no conoce las pantallas y
los inventaría. Cada guía sale del código real de la pantalla o de lo documentado
en src/routes/realtor/AGENTS.md. Si cambia una pantalla, actualizar su guía aquí.

  credito / simulador → src/routes/realtor/SimuladorTab.tsx (campos y resultados)
  comparar_barrios    → src/routes/realtor/ComparadorTab.tsx (BarrioCompare: comuna, hasta 4)
  comparar_inmuebles  → ComparadorTab.tsx (ListingCompare: Mis listings 2-5 · Cualquier listing,
                        tope MAX_COMPARADOR=10 en src/hooks/useComparadorStore.ts)
  propietarios        → src/routes/realtor/-PoolAbierto.tsx (PUNTOS, "Ya tengo permiso, es mío")
  visitas             → dashboard.tsx (etapas; "Confirmar visita"; "¿Cómo terminó la visita?")

Preguntas "¿cómo hago…?" sin guía se registran para el admin ("falta guía").
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass


def _norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "")
    return "".join(c for c in s if not unicodedata.combining(c)).lower()


# "¿cómo calculo…?", "¿cómo puedo…?", "pasos para…", "¿dónde veo…?", "quiero calcular…"
# Ojo: "¿cómo voy con mis listings?" pide DATOS, no pasos → solo "cómo + acción".
_COMO_RE = re.compile(
    r"\bcomo (lo |la |le |los |las |se |me |te )?(puedo|podria|hago|hacer|hace|hacerlo|calculo|calcular|comparo|"
    r"comparar|simulo|simular|tomo|tomar|contacto|contactar|confirmo|confirmar|respondo|responder|subo|subir|"
    r"publico|publicar|destaco|destacar|agrego|agregar|cambio|cambiar|edito|editar|uso|usar|funciona|veo|ver|"
    r"encuentro|reporto|reportar|marco|marcar|agendo|agendar|gestiono|capto|captar|saco|sacar)\b"
    r"|\bpasos?\b|\bdonde (esta|estan|encuentro|veo|hago|queda)\b"
    r"|\bquiero (calcular|comparar|simular|tomar|contactar|confirmar|responder)\b|\bensename\b|\bexplicame\b",
)

RESPUESTA_SIN_GUIA = (
    "Todavía no tengo los pasos exactos para eso en la app y prefiero no inventarlos. "
    "Ya le avisé al equipo para que los agreguen."
)


def es_como_hacer(pregunta: str) -> bool:
    return bool(_COMO_RE.search(_norm(pregunta)))


@dataclass(frozen=True)
class Guia:
    id: str
    patron: re.Pattern
    titulo: str
    pasos: tuple[str, ...]
    resultado: str = ""


_SIMULADOR_INICIO = (
    "Entra a **Herramientas** y toca la pestaña **Simulador**.",
    "En **Comuna** y **Barrio**, elige dónde está el inmueble.",
    "En **Presupuesto**, escribe el precio del inmueble en millones (ej. 450) o toca uno de los valores rápidos.",
    "En **Modalidad**, elige cómo se va a arrendar: Airbnb, Renta media o Renta larga.",
)

GUIAS: tuple[Guia, ...] = (
    Guia(
        "credito",
        re.compile(r"credito|cuota|hipotec|financi|prestamo|leasing|banco|tasa"),
        "Calcular un crédito",
        _SIMULADOR_INICIO + (
            "En **Cómo lo paga**, toca **Con crédito**.",
            "Llena **Cuota inicial** (%), **Tasa del crédito** (% E.A., la que te cotice el banco) "
            "y **Plazo** (de 5 a 30 años).",
            "Elige el **Horizonte (años)**: 3, 5, 10, 15 o 20.",
        ),
        "Se calcula solo, sin botón. En **«A dónde va la plata cada mes»** ves la **Cuota del crédito** y "
        "lo que **Te queda** después de pagarla; arriba, la **Plata que necesitas** (cuota inicial + gastos) "
        "y la **Rentabilidad anual**. Si quieres afinar, abre **Costos y supuestos** (gastos de compra, "
        "administración, predial…).",
    ),
    Guia(
        "simulador",
        re.compile(r"simul|rentabilidad|inversion|invertir|airbnb|renta (media|larga|corta)|cuanto (gana|renta|deja)"),
        "Simular la rentabilidad de una inversión",
        _SIMULADOR_INICIO + (
            "En **Cómo lo paga**, elige **De contado** o **Con crédito** (si es con crédito, llena cuota inicial, "
            "tasa y plazo).",
            "Elige el **Horizonte (años)**: 3, 5, 10, 15 o 20.",
        ),
        "Se calcula solo. Verás **Te queda al mes**, **Plata que necesitas**, la **Ganancia** en los años que "
        "elegiste y la **Rentabilidad anual**. Más abajo, **«Airbnb vs renta media vs renta larga»** te dice "
        "cuál rinde más, y **Ver año por año** muestra la tabla completa.",
    ),
    # Va ANTES que la de inmuebles: "comparar por barrio" también dice "compar".
    Guia(
        "comparar_barrios",
        re.compile(r"compar\w*\W+(?:\w+\W+){0,4}(barrios?|zonas?|sector|comunas?)"
                   r"|(barrios?|zonas?|sector|comunas?)\W+(?:\w+\W+){0,4}compar"),
        "Comparar barrios lado a lado",
        (
            "Entra a **Herramientas** › **Comparador**.",
            "Deja la pestaña **Por barrio** (es la que abre por defecto).",
            "En **Comuna**, elige la comuna.",
            "Toca los barrios que quieres comparar (hasta 4). Si la lista es larga, usa **Buscar barrio…**.",
            "Para sumar barrios de otra comuna, cambia la **Comuna** y toca más: los que ya elegiste se quedan "
            "en **Comparando**.",
        ),
        "Con 2 barrios o más aparece la tabla lado a lado en dos grupos: **💰 Rentabilidad & negocio** "
        "(yield, años de recupero, valorización, liquidez) y **📍 Precio & zona** (precio por m², arriendo "
        "típico, seguridad, zonas verdes, distancia al metro, estrato). El mejor valor de cada fila sale "
        "resaltado. Para quitar un barrio, toca la ✕ en **Comparando**.",
    ),
    Guia(
        "comparar_inmuebles",
        re.compile(r"compar"),
        "Comparar inmuebles lado a lado",
        (
            "Entra a **Herramientas** › **Comparador** y toca la pestaña **Por listing**.",
            "Elige qué quieres comparar: **Mis listings** (los tuyos) o **Cualquier listing** (cualquier "
            "inmueble publicado).",
            "Si elegiste **Mis listings**: toca de 2 a 5 de tus listings y la tabla aparece abajo.",
            "Si elegiste **Cualquier listing**: toca **Elegir en el mapa**, elige venta o arriendo y el barrio, "
            "y en cada inmueble que te interese toca **+ Comparar** (hasta 10).",
            "Cuando tengas 2 o más, toca **Comparar (n)** en la barra de abajo: vuelves al panel con la tabla "
            "lado a lado.",
        ),
        "Si prefieres no salir del panel, en vez de **Elegir en el mapa** usa **O buscar en una lista aquí**: "
        "escribes el barrio y agregas inmuebles desde ahí.",
    ),
    Guia(
        "propietarios",
        re.compile(r"propietari|dueno|pool|captar"),
        "Tomar un propietario del pool",
        (
            "Entra a **Bandeja y agenda** › **Propietarios** y usa el filtro **Pool** (propietarios de tu zona "
            "que todavía no tienen agente).",
            "Abre uno: primero ves toda la información del inmueble y, al final, toca **Contactar al propietario**.",
            "Toca **Llamar a** (el nombre del propietario) y pídele permiso para llevar su inmueble.",
            "Marca las dos casillas: «Hablé con el propietario y me dio permiso para llevar su inmueble» y "
            "«Revisé con el propietario el precio, las fotos y los datos».",
            "Toca **Ya tengo permiso, es mío**. Si no te dio el permiso, toca **No se dio**.",
        ),
        "El inmueble queda solo a tu nombre, se publica en el mapa y lo ves en **Míos**; al propietario le "
        "avisamos por correo que eres su agente. Se lo queda el primero que tenga su permiso. No contactarlo "
        "no afecta tu puntaje.",
    ),
    Guia(
        "visitas",
        re.compile(r"visita"),
        "Gestionar tus visitas",
        (
            "Entra a **Bandeja y agenda** › **Visitas**. Arriba ves 4 etapas: **1 Por confirmar**, "
            "**2 Agendadas**, **3 En seguimiento** y **Terminadas**.",
            "En **Por confirmar**, abre la solicitud, ajusta la **Fecha y hora acordada** con el cliente y toca "
            "**Confirmar visita** (o **Cancelar**). Pasa a **Agendadas**.",
            "Después de la visita, en **Agendadas** responde **¿Cómo terminó la visita?**: toca **Hará oferta**, "
            "**Interesado**, **No le interesó** o **No asistió**. Puedes dejar una nota (ej. «ofrece $440M, pide "
            "2 parqueaderos»).",
            "**Hará oferta** e **Interesado** pasan a **En seguimiento**; las demás, a **Terminadas**.",
        ),
        "Cuando una visita cambia de etapa te sale un aviso con un enlace para verla.",
    ),
)


def buscar(pregunta: str) -> Guia | None:
    t = _norm(pregunta)
    for g in GUIAS:
        if g.patron.search(t):
            return g
    return None


def texto(g: Guia) -> str:
    pasos = "\n".join(f"{i}. {p}" for i, p in enumerate(g.pasos, 1))
    return f"**{g.titulo}**\n{pasos}" + (f"\n\n{g.resultado}" if g.resultado else "")
