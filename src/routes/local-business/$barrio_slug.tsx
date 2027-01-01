import { Name, useT, useLang } from "@/lib/i18n";
import { createFileRoute } from '@tanstack/react-router'
import { useState, useRef, useEffect, type ReactNode } from 'react'
import { ItemDeslizante, PaginaDeslizante } from '@/components/ui/PaginaDeslizante'
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import { ComunidadLayout } from '@/components/comunidad/ComunidadLayout'
import { useBarrio, type Barrio } from '@/components/comunidad/BarrioContext'
import { SELECTED_COLOR, ServiceCard, ServicePopup } from '@/components/comunidad/BusinessCard'
import { useQueryClient } from '@tanstack/react-query'
import { tiendasQueryOptions, useTiendas, type TiendaData } from '@/hooks/useTiendas'
import { SERVICIOS_PROPIETARIO, SERVICIOS_PROPIETARIO_MAP } from '@/lib/categorias_comunidad'
import { FilterToggle } from '@/components/comunidad/FilterDropdown'
import { ComunaSelect } from '@/components/comunidad/ComunaSelect'
import { FeaturedSlider, type FeaturedSlide } from '@/components/comunidad/FeaturedSlider'
import { useDeals } from '@/hooks/useDeals'
import { MAPBOX_TOKEN } from '@/lib/mapboxToken'
import { useIsMobile } from '@/hooks/use-mobile'
import { ArrowRight, List, Map as MapIcon, Store } from "@/lib/icons"
import { K } from "@/design/tokens";

type ServiciosSearch = { negocio?: number; cat?: string; wa?: 1; top?: 1 }

export const Route = createFileRoute('/local-business/$barrio_slug')({
  // ?negocio=<id>: abre directamente ese negocio (lo usan los paneles de afiliado/embajador).
  // ?cat=plomeria,electricistas&wa=1&top=1: filtros en la URL → sobreviven al cambio de
  // zona, a recargar y se pueden compartir.
  validateSearch: (s: Record<string, unknown>): ServiciosSearch => {
    const out: ServiciosSearch = {}
    const n = Number(s.negocio)
    if (Number.isInteger(n) && n > 0) out.negocio = n
    const cats = String(s.cat ?? '').split(',').filter(c => c in SERVICIOS_PROPIETARIO_MAP)
    if (cats.length) out.cat = cats.join(',')
    if (s.wa === 1 || s.wa === '1' || s.wa === true) out.wa = 1
    if (s.top === 1 || s.top === '1' || s.top === true) out.top = 1
    return out
  },
  component: LocalBusinessRoot,
  head: ({ params }) => ({
    meta: [{ title: params.barrio_slug === 'todos'
      ? 'Servicios para tu inmueble · Medellín Social'
      : `Servicios para tu inmueble en ${params.barrio_slug.replace(/-/g, ' ')} · Medellín Social` }],
  }),
})

function LocalBusinessRoot() {
  const { barrio_slug } = Route.useParams()
  return (
    <ComunidadLayout initialSlug={barrio_slug}>
      <ServiciosPage />
    </ComunidadLayout>
  )
}

// ── Mapa — mismo sistema visual que /map (MapView.tsx) ───────────────────────
// Base streets limpia (sin POIs/calles, agua y edificios apagados), comunas en
// ámbar con borde azul, la zona activa con borde rojo + nombre grande en rojo y el
// resto atenuado en gris (= comuna elegida en /map), clusters verdes con conteo
// blanco (= listings-mls-clusters) y pines de 8px con borde blanco por servicio.
// Muestra exactamente los resultados de la lista (zona + filtros).
// Click en otra comuna → navega a esa zona (igual que el selector de la cabecera).

const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

const ZONAS_GEOJSON = [
  '/data/comunas_medellin.geojson',
  '/data/comunas_bello.geojson',
  '/data/comunas_envigado.geojson',
  '/data/comunas_itagui.geojson',
  '/data/comunas_la_estrella.geojson',
  '/data/comunas_sabaneta.geojson',
]

// Comunas de Medellín (cd_comuna 1-16) no traen slug en el geojson estático.
const CD_COMUNA_SLUG: Record<number, string> = {
  1: 'popular', 2: 'santa-cruz', 3: 'manrique', 4: 'aranjuez', 5: 'castilla',
  6: 'doce-de-octubre', 7: 'robledo', 8: 'villa-hermosa', 9: 'buenos-aires',
  10: 'la-candelaria', 11: 'laureles', 12: 'la-america', 13: 'san-javier', 14: 'el-poblado',
  15: 'guayabal', 16: 'belen',
}

function slugForZona(props: GeoJSON.GeoJsonProperties, barrios: Barrio[]): string | undefined {
  const municipio = String(props?.municipio ?? '')
  if (municipio.toUpperCase() === 'MEDELLIN') return CD_COMUNA_SLUG[props?.cd_comuna as number]
  return barrios.find(b => b.municipio_nombre?.toUpperCase() === municipio.toUpperCase())?.slug
}

function boundsOf(geom: GeoJSON.Geometry): mapboxgl.LngLatBounds {
  const b = new mapboxgl.LngLatBounds()
  const rings = geom.type === 'Polygon' ? geom.coordinates : geom.type === 'MultiPolygon' ? geom.coordinates.flat() : []
  rings.forEach(ring => ring.forEach(pos => b.extend(pos as [number, number])))
  return b
}

const PIN_COLOR = [
  'match', ['get', 'categoria'],
  ...SERVICIOS_PROPIETARIO.flatMap(s => [s.key, s.color]),
  K.teal,
] as unknown as mapboxgl.Expression

