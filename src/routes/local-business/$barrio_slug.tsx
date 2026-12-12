import { Name, useT, useLang } from "@/lib/i18n";
import { createFileRoute, Link } from '@tanstack/react-router'
import { useState, useRef, useEffect } from 'react'
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import { ComunidadLayout } from '@/components/comunidad/ComunidadLayout'
import { useBarrio, type Barrio } from '@/components/comunidad/BarrioContext'
import { ServiceCard } from '@/components/comunidad/BusinessCard'
import { useTiendas, type TiendaData } from '@/hooks/useTiendas'
import { SERVICIOS_PROPIETARIO, SERVICIOS_PROPIETARIO_MAP } from '@/lib/categorias_comunidad'
import { ComunaSelect } from '@/components/comunidad/ComunaSelect'
import { MAPBOX_TOKEN } from '@/lib/mapboxToken'
import { buildNegocioPopupContent } from '@/lib/negocioPopup'
import { useIsMobile } from '@/hooks/use-mobile'
import { ArrowRight, ChevronRight, List, Map as MapIcon, Star, Store, WhatsappLogo, X } from "@/lib/icons"
import { K } from "@/design/tokens";

export const Route = createFileRoute('/local-business/$barrio_slug')({
  component: LocalBusinessRoot,
  head: ({ params }) => ({
    meta: [{ title: `Servicios para tu inmueble en ${params.barrio_slug.replace(/-/g, ' ')} · Medellín Social` }],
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

// ── Mapa ──────────────────────────────────────────────────────────────────────
// Muestra exactamente los mismos resultados que la lista (zona + filtros), sobre
// una base clara. Zonas: solo contorno; la zona activa resaltada en azul. Pines:
// color del servicio, agrupados en clusters blancos con conteo al alejar.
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

function extendBounds(bounds: mapboxgl.LngLatBounds, geom: GeoJSON.Geometry) {
  const rings = geom.type === 'Polygon' ? geom.coordinates : geom.type === 'MultiPolygon' ? geom.coordinates.flat() : []
  rings.forEach(ring => ring.forEach(pos => bounds.extend(pos as [number, number])))
}

const PIN_COLOR: mapboxgl.Expression = [
  'match', ['get', 'categoria'],
  ...SERVICIOS_PROPIETARIO.flatMap(s => [s.key, s.color]),
  K.tealDeep,
] as unknown as mapboxgl.Expression

function ServiciosMap({ tiendas, barrio, barrios, activeId, onPinHover, visible }: {
  tiendas: TiendaData[]
  barrio: Barrio
  barrios: Barrio[]
  activeId: number | null
  onPinHover: (id: number | null) => void
  visible: boolean
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef       = useRef<mapboxgl.Map | null>(null)
  const zonaBoundsRef = useRef<mapboxgl.LngLatBounds | null>(null)
  const prevActiveRef = useRef<number | null>(null)
  const [ready, setReady] = useState(false)
  const { lang } = useLang()

  // Zona activa de la página → resalta su polígono (Medellín por slug de comuna,
  // municipios por nombre). "todos" = sin zona activa.
  const isActiveZona = (p: GeoJSON.GeoJsonProperties) => {
    if (barrio.slug === 'todos') return false
    if (barrio.municipio_nombre) return String(p?.municipio ?? '').toUpperCase() === barrio.municipio_nombre.toUpperCase()
    return CD_COMUNA_SLUG[p?.cd_comuna as number] === barrio.slug
  }

  useEffect(() => {
    if (!containerRef.current) return
    mapboxgl.accessToken = MAPBOX_TOKEN
    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: 'mapbox://styles/mapbox/light-v11',
      center: [-75.5812, 6.2442],
      zoom: 11,
      minZoom: 9.3,
      attributionControl: false,
    })
    mapRef.current = map
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right')

    map.on('load', async () => {
      // Base limpia: sin POIs ni íconos — solo calles principales como referencia.
      map.getStyle().layers.forEach((layer) => {
        if (layer.type !== 'symbol') return
        const id = layer.id.toLowerCase()
        if (id.includes('poi') || id.includes('transit') || id.includes('airport')) {
          map.setLayoutProperty(layer.id, 'visibility', 'none')
        }
      })

      const fcs = await Promise.all(ZONAS_GEOJSON.map(f => fetch(f).then(r => r.json()).catch(() => EMPTY_FC))) as GeoJSON.FeatureCollection[]
      const features = fcs.flatMap(fc => fc.features ?? []).map(f => ({
        ...f, properties: { ...f.properties, activa: isActiveZona(f.properties) },
      }))

      map.addSource('zonas', { type: 'geojson', data: { type: 'FeatureCollection', features }, generateId: true })
      map.addLayer({
        id: 'zonas-fill', type: 'fill', source: 'zonas',
        paint: {
          'fill-color': K.azul,
          'fill-opacity': ['case',
            ['get', 'activa'], 0.07,
            ['boolean', ['feature-state', 'hover'], false], 0.05,
            0],
        },
      })
      map.addLayer({
        id: 'zonas-line', type: 'line', source: 'zonas',
        paint: {
          'line-color': K.azul,
          'line-opacity': ['case', ['get', 'activa'], 0.85, 0.22],
          'line-width': ['case', ['get', 'activa'], 2, 1],
        },
      })

      // Pines con clusters
      map.addSource('servicios', {
        type: 'geojson', data: EMPTY_FC,
        cluster: true, clusterRadius: 42, clusterMaxZoom: 14,
      })
      map.addLayer({
        id: 'servicios-cluster', type: 'circle', source: 'servicios', filter: ['has', 'point_count'],
        paint: {
          'circle-color': '#FFFFFF',
          'circle-radius': ['step', ['get', 'point_count'], 15, 10, 19, 50, 24],
          'circle-stroke-width': 1.5,
          'circle-stroke-color': K.ink,
        },
      })
      map.addLayer({
        id: 'servicios-cluster-count', type: 'symbol', source: 'servicios', filter: ['has', 'point_count'],
        layout: {
          'text-field': ['get', 'point_count_abbreviated'],
          'text-size': 12,
          'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'],
        },
        paint: { 'text-color': K.ink },
      })
      map.addLayer({
        id: 'servicios-halo', type: 'circle', source: 'servicios', filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': PIN_COLOR,
          'circle-radius': ['case', ['boolean', ['feature-state', 'hover'], false], 16, 0],
          'circle-opacity': 0.18,
        },
      })
      map.addLayer({
        id: 'servicios-pin', type: 'circle', source: 'servicios', filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': PIN_COLOR,
          'circle-radius': ['case', ['boolean', ['feature-state', 'hover'], false], 8, 6],
          'circle-stroke-width': 2,
          'circle-stroke-color': '#FFFFFF',
        },
      })

      // Interacción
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
        if (id != null) onPinHover(Number(id))
        map.getCanvas().style.cursor = 'pointer'
      })
      map.on('mouseleave', 'servicios-pin', () => { onPinHover(null); map.getCanvas().style.cursor = '' })
      map.on('mouseenter', 'servicios-cluster', () => { map.getCanvas().style.cursor = 'pointer' })
      map.on('mouseleave', 'servicios-cluster', () => { map.getCanvas().style.cursor = '' })
      map.on('click', 'servicios-pin', (e) => {
        const p = e.features?.[0]?.properties
        if (!p) return
        // Popup armado con DOM: nombre/dirección/website son editables por el dueño.
        new mapboxgl.Popup({ offset: 12, closeButton: true, maxWidth: 'min(240px, 78vw)' })
          .setLngLat(e.lngLat)
          .setDOMContent(buildNegocioPopupContent(p, K))
          .addTo(map)
      })

      // Hover sobre otra zona + click → navega a esa zona (actualiza lista y filtros).
      let hoverZona: number | string | undefined
      map.on('mousemove', 'zonas-fill', (e) => {
        if (map.queryRenderedFeatures(e.point, { layers: ['servicios-pin', 'servicios-cluster'] }).length) return
        const f = e.features?.[0]
        if (!f || f.properties?.activa) return
        if (hoverZona !== undefined) map.setFeatureState({ source: 'zonas', id: hoverZona }, { hover: false })
        hoverZona = f.id as number
        map.setFeatureState({ source: 'zonas', id: hoverZona }, { hover: true })
        map.getCanvas().style.cursor = 'pointer'
      })
      map.on('mouseleave', 'zonas-fill', () => {
        if (hoverZona !== undefined) map.setFeatureState({ source: 'zonas', id: hoverZona }, { hover: false })
        hoverZona = undefined
        map.getCanvas().style.cursor = ''
      })
      map.on('click', 'zonas-fill', (e) => {
        if (map.queryRenderedFeatures(e.point, { layers: ['servicios-pin', 'servicios-cluster'] }).length) return
        const f = e.features?.[0]
        if (!f || f.properties?.activa) return
        const slug = slugForZona(f.properties, barrios)
        if (slug && slug !== barrio.slug) window.location.href = `/local-business/${slug}`
      })

      // Encuadre inicial: zona activa, o todo el valle.
      const bounds = new mapboxgl.LngLatBounds()
      const activas = features.filter(f => f.properties.activa)
      ;(activas.length ? activas : features).forEach(f => extendBounds(bounds, f.geometry))
      if (!bounds.isEmpty()) {
        zonaBoundsRef.current = bounds
        map.fitBounds(bounds, { padding: 32, duration: 0 })
      }
      setReady(true)
    })

    return () => { map.remove(); mapRef.current = null }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Pines = resultados actuales (lista + filtros).
  useEffect(() => {
    const map = mapRef.current
    const src = map?.getSource('servicios') as mapboxgl.GeoJSONSource | undefined
    if (!map || !src) return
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

  // El contenedor puede montarse oculto (toggle Lista/Mapa en móvil) → re-medir al mostrarse.
  useEffect(() => {
    if (!visible) return
    const raf = requestAnimationFrame(() => mapRef.current?.resize())
    return () => cancelAnimationFrame(raf)
  }, [visible])

  return <div ref={containerRef} className="h-full w-full" />
}

// ── UI ────────────────────────────────────────────────────────────────────────

function ToggleChip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={on}
      className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-semibold transition"
      style={on ? { background: K.tealDeep, color: '#FFFFFF', border: `1px solid ${K.tealDeep}` } : { background: '#FFFFFF', color: K.ink, border: `1px solid ${K.line}` }}>
      {children}
    </button>
  )
}

