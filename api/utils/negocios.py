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
            updated_at = NOW()
        FROM raw.barrios b
        WHERE t.id = $1 AND t.barrio_id = b.id AND t.lat IS NULL AND t.lon IS NULL
          AND b.geometry IS NOT NULL
        RETURNING t.id
        """,
        tienda_id,
    )
    return row is not None