function ServiciosMap({ tiendas, barrio, barrios, activeId, onPinHover, selected, onSelect, onZonaClick, onZonaHover, visible }: {
  tiendas: TiendaData[]
  barrio: Barrio
  barrios: Barrio[]
  /** Click en otra comuna → cambiar de zona sin recargar. */
  onZonaClick: (slug: string) => void
  /** Mouse sobre otra comuna → precargar sus datos. */
  onZonaHover: (slug: string) => void
  activeId: number | null
  onPinHover: (id: number | null) => void
  /** Servicio seleccionado (pin magenta + popup), compartido con la lista. */
  selected: TiendaData | null
  onSelect: (id: number | null) => void
  visible: boolean
}) {
  const containerRef  = useRef<HTMLDivElement>(null)
  const mapRef        = useRef<mapboxgl.Map | null>(null)
  const prevActiveRef = useRef<number | null>(null)
  // Los handlers de Mapbox se registran una sola vez → leen callbacks vía ref.
  const onSelectRef   = useRef(onSelect)
  const onHoverRef    = useRef(onPinHover)
  onSelectRef.current = onSelect
  onHoverRef.current  = onPinHover
  const [ready, setReady] = useState(false)
  const [popupPos, setPopupPos] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const { lang } = useLang()
  const isMobile = useIsMobile()

  // El mapa se crea UNA vez y sobrevive a los cambios de zona: lo que cambia se lee por ref.
  const zonasRef        = useRef<GeoJSON.Feature[]>([])
  const barrioRef       = useRef(barrio)
  const barriosRef      = useRef(barrios)
  const onZonaClickRef  = useRef(onZonaClick)
  const onZonaHoverRef  = useRef(onZonaHover)
  barrioRef.current      = barrio
  barriosRef.current     = barrios
  onZonaClickRef.current = onZonaClick
  onZonaHoverRef.current = onZonaHover

  const isActiveZona = (p: GeoJSON.GeoJsonProperties, b: Barrio) => {
    if (b.slug === 'todos') return false
    if (b.municipio_nombre) return String(p?.municipio ?? '').toUpperCase() === b.municipio_nombre.toUpperCase()
    return CD_COMUNA_SLUG[p?.cd_comuna as number] === b.slug
  }

  // Marca la zona activa (borde rojo + nombre grande, resto en gris) y encuadra.
  function aplicarZona(map: mapboxgl.Map, animar: boolean) {
    const b = barrioRef.current
    const features = zonasRef.current.map(f => ({ ...f, properties: { ...f.properties, activa: isActiveZona(f.properties, b) } }))
    const hayActiva = features.some(f => f.properties.activa)
    // Un Point por zona para el label (evita nombres duplicados por tile, igual que /map).
    const labels: GeoJSON.Feature[] = features.map(f => {
      const c = boundsOf(f.geometry).getCenter()
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [c.lng, c.lat] }, properties: { nombre: String((f.properties as GeoJSON.GeoJsonProperties)?.nombre ?? ''), activa: f.properties.activa } }
    })
    ;(map.getSource('comunas') as mapboxgl.GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features })
    ;(map.getSource('comunas-labels') as mapboxgl.GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: labels })
    if (map.getLayer('comunas-dim')) map.setFilter('comunas-dim', hayActiva ? ['!', ['get', 'activa']] : ['boolean', false])
    const bounds = new mapboxgl.LngLatBounds()
    ;(hayActiva ? features.filter(f => f.properties.activa) : features).forEach(f => {
      const bb = boundsOf(f.geometry)
      if (!bb.isEmpty()) { bounds.extend(bb.getSouthWest()); bounds.extend(bb.getNorthEast()) }
    })
    if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 32, duration: animar ? 700 : 0 })
  }

  useEffect(() => {
    if (!containerRef.current) return
    mapboxgl.accessToken = MAPBOX_TOKEN
    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: 'mapbox://styles/mapbox/streets-v12',
      center: [-75.5812, 6.2442],
      zoom: 11,
      minZoom: 9.3,
      attributionControl: false,
    })
    mapRef.current = map
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right')

    map.on('load', async () => {
      // Limpiar mapa base — mismo criterio que MapView.tsx.
      map.getStyle().layers.forEach((layer) => {
        const srcLayer = (layer as Record<string, unknown>)['source-layer'] as string | undefined
        if (layer.type === 'symbol') {
          const layout = (layer as mapboxgl.SymbolLayer).layout
          const lid = layer.id.toLowerCase()
          const hide = (layout && 'icon-image' in layout) ||
            ['road', 'street', 'transit', 'poi', 'airport', 'ferry', 'settlement'].some(k => lid.includes(k))
          if (hide) map.setLayoutProperty(layer.id, 'visibility', 'none')
        }
        if (layer.type === 'background') map.setPaintProperty(layer.id, 'background-color', '#FAF8F3')
        if (layer.type === 'fill' && srcLayer === 'water') map.setPaintProperty(layer.id, 'fill-color', '#C9D6EE')
        if (layer.type === 'line' && srcLayer === 'waterway') map.setPaintProperty(layer.id, 'line-color', '#C9D6EE')
        if (layer.type === 'fill' && srcLayer === 'building') {
          map.setPaintProperty(layer.id, 'fill-color', '#F3F0E8')
          map.setPaintProperty(layer.id, 'fill-opacity', 0.45)
        }
      })

      const fcs = await Promise.all(ZONAS_GEOJSON.map(f => fetch(f).then(r => r.json()).catch(() => EMPTY_FC))) as GeoJSON.FeatureCollection[]
      zonasRef.current = fcs.flatMap(fc => fc.features ?? [])

      // Fuentes vacías: las llena aplicarZona() (al cargar y cada vez que cambia la zona).
      map.addSource('comunas', { type: 'geojson', data: EMPTY_FC, generateId: true })
      map.addSource('comunas-labels', { type: 'geojson', data: EMPTY_FC })
      map.addLayer({
        id: 'comunas-fill', type: 'fill', source: 'comunas',
        paint: {
          'fill-color': '#DAB33C',
          'fill-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.45, 0.25],
        },
      })
      // Zona elegida → el resto en gris (sigue siendo clickeable), como /map.
      map.addLayer({
        id: 'comunas-dim', type: 'fill', source: 'comunas',
        filter: ['boolean', false],  // aplicarZona() lo ajusta según haya zona activa
        paint: { 'fill-color': '#6B6F76', 'fill-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.22, 0.38] },
      })
      map.addLayer({
        id: 'comunas-line', type: 'line', source: 'comunas',
        paint: {
          'line-color': ['case', ['get', 'activa'], '#CE1126', '#003893'],
          'line-opacity': ['case', ['get', 'activa'], 0.95, 0.6],
          'line-width': ['case', ['get', 'activa'], 3.5, 2],
        },
      })
      map.addLayer({
        id: 'comunas-label', type: 'symbol', source: 'comunas-labels',
        filter: ['!', ['get', 'activa']],
        layout: {
          'text-field': ['get', 'nombre'],
          'text-size': isMobile ? 10 : 12,
          'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'],
          'text-letter-spacing': 0.08,
          'text-transform': 'uppercase',
        },
        paint: { 'text-color': '#111418', 'text-halo-color': '#FAF8F3', 'text-halo-width': 2 },
      })

      // Servicios: clusters verdes (= listings-mls-clusters) + pines por servicio.
      map.addSource('servicios', { type: 'geojson', data: EMPTY_FC, cluster: true, clusterRadius: 44, clusterMaxZoom: 14 })
      map.addLayer({
        id: 'servicios-cluster', type: 'circle', source: 'servicios', filter: ['has', 'point_count'],
        paint: {
          'circle-color': ['step', ['get', 'point_count'], '#0F8A4F', 25, '#0A5C36', 100, '#111418'],
          'circle-radius': ['step', ['get', 'point_count'], 16, 25, 21, 100, 27],
          'circle-opacity': 0.88,
          'circle-stroke-width': 2,
          'circle-stroke-color': 'rgba(29,158,117,0.3)',
        },
      })
      map.addLayer({
        id: 'servicios-cluster-count', type: 'symbol', source: 'servicios', filter: ['has', 'point_count'],
        layout: {
          'text-field': ['get', 'point_count_abbreviated'],
          'text-size': 12,
          'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'],
        },
        paint: { 'text-color': '#ffffff' },
      })
      map.addLayer({
        id: 'servicios-pin', type: 'circle', source: 'servicios', filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': PIN_COLOR,
          'circle-radius': ['case', ['boolean', ['feature-state', 'hover'], false], 12, 8],
          'circle-stroke-width': ['case', ['boolean', ['feature-state', 'hover'], false], 3, 2],
          'circle-stroke-color': '#ffffff',
          'circle-opacity': 0.9,
        },
      })
      // Seleccionado: fuente propia SIN cluster (nunca queda escondido en una burbuja),
      // magenta + halo que late — mismo tratamiento que el inmueble seleccionado en /map.
      map.addSource('servicios-sel', { type: 'geojson', data: EMPTY_FC })
      map.addLayer({
        id: 'servicios-sel-halo', type: 'circle', source: 'servicios-sel',
        paint: { 'circle-radius': 14, 'circle-color': SELECTED_COLOR, 'circle-opacity': 0.35, 'circle-stroke-width': 0 },
      })
      map.addLayer({
        id: 'servicios-sel-pin', type: 'circle', source: 'servicios-sel',
        paint: { 'circle-radius': 11, 'circle-color': SELECTED_COLOR, 'circle-stroke-width': 3, 'circle-stroke-color': '#ffffff' },
      })

      // Nombre de la zona elegida: grande, rojo, encima de todo (= comuna-selected-label).
      map.addLayer({
        id: 'comuna-selected-label', type: 'symbol', source: 'comunas-labels',
        filter: ['get', 'activa'],
        layout: {
          'text-field': ['get', 'nombre'],
          'text-size': isMobile ? 15 : 20,
          'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'],
          'text-letter-spacing': 0.1,
          'text-transform': 'uppercase',
          'text-allow-overlap': true,
          'text-ignore-placement': true,
        },
        paint: { 'text-color': '#CE1126', 'text-halo-color': '#FFFFFF', 'text-halo-width': 2.5 },
      })

      // Interacción — servicios
      map.on('click', 'servicios-cluster', (e) => {
        const f = e.features?.[0]
        if (!f) return
        const src = map.getSource('servicios') as mapboxgl.GeoJSONSource
        src.getClusterExpansionZoom(f.properties?.cluster_id, (err, zoom) => {
          if (err || zoom == null) return
          map.easeTo({ center: (f.geometry as GeoJSON.Point).coordinates as [number, number], zoom })
        })
      })
      map.on('mousemove', 'servicios-pin', (e) => {
        const id = e.features?.[0]?.id
        if (id != null) onHoverRef.current(Number(id))
        map.getCanvas().style.cursor = 'pointer'
      })
      map.on('mouseleave', 'servicios-pin', () => { onHoverRef.current(null); map.getCanvas().style.cursor = '' })
      map.on('mouseenter', 'servicios-cluster', () => { map.getCanvas().style.cursor = 'pointer' })
      map.on('mouseleave', 'servicios-cluster', () => { map.getCanvas().style.cursor = '' })
      // Click en pin → queda seleccionado (lista + mapa + popup).
      map.on('click', 'servicios-pin', (e) => {
        const id = e.features?.[0]?.id
        if (id != null) onSelectRef.current(Number(id))
      })
      // Click en el vacío (ni pin, ni cluster, ni el seleccionado) → deselecciona.
      map.on('click', (e) => {
        const hit = map.queryRenderedFeatures(e.point, { layers: ['servicios-pin', 'servicios-cluster', 'servicios-sel-pin'] })
        if (!hit.length) onSelectRef.current(null)
      })

      // Interacción — zonas: hover resalta, click navega a esa zona.
      const sobreServicio = (pt: mapboxgl.Point) =>
        map.queryRenderedFeatures(pt, { layers: ['servicios-pin', 'servicios-cluster', 'servicios-sel-pin'] }).length > 0
      let hoverZona: number | string | undefined
      map.on('mousemove', 'comunas-fill', (e) => {
        if (sobreServicio(e.point)) return
        const f = e.features?.[0]
        if (!f) return
        if (hoverZona !== f.id) {
          if (hoverZona !== undefined) map.setFeatureState({ source: 'comunas', id: hoverZona }, { hover: false })
          // Mouse encima de otra zona → precargar sus datos: el click ya los encuentra listos.
          if (!f.properties?.activa) {
            const slug = slugForZona(f.properties, barriosRef.current)
            if (slug) onZonaHoverRef.current(slug)
          }
        }
        hoverZona = f.id as number
        map.setFeatureState({ source: 'comunas', id: hoverZona }, { hover: true })
        map.getCanvas().style.cursor = f.properties?.activa ? '' : 'pointer'
      })
      map.on('mouseleave', 'comunas-fill', () => {
        if (hoverZona !== undefined) map.setFeatureState({ source: 'comunas', id: hoverZona }, { hover: false })
        hoverZona = undefined
        map.getCanvas().style.cursor = ''
      })
      map.on('click', 'comunas-fill', (e) => {
        if (sobreServicio(e.point)) return
        const f = e.features?.[0]
        if (!f || f.properties?.activa) return
        const slug = slugForZona(f.properties, barriosRef.current)
        // Sin recargar: la página cambia de zona y este mismo mapa vuela a la nueva.
        if (slug && slug !== barrioRef.current.slug) onZonaClickRef.current(slug)
      })

      aplicarZona(map, false)
      setReady(true)
    })

    return () => { map.remove(); mapRef.current = null }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Cambio de zona (selector o click en el mapa) → mismo mapa, se mueve solo.
  useEffect(() => {
    const map = mapRef.current
    if (map && ready) aplicarZona(map, true)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [barrio.slug, ready])

  // Pines = resultados actuales (lista + filtros).
  useEffect(() => {
    const src = mapRef.current?.getSource('servicios') as mapboxgl.GeoJSONSource | undefined
    if (!src) return
    const feats: GeoJSON.Feature[] = tiendas
      .filter(t => t.lat && t.lon)
      .map(t => {
        const svc = t.categoria ? SERVICIOS_PROPIETARIO_MAP[t.categoria] : undefined
        return {
          type: 'Feature', id: t.id,
          geometry: { type: 'Point', coordinates: [t.lon!, t.lat!] },
          properties: {
            id: t.id, nombre: t.nombre,
            categoria: t.categoria ?? null,
            categoria_label: svc ? (lang === 'en' ? svc.labelEn : svc.label) : null,
            foto_url: t.foto_url ?? null, rating_google: t.rating_google ?? null,
            direccion: t.direccion ?? null, whatsapp: t.whatsapp ?? null,
            telefono: t.telefono ?? null, website: t.website ?? null,
            google_place_id: t.google_place_id ?? null, lat: t.lat, lon: t.lon,
          },
        }
      })
    src.setData({ type: 'FeatureCollection', features: feats })
  }, [tiendas, ready, lang])

  // Tarjeta en hover → resalta su pin.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    if (prevActiveRef.current != null) map.setFeatureState({ source: 'servicios', id: prevActiveRef.current }, { hover: false })
    if (activeId != null) map.setFeatureState({ source: 'servicios', id: activeId }, { hover: true })
    prevActiveRef.current = activeId
  }, [activeId, ready])

  // Seleccionado → pin magenta, centra el mapa en él (zoom suficiente para que no
  // quede dentro de un cluster) y ancla el popup al pin mientras el mapa se mueve.
  const selLon = selected?.lon ?? null
  const selLat = selected?.lat ?? null
  const selId  = selected?.id ?? null
  useEffect(() => {
    const map = mapRef.current
    const src = map?.getSource('servicios-sel') as mapboxgl.GeoJSONSource | undefined
    if (!map || !src) return
    if (selId == null || selLon == null || selLat == null) {
      src.setData(EMPTY_FC)
      setPopupPos(null)
      return
    }
    src.setData({ type: 'FeatureCollection', features: [{ type: 'Feature', id: selId, geometry: { type: 'Point', coordinates: [selLon, selLat] }, properties: {} }] })
    const place = () => {
      const p = map.project([selLon, selLat])
      const c = map.getContainer()
      setPopupPos({ x: p.x, y: p.y, w: c.clientWidth, h: c.clientHeight })
    }
    place()
    map.on('move', place)
    // Móvil: el popup es una hoja abajo → el pin se centra en el tercio de arriba.
    const offsetY = isMobile ? -Math.round(map.getContainer().clientHeight * 0.3) : 0
    map.easeTo({ center: [selLon, selLat], zoom: Math.max(map.getZoom(), 15), offset: [0, offsetY], duration: 500 })

    // Halo que late (rAF, igual que /map).
    let raf = 0
    const t0 = performance.now()
    const pulse = (now: number) => {
      const t = ((now - t0) % 1600) / 1600
      if (map.getLayer('servicios-sel-halo')) {
        map.setPaintProperty('servicios-sel-halo', 'circle-radius', 12 + 22 * t)
        map.setPaintProperty('servicios-sel-halo', 'circle-opacity', 0.55 * (1 - t))
      }
      raf = requestAnimationFrame(pulse)
    }
    raf = requestAnimationFrame(pulse)
    return () => { map.off('move', place); cancelAnimationFrame(raf) }
  }, [selId, selLon, selLat, ready, isMobile, visible])

  // El contenedor puede montarse oculto (toggle Lista/Mapa en móvil) → re-medir al mostrarse.
  useEffect(() => {
    if (!visible) return
    const raf = requestAnimationFrame(() => mapRef.current?.resize())
    return () => cancelAnimationFrame(raf)
  }, [visible, isMobile])

  // Posición del popup: móvil = hoja abajo; escritorio = encima del pin (o debajo si
  // el pin está en la mitad de arriba), siempre dentro del mapa.
  let popupStyle: React.CSSProperties | null = null
  if (selected && popupPos) {
    if (isMobile) {
      // bottom 68: deja libre el botón flotante "Lista" (fixed, abajo al centro).
      popupStyle = { position: 'absolute', left: 8, right: 8, bottom: 68, zIndex: 5 }
    } else {
      const w = Math.min(290, popupPos.w - 16)
      const left = Math.max(8, Math.min(popupPos.x - w / 2, popupPos.w - w - 8))
      const below = popupPos.y < popupPos.h / 2
      popupStyle = below
        ? { position: 'absolute', left, top: popupPos.y + 22, width: w, zIndex: 5 }
        : { position: 'absolute', left, bottom: popupPos.h - popupPos.y + 22, width: w, zIndex: 5 }
    }
  }

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      {selected && popupStyle && (
        <ServicePopup tienda={selected} onClose={() => onSelect(null)} style={popupStyle} />
      )}
    </div>
  )
}