function CardSkeleton() {
  return (
    <div className="flex animate-pulse gap-4 rounded-2xl p-4" style={{ background: '#FFFFFF', border: `1px solid ${K.line}` }}>
      <div className="h-16 w-16 shrink-0 rounded-xl" style={{ background: K.surface }} />
      <div className="flex-1 space-y-2">
        <div className="h-4 w-48 rounded" style={{ background: K.line }} />
        <div className="h-3 w-32 rounded" style={{ background: K.line }} />
        <div className="h-8 w-56 rounded-xl" style={{ background: K.surface }} />
      </div>
    </div>
  )
}

const PAGE_SIZE = 20

function ServiciosPage() {
  const { barrio, barrios } = useBarrio()
  const { lang } = useLang()
  const t = useT()
  const isMobile = useIsMobile()

  const [mobileView,  setMobileView]  = useState<'list' | 'map'>('list')
  const [categoria,   setCategoria]   = useState<string | undefined>(undefined)
  const [soloTop,     setSoloTop]     = useState(false)
  const [conWhatsapp, setConWhatsapp] = useState(false)
  const [page,        setPage]        = useState(0)
  const [activeId,    setActiveId]    = useState<number | null>(null)

  useEffect(() => { setPage(0) }, [barrio.slug])

  const anyFilter = !!categoria || soloTop || conWhatsapp
  const clearAll  = () => { setCategoria(undefined); setSoloTop(false); setConWhatsapp(false); setPage(0) }

  const scope = { barrio_id: barrio.barrio_id ?? undefined, municipio_nombre: barrio.municipio_nombre }
  const filters = {
    ...scope,
    categoria,
    rating_min:   soloTop ? 4.5 : undefined,
    con_whatsapp: conWhatsapp || undefined,
  }

  const { data, isLoading, isError, refetch } = useTiendas({ ...filters, limit: PAGE_SIZE, offset: page * PAGE_SIZE })
  const { data: mapData } = useTiendas({ ...filters, limit: 500, offset: 0 })
  const { data: featuredData } = useTiendas({ ...scope, destacado: true, limit: 6, offset: 0 })

  const tiendas  = data?.tiendas ?? []
  const total    = data?.total ?? 0
  const pages    = Math.ceil(total / PAGE_SIZE)
  const featured = featuredData?.tiendas ?? []
  const hasArea  = !!(barrio.barrio_id || barrio.municipio_nombre)
  const zona     = barrio.nombre
  const svcActivo = categoria ? SERVICIOS_PROPIETARIO_MAP[categoria] : undefined
  const svcLabel = (key: string) => {
    const s = SERVICIOS_PROPIETARIO_MAP[key]
    return s ? (lang === 'en' ? s.labelEn : s.label) : key
  }

  const desde = total === 0 ? 0 : page * PAGE_SIZE + 1
  const hasta = Math.min(total, (page + 1) * PAGE_SIZE)
  const goPage = (p: number) => { setPage(p); window.scrollTo({ top: 0, behavior: 'smooth' }) }

  return (
    <div className="mx-auto max-w-6xl px-4 pb-20 pt-6">
      {/* Breadcrumb */}
      <nav aria-label={t('Ruta', 'Breadcrumb')} className="flex flex-wrap items-center gap-1 text-xs" style={{ color: K.muted }}>
        <Link to="/" className="hover:opacity-70">{t('Inicio', 'Home')}</Link> <ChevronRight className="h-3 w-3" />
        <span>{t('Servicios', 'Services')}</span> <ChevronRight className="h-3 w-3" />
        <span style={{ color: K.ink }}><Name>{zona}</Name></span>
      </nav>

      {/* H1 + zona */}
      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight" style={{ fontFamily: K.serif, color: K.ink }}>
            {t('Servicios para tu inmueble', 'Services for your property')}
          </h1>
          <p className="mt-1 max-w-xl text-sm" style={{ color: K.muted }}>
            {t(
              'Plomeros, electricistas, cerrajeros y mudanzas cerca de tu propiedad. Escríbeles directo, sin intermediarios.',
              'Plumbers, electricians, locksmiths and movers near your property. Contact them directly.',
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: K.muted }}>{t('Zona', 'Area')}</span>
          <ComunaSelect section="local-business" />
        </div>
      </div>

      {/* Tipos de servicio */}
      <div role="tablist" aria-label={t('Tipo de servicio', 'Service type')} className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {SERVICIOS_PROPIETARIO.map(s => {
          const on = categoria === s.key
          const Icon = s.icon
          return (
            <button key={s.key} role="tab" aria-selected={on}
              onClick={() => { setCategoria(on ? undefined : s.key); setPage(0) }}
              className="flex items-center gap-3 rounded-2xl p-3 text-left transition hover:shadow-sm"
              style={{ background: on ? `${s.color}12` : '#FFFFFF', border: `1px solid ${on ? s.color : K.line}` }}>
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={{ background: `${s.color}14` }}>
                <Icon className="h-5 w-5" style={{ color: s.color }} />
              </span>
              <span className="min-w-0">
                <span className="line-clamp-2 block text-[13px] font-bold leading-tight sm:truncate" style={{ color: K.ink }}>{lang === 'en' ? s.labelEn : s.label}</span>
                <span className="hidden truncate text-[11px] leading-tight sm:block" style={{ color: K.muted }}>{lang === 'en' ? s.descEn : s.desc}</span>
              </span>
            </button>
          )
        })}
      </div>

      {/* Conteo + filtros rápidos */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <p className="w-full text-sm sm:mr-auto sm:w-auto" style={{ color: K.muted }}>
          {isLoading ? t('Buscando…', 'Searching…') : (
            <>
              <strong style={{ color: K.ink }}>{total.toLocaleString()}</strong>{' '}
              {svcActivo ? svcLabel(svcActivo.key).toLowerCase() : t('servicios', 'services')}{' '}
              {t('en', 'in')} <Name>{zona}</Name>
            </>
          )}
        </p>
        <ToggleChip on={conWhatsapp} onClick={() => { setConWhatsapp(v => !v); setPage(0) }}>
          <WhatsappLogo className="h-4 w-4" /> {t('Con WhatsApp', 'Has WhatsApp')}
        </ToggleChip>
        <ToggleChip on={soloTop} onClick={() => { setSoloTop(v => !v); setPage(0) }}>
          <Star className="h-4 w-4" /> {t('4.5+ estrellas', '4.5+ stars')}
        </ToggleChip>
        {anyFilter && (
          <button onClick={clearAll} className="inline-flex items-center gap-1 px-1 text-[13px] font-semibold underline" style={{ color: K.muted }}>
            <X className="h-3.5 w-3.5" /> {t('Limpiar', 'Clear')}
          </button>
        )}
      </div>

      {/* Destacados (patrocinados) */}
      {featured.length > 0 && !anyFilter && page === 0 && (
        <section className="mt-6">
          <div className="mb-2 flex items-center gap-2">
            <h2 className="text-lg font-bold" style={{ fontFamily: K.serif, color: K.ink }}>{t('Destacados en tu zona', 'Featured in your area')}</h2>
            <span className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide" style={{ background: '#FFF6DC', color: '#8A6D1D', border: '1px solid #F0DFA0' }}>
              {t('Patrocinado', 'Sponsored')}
            </span>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {featured.slice(0, 4).map(neg => (
              <ServiceCard key={neg.id} tienda={neg} active={activeId === neg.id} onHover={setActiveId} />
            ))}
          </div>
        </section>
      )}

      {/* Lista + mapa */}
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className={isMobile && mobileView === 'map' ? 'hidden' : 'flex min-w-0 flex-col gap-3'} aria-busy={isLoading}>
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
              {anyFilter && (
                <button onClick={clearAll} className="mt-4 rounded-xl px-5 py-2.5 text-sm font-semibold text-white" style={{ background: K.tealDeep }}>
                  {t('Limpiar filtros', 'Clear filters')}
                </button>
              )}
            </div>
          )}

          {!isLoading && tiendas.map(neg => (
            <ServiceCard key={neg.id} tienda={neg} active={activeId === neg.id} onHover={setActiveId} />
          ))}

          {pages > 1 && (
            <div className="mt-2 flex items-center justify-between gap-3">
              <span className="text-xs" style={{ color: K.muted }}>{t('Mostrando', 'Showing')} {desde}–{hasta} {t('de', 'of')} {total.toLocaleString()}</span>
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

        <div className={isMobile && mobileView === 'list' ? 'hidden' : 'block'}>
          <div className="overflow-hidden rounded-2xl lg:sticky lg:top-20"
            style={{ border: `1px solid ${K.line}`, height: isMobile ? '70vh' : 'calc(100vh - 7rem)', background: K.surface }}>
            <ServiciosMap
              key={barrio.slug}
              tiendas={mapData?.tiendas ?? []}
              barrio={barrio}
              barrios={barrios}
              activeId={activeId}
              onPinHover={setActiveId}
              visible={!isMobile || mobileView === 'map'}
            />
          </div>
        </div>
      </div>

      {/* Bloque inferior */}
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
          <a href="/negocios/crear" className="mx-auto mt-4 inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white transition hover:opacity-90" style={{ background: K.tealDeep }}>
            {t('Registrar mi servicio', 'List my service')} <ArrowRight className="h-4 w-4" />
          </a>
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
    </div>
  )
}
