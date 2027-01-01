"""Helpers compartidos del negocio local (G8)."""
from typing import Optional

from fastapi import HTTPException

# Mismas 29 categorías del CHECK `tiendas_categoria_check`.
CATEGORIAS_TIENDA = frozenset({
    "brunch", "almuerzo", "cena", "bares", "cafes", "comida_rapida", "panaderia", "asiatica",
    "medicos", "dentistas", "dermatologia", "fisioterapia", "masajes_spa", "peluquerias",
    "estetica", "gimnasios", "yoga", "remodelaciones", "plomeria", "electricistas", "mudanzas",
    "cerrajeria", "jardineria", "bancos", "mascotas", "parqueaderos", "segunda_mano",
    "agente_inmobiliario", "otro",
})

# Foco actual: solo servicios que necesita un propietario con un inmueble
# (reparaciones, mudanzas, cerrajería...). El resto de categorías sigue en la DB
# pero no se muestra al público hasta que lo retomemos. Para volver a mostrar
# una categoría, agrégala aquí y en CATEGORIAS_VISIBLES (src/lib/categorias_comunidad.ts).
# El orden importa: es la prioridad del listado (oficios primero; "remodelaciones"
# de Google trae ferreterías/mueblerías, por eso va al final con viveros).
CATEGORIAS_VISIBLES: tuple[str, ...] = (
    "plomeria", "electricistas", "cerrajeria", "mudanzas", "remodelaciones", "jardineria",
    "otro",   # "Otro (especifica cuál)" del formulario; el servicio concreto va en tiendas.subcategoria
)
# "Descubre": lo que busca un consumidor o un visitante. Solo sale en /descubre (nunca en /local-business,
# que sigue siendo para propietarios) y solo si tiendas.en_descubre = TRUE. Espejo: src/lib/descubre.ts.
GRUPOS_DESCUBRE: dict[str, tuple[str, ...]] = {
    "comer": ("brunch", "almuerzo", "cena", "comida_rapida", "panaderia", "asiatica"),
    "cafes_bares": ("cafes", "bares"),
    "bienestar": ("masajes_spa", "peluquerias", "estetica", "gimnasios", "yoga"),
    "salud": ("medicos", "dentistas", "dermatologia", "fisioterapia"),
    "practico": ("bancos", "mascotas", "parqueaderos", "segunda_mano"),
}
CATEGORIAS_DESCUBRE: tuple[str, ...] = tuple(c for g in GRUPOS_DESCUBRE.values() for c in g)
# Lo que un dueño puede registrar: cualquiera de los dos lugares donde un negocio se ve.
CATEGORIAS_REGISTRABLES: tuple[str, ...] = CATEGORIAS_VISIBLES + CATEGORIAS_DESCUBRE
# Fragmentos SQL constantes (sin input de usuario) para lecturas públicas de tiendas.
_CATS_SQL = ", ".join(f"'{c}'" for c in CATEGORIAS_VISIBLES)
SQL_CATEGORIA_VISIBLE = f"t.categoria IN ({_CATS_SQL})"
SQL_ORDEN_CATEGORIA = f"array_position(ARRAY[{_CATS_SQL}]::text[], t.categoria)"
# Orden "mezclado" de los listados públicos: una tarjeta de cada categoría por vuelta (la 1.ª de
# cada oficio, luego la 2.ª de cada uno...) en vez de todos los de plomería y después todos los de
# electricistas. Dentro de cada categoría el orden cambia cada día (md5 del id + la fecha), así que
# ningún negocio queda siempre arriba; dentro del mismo día es estable (la paginación no repite).
# Los destacados de pago siguen primero: eso lo pone quien consulta con `ORDER BY destacado DESC, ...`.
_SEMILLA_DIA = "md5(t.id::text || current_date::text)"
SQL_ORDEN_MEZCLADO = (
    f"row_number() OVER (PARTITION BY t.categoria ORDER BY {_SEMILLA_DIA}), "
    f"{SQL_ORDEN_CATEGORIA}, {_SEMILLA_DIA}"
)