// ── Filtros — misma pastilla que /eventos ────────────────────────────────────

function Pill({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={active} style={{
      display: 'inline-flex', alignItems: 'center', gap: 6,
      border: active ? `1.5px solid ${K.teal}` : `1.5px solid ${K.line}`,
      background: active ? K.teal : '#fff',
      color: active ? '#fff' : K.muted,
      fontWeight: 600, fontSize: '.8rem', padding: '7px 14px',
      borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit',
      whiteSpace: 'nowrap', flexShrink: 0, transition: 'border-color .12s, background .12s, color .12s',
    }}>{children}</button>
  )
}

function CardSkeleton() {
  return (
    <div className="flex animate-pulse gap-4 rounded-2xl p-4" style={{ background: '#FFFFFF', border: `1px solid ${K.line}` }}>
      <div className="h-16 w-16 shrink-0 rounded-xl" style={{ background: K.surface }} />
      <div className="flex-1 space-y-2">
        <div className="h-4 w-40 rounded" style={{ background: K.line }} />
        <div className="h-3 w-28 rounded" style={{ background: K.line }} />
        <div className="h-8 w-48 rounded-xl" style={{ background: K.surface }} />
      </div>
    </div>
  )
}

const PAGE_SIZE = 20
// Alto del panel lista+mapa en escritorio: cabe en la pantalla, sin pasar de 760px.
const PANEL_H = 'min(calc(100vh - 7rem), 760px)'

