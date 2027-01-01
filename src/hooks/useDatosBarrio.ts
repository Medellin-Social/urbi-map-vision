import { useQuery } from '@tanstack/react-query'
import { API_BASE_URL } from '@/config/api'
import type { Barrio } from '@/components/comunidad/BarrioContext'
import { useDeals } from '@/hooks/useDeals'
import { useDirectorio } from '@/hooks/useDirectorio'
import { useNoticias } from '@/hooks/useNoticias'
import { useEventosZona } from '@/hooks/useEventosZona'

// ── Datos de /barrio/<slug> en un solo hook ───────────────────────────────────
// Lo usa la página y también <PrecargarBarrio> (home): llamar los MISMOS hooks
// con los MISMOS argumentos llena la caché con las mismas claves → al navegar la
// página aparece con todo ya cargado.

export interface Embajador { nombre: string; foto_url: string | null; bio: string | null; video_url: string | null; post_id: number | null }
export interface Historia { id: number; titulo: string; cuerpo: string; imagen_url: string | null; enlace_url: string | null; autor_nombre: string; created_at: string | null; destacado: boolean }
export interface RealtorCard { tier?: string | null; id: string; nombre: string; foto_url: string | null; bio: string | null; agencia_nombre: string | null; rating_promedio: number | null; n_resenas: number }
/** Inmueble de «Propiedades destacadas». destacado_nivel solo viene en los destacados de verdad
 *  (de este barrio, de su comuna o de toda la ciudad); en los de respaldo es null. */
export interface ListingDestacado {
  id: number; foto_principal: string | null; precio_cop: number | null; habitaciones: number | null
  barrio_nombre: string | null; barrio_display: string | null; tipo_operacion: string | null; tipo_inmueble: string | null
  destacado_nivel: 'barrio' | 'comuna' | 'seccion' | null
}
/** De dónde salen los inmuebles: destacados → agentes preferentes de la comuna → del barrio → al azar. */
export type ListingsOrigen = 'destacados' | 'preferentes_comuna' | 'preferentes_barrio' | 'aleatorio' | 'ninguno'
export interface BarrioPageData {
  embajador: Embajador | null; historias: Historia[]; realtors: RealtorCard[]
  listings_destacados: ListingDestacado[]; listings_origen: ListingsOrigen
}

/** cd_comuna (Medellín) o municipio (resto del Valle): la zona que usan la API y /map. */
export function zonaQS(b: Barrio): string {
  return b.cd_comuna != null ? `cd_comuna=${b.cd_comuna}` : `municipio=${encodeURIComponent(b.municipio_nombre ?? '')}`
}

function useBarrioPage(b: Barrio | undefined) {
  return useQuery<BarrioPageData>({
    queryKey: ['barrio-page', b?.slug],
    enabled: !!b,
    queryFn: async () => {
      const res = await fetch(`${API_BASE_URL}/comunidad/barrio-page?${zonaQS(b!)}${b!.barrio_id != null ? `&barrio_id=${b!.barrio_id}` : ''}`)
      if (!res.ok) return { embajador: null, historias: [], realtors: [], listings_destacados: [], listings_origen: 'ninguno' }
      return res.json()
    },
    staleTime: 10 * 60 * 1000,
  })
}

export function useDatosBarrio(b: Barrio | undefined, desde = '') {
  const cd = b?.cd_comuna ?? null
  const muni = b?.cd_comuna == null ? b?.municipio_nombre : undefined
  return {
    page: useBarrioPage(b),
    eventos: useEventosZona(b?.barrio_id ?? null, muni, { desde }),
    deals: useDeals(1, null, muni, cd, b?.barrio_id),
    negocios: useDirectorio(1, null, muni, cd),
    noticias: useNoticias(8, null, muni, cd),
  }
}

/** Montarlo (no pinta nada) dispara la carga de /barrio/<slug> en segundo plano. */
export function PrecargarBarrio({ barrio }: { barrio: Barrio }) {
  useDatosBarrio(barrio)
  return null
}