PLANES_NEGOCIO = ("free", "hotspot", "featured")
MAX_PENDIENTES_POR_USUARIO = 5


async def validar_barrio(pool, barrio_id: Optional[int]) -> None:
    """422 (no 500 por FK) si el barrio no existe."""
    if barrio_id is None:
        return
    ok = await pool.fetchval("SELECT 1 FROM raw.barrios WHERE id = $1", barrio_id)
    if not ok:
        raise HTTPException(status_code=422, detail="El barrio indicado no existe")


async def geocodificar_tienda(pool, tienda_id: int) -> bool:
    """Si la tienda no tiene lat/lon, usa un punto dentro de su barrio (nunca pisa coordenadas reales)."""
    row = await pool.fetchrow(
        """
        UPDATE public.tiendas t
        SET lat = ST_Y(ST_PointOnSurface(b.geometry)), lon = ST_X(ST_PointOnSurface(b.geometry)),
            ubicacion_aprox = TRUE, updated_at = NOW()
        FROM raw.barrios b
        WHERE t.id = $1 AND t.barrio_id = b.id AND t.lat IS NULL AND t.lon IS NULL
          AND b.geometry IS NOT NULL
        RETURNING t.id
        """,
        tienda_id,
    )
    return row is not None


# El público solo ve los servicios del hogar y lo que el equipo encendió para Descubre.
SQL_NEGOCIO_PUBLICO = f"(t.en_descubre OR {SQL_CATEGORIA_VISIBLE})"
HOY = "(now() AT TIME ZONE 'America/Bogota')::date"
# Suscripción pagada y dentro de sus fechas (sirve para Hot Spot y para ofertas).
# El inicio admite la fecha UTC del servidor: entre las 7 p. m. y medianoche en Bogotá ya es «mañana» en UTC.
SQL_SUS_VIGENTE = (f"s.estado = 'activo' AND (s.fecha_inicio IS NULL OR s.fecha_inicio <= GREATEST({HOY}, CURRENT_DATE)) "
                           f"AND (s.fecha_fin IS NULL OR s.fecha_fin >= {HOY})")
SQL_HOTSPOT_PAGADO = ("EXISTS (SELECT 1 FROM public.suscripciones_negocio s JOIN public.planes_negocio p ON p.id = s.plan_id "
                      f"WHERE s.id = h.suscripcion_id AND s.tienda_id = h.tienda_id AND p.tipo::text = 'hotspot' AND {SQL_SUS_VIGENTE})")
SQL_SUS_HOTSPOT_VIGENTE = SQL_SUS_VIGENTE
# El cupo de una oferta: del mismo negocio, del plan 'deal' y vigente. Una oferta sin cupo la cargó el equipo.
SQL_CUPO_PAGADO = ("EXISTS (SELECT 1 FROM public.suscripciones_negocio s JOIN public.planes_negocio p ON p.id = s.plan_id "
                   f"WHERE s.id = d.suscripcion_id AND s.tienda_id = d.tienda_id AND p.tipo::text = 'deal' AND {SQL_SUS_VIGENTE})")
# Hasta cuándo sirve de verdad: lo que termine antes, la oferta o el cupo pagado.
SQL_OFERTA_FIN = "LEAST(d.fecha_fin, (SELECT s.fecha_fin FROM public.suscripciones_negocio s WHERE s.id = d.suscripcion_id))"
# Una oferta se ve si está aprobada, dentro de sus fechas, el negocio sigue publicado y el cupo pagado vigente.
SQL_OFERTA_VIGENTE = f"""d.activo AND d.retirado_at IS NULL AND d.rechazado_at IS NULL AND t.activo
    AND (d.fecha_inicio IS NULL OR d.fecha_inicio <= {HOY})
    AND (d.fecha_fin IS NULL OR d.fecha_fin >= {HOY})
    AND (d.suscripcion_id IS NULL OR {SQL_CUPO_PAGADO})"""