function ServiciosPage() {
  const { barrio, barrios } = useBarrio()
  const { lang } = useLang()
  const t = useT()
  const isMobile = useIsMobile()

  const [mobileView,  setMobileView]  = useState<'list' | 'map'>('list')
  const [page,        setPage]        = useState(0)
  const [activeId,    setActiveId]    = useState<number | null>(null)
  const [selectedId,  setSelectedId]  = useState<number | null>(null)
  // Origen de la última selección: desde el mapa hay que llevar la lista a la tarjeta.
  const selFromMapRef = useRef(false)

  useEffect(() => { setPage(0); setSelectedId(null) }, [barrio.slug])

  // ── Filtros: viven en la URL (?cat=…&wa=1&top=1) → se conservan al cambiar de zona ──
  const search      = Route.useSearch()
  const navigate    = Route.useNavigate()
  const categorias  = search.cat ? search.cat.split(',') : []
  const conWhatsapp = !!search.wa
  const soloTop     = !!search.top
  const setFiltros = (patch: Partial<ServiciosSearch>) => {
    setPage(0)
    navigate({ search: prev => ({ ...prev, ...patch }), replace: true })
  }
  const toggleCategoria = (key: string) => {
    const next = categorias.includes(key) ? categorias.filter(c => c !== key) : [...categorias, key]
    // Orden estable (el del catálogo) → misma URL y misma caché sin importar el orden de los clicks.
    const ordenadas = SERVICIOS_PROPIETARIO.map(s => s.key).filter(k => next.includes(k))
    setFiltros({ cat: ordenadas.length ? ordenadas.join(',') : undefined })
  }
  const reset = () => setPage(0)
  const anyFilterActive = categorias.length > 0 || soloTop || conWhatsapp
  const clearAllFilters = () => setFiltros({ cat: undefined, wa: undefined, top: undefined })

  // Mismas claves de query para la página y para la precarga de otra zona.
  const scopeDe = (b: Barrio) => ({ barrio_id: b.barrio_id ?? undefined, municipio_nombre: b.municipio_nombre })
  const filtrosDe = (b: Barrio) => ({
    ...scopeDe(b),
    categorias:   categorias.length ? categorias : undefined,
    rating_min:   soloTop ? 4.5 : undefined,
    con_whatsapp: conWhatsapp || undefined,
  })
  const qListaDe     = (b: Barrio) => ({ ...filtrosDe(b), limit: PAGE_SIZE, offset: 0 })
  const qMapaDe      = (b: Barrio) => ({ ...filtrosDe(b), limit: 500, offset: 0 })
  const qDestacadoDe = (b: Barrio) => ({ ...scopeDe(b), destacado: true, limit: 6, offset: 0 })

  const { data, isLoading, isError, refetch, isPlaceholderData } = useTiendas({ ...qListaDe(barrio), offset: page * PAGE_SIZE }, { mantenerAnterior: true })
  // Página que de verdad se ve (la anterior mientras baja la nueva) → clave del deslizamiento.
  const paginaMostradaRef = useRef(page)
  if (!isPlaceholderData) paginaMostradaRef.current = page
  const { data: mapData }      = useTiendas(qMapaDe(barrio), { mantenerAnterior: true })
  const { data: featuredData } = useTiendas(qDestacadoDe(barrio))
  // Ofertas especiales de la zona (mismo alcance que la página de la comuna).
  const { data: deals = [] } = useDeals(1, null, barrio.cd_comuna == null ? barrio.municipio_nombre : undefined, barrio.cd_comuna ?? null, barrio.barrio_id)

  // ── Cambiar de zona sin recargar + precarga ──
  const queryClient = useQueryClient()
  const prefetchZona = (slug: string) => {
    const b = barrios.find(x => x.slug === slug)
    if (!b) return
    for (const q of [qListaDe(b), qMapaDe(b), qDestacadoDe(b)]) queryClient.prefetchQuery(tiendasQueryOptions(q))
  }
  // Al abrir el selector de zona: la lista (20 tarjetas) de cada zona, de a 2 a la vez —
  // dispararlas todas juntas saturaba la API y la zona elegida quedaba en cola detrás.
  // El mapa (hasta 500 pines) se precarga al pasar el mouse por la comuna en el mapa.
  const precargarZonas = () => {
    const cola = barrios.filter(b => !b.oculto && b.slug !== barrio.slug)
      .map(b => () => queryClient.prefetchQuery(tiendasQueryOptions(qListaDe(b))))
    const trabajador = async () => { while (cola.length) await cola.shift()!() }
    void trabajador(); void trabajador()
  }
  const irAZona = (slug: string) => {
    prefetchZona(slug)
    navigate({ to: '/local-business/$barrio_slug', params: { barrio_slug: slug }, search: prev => ({ ...prev, negocio: undefined }) })
  }

  const tiendas  = data?.tiendas ?? []
  const total    = data?.total ?? 0
  const pages    = Math.ceil(total / PAGE_SIZE)
  const featured = featuredData?.tiendas ?? []
  const hasArea  = !!(barrio.barrio_id || barrio.municipio_nombre)
  const desde    = total === 0 ? 0 : page * PAGE_SIZE + 1
  const hasta    = Math.min(total, (page + 1) * PAGE_SIZE)
  // Escritorio: la lista scrollea dentro de su panel (mismo alto que el mapa) → cambiar
  // de página la sube a ella, no a toda la página. Móvil: lista normal de página.
  const listScrollRef = useRef<HTMLDivElement>(null)
  const goPage   = (p: number) => {
    setPage(p)
    if (!isMobile && listScrollRef.current) listScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' })
    else window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const nServicios = (n: number) => `${n.toLocaleString()} ${n === 1 ? t('servicio', 'service') : t('servicios', 'services')}`

  // ── Selección compartida lista ⟷ mapa ──
  const selected = selectedId == null ? null
    : (mapData?.tiendas.find(x => x.id === selectedId) ?? tiendas.find(x => x.id === selectedId) ?? featured.find(x => x.id === selectedId) ?? null)
  const selectedEnPagina = selectedId != null && tiendas.some(x => x.id === selectedId)

  // Deep-link ?negocio=<id>: una sola vez, cuando el negocio ya llegó en alguna de las listas.
  const { negocio: negocioParam } = Route.useSearch()
  const negocioAplicado = useRef(false)
  useEffect(() => {
    if (!negocioParam || negocioAplicado.current) return
    const hit = mapData?.tiendas.find(x => x.id === negocioParam) ?? tiendas.find(x => x.id === negocioParam)
      ?? featured.find(x => x.id === negocioParam)
    if (hit) { negocioAplicado.current = true; selFromMapRef.current = true; setSelectedId(hit.id) }
  }, [negocioParam, mapData, tiendas, featured])
  const selectFromList = (id: number) => { selFromMapRef.current = false; setSelectedId(prev => (prev === id ? null : id)) }
  const selectFromMap  = (id: number | null) => {
    selFromMapRef.current = true
    setSelectedId(id)
    if (id != null && isMobile) setMobileView('map')
  }

  // Desde el mapa → la lista (scroll interno del panel) se centra en la tarjeta,
  // sin mover la página.
  useEffect(() => {
    if (selectedId == null || !selFromMapRef.current || isMobile) return
    const raf = requestAnimationFrame(() => {
      const box = listScrollRef.current
      const el = box?.querySelector<HTMLElement>(`[data-tienda-id="${selectedId}"]`)
      if (!box || !el) return
      const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop
      box.scrollTo({ top: top - (box.clientHeight - el.clientHeight) / 2, behavior: 'smooth' })
    })
    return () => cancelAnimationFrame(raf)
  }, [selectedId, isMobile])

  // Móvil: al pasar a "Mapa" la página baja hasta el mapa (si no, queda bajo los filtros).
  const mapWrapRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!isMobile || mobileView !== 'map') return
    const raf = requestAnimationFrame(() => mapWrapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }))
    return () => cancelAnimationFrame(raf)
  }, [isMobile, mobileView])

  // Esc cierra la selección.
  useEffect(() => {
    if (selectedId == null) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSelectedId(null) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [selectedId])

  // Si un filtro deja fuera al seleccionado, se suelta.
  useEffect(() => {
    if (selectedId != null && mapData && !selected) setSelectedId(null)
  }, [mapData, selected, selectedId])

  // Franja destacada a todo el ancho: primero las ofertas especiales, luego los negocios destacados.
  const slides: FeaturedSlide[] = [
    ...deals.slice(0, 6).map((d): FeaturedSlide => ({
      id: `d${d.id}`, image: d.foto_url, title: d.descripcion, label: t('Oferta especial', 'Special offer'),
      kicker: [d.tienda_nombre, d.barrio_nombre].filter(Boolean).join(' · '),
      impresion: { entity_type: 'oferta', entity_id: String(d.id), categoria: d.categoria },
    })),
    ...featured.slice(0, 4).map((n): FeaturedSlide => ({
      id: `n${n.id}`, image: n.foto_url, title: n.nombre, meta: n.descripcion ?? undefined, label: t('Negocio destacado', 'Featured business'),
      kicker: n.barrio_nombre ?? undefined, cta: t('Ver negocio', 'See business'), onOpen: () => selectFromList(n.id),
    })),
  ]

  return (
    <>
      <FeaturedSlider slides={slides} label={t('Destacados', 'Featured')} />
      {/* ── Header — misma estructura que /eventos ── */}
      <div style={{ background: K.surface, borderBottom: `1px solid ${K.line}`, padding: isMobile ? '24px 16px 20px' : '36px 26px 28px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <p style={{ color: K.teal, fontWeight: 700, fontSize: '.78rem', textTransform: 'uppercase', letterSpacing: '1.5px', margin: '0 0 8px' }}>
              {t('Servicios para tu inmueble', 'Services for your property')}
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', margin: '0 0 6px' }}>
              <h1 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(1.8rem,4vw,2.8rem)', letterSpacing: '-.5px', color: K.ink, margin: 0 }}>
                {t('En', 'In')} <Name>{barrio.nombre}</Name>
              </h1>
              <ComunaSelect section="local-business" onAbrir={precargarZonas} />
            </div>
            <p style={{ color: K.muted, fontSize: '1rem', margin: 0 }}>
              {t('Plomeros, electricistas, cerrajeros y mudanzas cerca de tu propiedad.', 'Plumbers, electricians, locksmiths and movers near your property.')}
              {total > 0 && <span style={{ marginLeft: 8, fontWeight: 700, color: K.coral }}>{nServicios(total)}</span>}
            </p>
          </div>
          <a href="/negocios/crear" style={{
            display: 'inline-flex', alignItems: 'center', gap: 6,
            background: K.coral, color: '#fff', fontWeight: 700, fontSize: '.88rem',
            padding: '10px 20px', borderRadius: 8, textDecoration: 'none', whiteSpace: 'nowrap', flexShrink: 0,
          }}>
            + {t('Registra tu servicio', 'List your service')}
          </a>
        </div>
      </div>

      {/* ── Destacados — fila sobre los filtros, como /eventos ── */}
      {featured.length > 0 && (
        <section style={{ background: '#FAF8F3', borderBottom: `0.5px solid ${K.line}`, padding: isMobile ? '20px 16px' : '28px 26px' }}>
          <div style={{ maxWidth: 1200, margin: '0 auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '1.25rem' }}>
              <h2 style={{ fontFamily: K.serif, fontSize: '20px', fontWeight: 700, color: K.ink, margin: 0 }}>
                {t('Servicios destacados', 'Featured services')}
              </h2>
              <span style={{ fontSize: '11px', color: K.tertiary, fontWeight: 500, letterSpacing: '0.05em' }}>
                {t('PATROCINADO', 'SPONSORED')}
              </span>
            </div>
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {featured.slice(0, 3).map(neg => (
                <ServiceCard key={neg.id} tienda={neg} active={activeId === neg.id} selected={selectedId === neg.id}
                  onHover={setActiveId} onSelect={selectFromList} />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ── Todos los servicios + filtros ── */}
      <div style={{ maxWidth: 1252, margin: '0 auto', padding: isMobile ? '24px 16px' : '32px 26px' }}>
        <h2 style={{ fontFamily: K.serif, fontWeight: 700, fontSize: '1.1rem', color: K.ink, margin: '0 0 20px' }}>
          {t('Todos los servicios', 'All services')}
        </h2>

        {/* Filtros — una sola barra: riel de servicio + controles compactos (= /eventos) */}
        <div style={{ background: '#fff', border: `1px solid ${K.line}`, borderRadius: 14, marginBottom: 24 }}>
          <div className="flt-fade" style={{ padding: '14px 16px 12px', borderBottom: `1px solid ${K.line}` }}>
            <div className="filtros-tabs" style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 }}>
              <Pill active={categorias.length === 0} onClick={() => setFiltros({ cat: undefined })}>{t('Todos', 'All')}</Pill>
              {/* Selección múltiple: cada pastilla suma o quita su servicio */}
              {SERVICIOS_PROPIETARIO.map(s => {
                const Icon = s.icon
                const on = categorias.includes(s.key)
                return (
                  <Pill key={s.key} active={on} onClick={() => toggleCategoria(s.key)}>
                    <Icon className="h-4 w-4" style={{ color: on ? '#fff' : s.color }} />
                    {lang === 'en' ? s.labelEn : s.label}
                  </Pill>
                )
              })}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '12px 16px' }}>
            <FilterToggle on={conWhatsapp} onClick={() => setFiltros({ wa: conWhatsapp ? undefined : 1 })}
              label={`💬 ${t('Con WhatsApp', 'Has WhatsApp')}`} onBg={K.green} />
            <FilterToggle on={soloTop} onClick={() => setFiltros({ top: soloTop ? undefined : 1 })}
              label={`⭐ ${t('4.5+ estrellas', '4.5+ stars')}`} onBg={K.amarillo} onColor={K.ink} />
            <span style={{ flex: '1 1 auto', minWidth: 8 }} />
            {!isLoading && (
              <span style={{ fontSize: 13, color: K.muted, fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                {nServicios(total)}
              </span>
            )}
            {anyFilterActive && (
              <button onClick={clearAllFilters} style={{
                border: 'none', background: 'none', color: K.coral,
                fontWeight: 700, fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', padding: '4px 2px', whiteSpace: 'nowrap',
              }}>
                {t('Limpiar ✕', 'Clear ✕')}
              </button>
            )}
          </div>
        </div>

        {/* ── Lista (angosta) + mapa (ancho) — en escritorio un solo panel de alto fijo:
              la lista scrollea por dentro y la paginación queda fija abajo ── */}
        <div className="grid gap-5 lg:grid-cols-[440px_minmax(0,1fr)]" style={isMobile ? undefined : { height: PANEL_H }}>
          <div className={isMobile && mobileView === 'map' ? 'hidden' : 'flex min-h-0 min-w-0 flex-col'}>
          <div ref={listScrollRef} data-lista-servicios aria-busy={isLoading}
            className={isMobile ? 'flex flex-col gap-3' : 'relative flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain pb-2 pr-2'}>
            {/* Seleccionado en el mapa pero en otra página de la lista → fijo arriba */}
            {selected && !selectedEnPagina && !isLoading && (
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wide" style={{ color: SELECTED_COLOR }}>
                  {t('Seleccionado en el mapa', 'Selected on the map')}
                </span>
                <ServiceCard tienda={selected} selected onHover={setActiveId} onSelect={selectFromList} />
              </div>
            )}
            {isLoading && [0, 1, 2, 3].map(i => <CardSkeleton key={i} />)}

            {isError && !isLoading && (
              <div className="rounded-2xl border px-6 py-12 text-center" style={{ borderColor: K.line, background: '#FFFFFF' }}>
                <p className="text-sm font-semibold" style={{ color: K.ink }}>{t('No pudimos cargar los servicios', "We couldn't load services")}</p>
                <button onClick={() => refetch()} className="mt-4 rounded-xl px-5 py-2.5 text-sm font-semibold text-white" style={{ background: K.tealDeep }}>
                  {t('Reintentar', 'Retry')}
                </button>
              </div>
            )}

            {!isLoading && !isError && (!hasArea || tiendas.length === 0) && (
              <div className="rounded-2xl border px-6 py-12 text-center" style={{ borderColor: K.line, background: '#FFFFFF' }}>
                <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full" style={{ background: K.tealLight }}>
                  <Store className="h-6 w-6" style={{ color: K.teal }} />
                </div>
                <p className="text-sm font-semibold" style={{ color: K.ink }}>
                  {hasArea ? t('No hay servicios con estos filtros', 'No services match these filters') : t('Pronto en esta zona', 'Coming soon to this area')}
                </p>
                <p className="mx-auto mt-1 max-w-xs text-xs" style={{ color: K.muted }}>
                  {t('Prueba otro tipo de servicio o cambia de zona.', 'Try another service type or area.')}
                </p>
                {anyFilterActive && (
                  <button onClick={clearAllFilters} className="mt-4 rounded-xl px-5 py-2.5 text-sm font-semibold text-white" style={{ background: K.tealDeep }}>
                    {t('Limpiar filtros', 'Clear filters')}
                  </button>
                )}
              </div>
            )}

            {!isLoading && tiendas.length > 0 && (
              <PaginaDeslizante pagina={paginaMostradaRef.current} className="flex flex-col gap-3">
                {tiendas.map(neg => (
                  <ItemDeslizante key={neg.id}>
                    <ServiceCard tienda={neg} active={activeId === neg.id} selected={selectedId === neg.id}
                      onHover={setActiveId} onSelect={selectFromList} />
                  </ItemDeslizante>
                ))}
              </PaginaDeslizante>
            )}
          </div>

            {pages > 1 && (
              <div className="flex shrink-0 items-center justify-between gap-3 pt-3" style={isMobile ? undefined : { borderTop: `1px solid ${K.line}` }}>
                <span className="text-xs" style={{ color: K.muted }}>{desde} {t('a', 'to')} {hasta} {t('de', 'of')} {total.toLocaleString()}</span>
                <div className="flex items-center gap-1">
                  <button disabled={page === 0} onClick={() => goPage(page - 1)} className="rounded-lg px-3 py-1.5 text-sm font-semibold disabled:opacity-40" style={{ border: `1px solid ${K.line}`, color: K.ink }}>
                    {t('Anterior', 'Prev')}
                  </button>
                  <span className="px-2 text-xs" style={{ color: K.muted }}>{page + 1} / {pages}</span>
                  <button disabled={page >= pages - 1} onClick={() => goPage(page + 1)} className="rounded-lg px-3 py-1.5 text-sm font-semibold disabled:opacity-40" style={{ border: `1px solid ${K.line}`, color: K.ink }}>
                    {t('Siguiente', 'Next')}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className={isMobile && mobileView === 'list' ? 'hidden' : 'block min-w-0'}>
            <div ref={mapWrapRef} className="overflow-hidden rounded-2xl"
              style={{ border: `1px solid ${K.line}`, height: isMobile ? '70vh' : '100%', background: K.surface }}>
              <ServiciosMap
                tiendas={mapData?.tiendas ?? []}
                onZonaClick={irAZona}
                onZonaHover={prefetchZona}
                barrio={barrio}
                barrios={barrios}
                activeId={activeId}
                onPinHover={setActiveId}
                selected={selected}
                onSelect={selectFromMap}
                visible={!isMobile || mobileView === 'map'}
              />
            </div>
          </div>
        </div>

        {/* ── Bloque inferior ── */}
        <div className="mt-16 grid gap-6 border-t pt-10 sm:grid-cols-2" style={{ borderColor: K.line }}>
          <div>
            <h2 className="text-lg font-bold" style={{ fontFamily: K.serif, color: K.ink }}>{t('Antes de contratar', 'Before you hire')}</h2>
            <ul className="mt-2 space-y-1.5 text-[13px] leading-relaxed" style={{ color: K.muted }}>
              <li>• {t('Pide la cotización por escrito (WhatsApp sirve) antes de que empiecen.', 'Get the quote in writing (WhatsApp works) before work starts.')}</li>
              <li>• {t('Compara al menos dos opciones; contactarlos es gratis.', 'Compare at least two options; contacting them is free.')}</li>
              <li>• {t('Si es un arriendo, guarda fotos del antes y el después.', "If it's a rental, keep before-and-after photos.")}</li>
              <li>• {t('Para cambios de guardas entre inquilinos, pide factura.', 'For lock changes between tenants, ask for an invoice.')}</li>
            </ul>
          </div>
          <div className="flex flex-col justify-center rounded-2xl p-6" style={{ background: K.tealLight, border: `1px solid ${K.teal}` }}>
            <h2 className="text-center text-lg font-bold" style={{ fontFamily: K.serif, color: K.ink }}>{t('¿Ofreces un servicio para hogares?', 'Do you offer home services?')}</h2>
            <p className="mx-auto mt-1 max-w-xs text-center text-sm" style={{ color: K.muted }}>
              {t('Aparece ante propietarios y agentes de tu zona que necesitan arreglos.', 'Get in front of owners and agents in your area who need repairs.')}
            </p>
            <div className="mx-auto mt-4 flex flex-wrap items-center justify-center gap-2.5">
              <a href="/negocios/crear" className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white transition hover:opacity-90" style={{ background: K.tealDeep }}>
                {t('Registrar mi servicio', 'List my service')} <ArrowRight className="h-4 w-4" />
              </a>
              <a href="/negocios/unirse#planes" className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition hover:opacity-80" style={{ background: '#fff', color: K.tealDeep, border: `1px solid ${K.teal}` }}>
                {t('Destacar mi servicio', 'Feature my service')}
              </a>
            </div>
          </div>
        </div>
      </div>

      {/* Toggle Lista ⟷ Mapa — solo móvil */}
      {isMobile && (
        <button
          onClick={() => setMobileView(v => (v === 'list' ? 'map' : 'list'))}
          className="fixed bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold text-white"
          style={{ background: K.ink, boxShadow: '0 4px 16px rgba(0,0,0,.3)' }}
        >
          {mobileView === 'list'
            ? (<><MapIcon size={16} /> {t('Mapa', 'Map')}</>)
            : (<><List size={16} /> {t('Lista', 'List')}</>)}
        </button>
      )}
    </>
  )
}
