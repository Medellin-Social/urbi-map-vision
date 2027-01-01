import { RealtorUpsell } from "@/components/agentes/RealtorUpsell";
import { BusinessCta } from "@/components/ventas/ProductCta";
import { AutoTranslate, Name, useT, useLang } from "@/lib/i18n";
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { ComunidadLayout } from '@/components/comunidad/ComunidadLayout'
import { BARRIOS } from '@/components/comunidad/BarrioContext'
import { EventCardFeatured, EventCardMini } from '@/components/comunidad/EventCard'
import { Carousel as UiCarousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from '@/components/ui/carousel'
import { useIsMobile } from '@/hooks/use-mobile'
import { useRolCuenta } from '@/hooks/useRolCuenta'
import { observeImpression } from '@/lib/impressions'
import { useDatosBarrio, zonaQS, type Embajador, type Historia, type RealtorCard } from '@/hooks/useDatosBarrio'
import { usePriceFormat } from '@/hooks/usePriceFormat'
import { API_BASE_URL } from '@/config/api'
import { formatDate } from '@/lib/format'
import { seo, placeLd } from '@/lib/seo'
import { safeHref } from '@/lib/utils'
import { BotonSeguir, Reels } from "@/components/descubre/Piezas";
import { K } from "@/design/tokens";
import { categoriaNegocioLabel } from "@/lib/categorias_comunidad";
import { useBlogFeatures } from '@/hooks/useBlogFeatures'
import { BlogFeatureCard } from '@/components/comunidad/BlogFeatureCard'

// Página de barrio (Ken, calls 23-oct y 15-dic). Una sola plantilla para las 16 comunas y
// los municipios del Valle. Orden: hero a todo el ancho (reseña, embajador, eventos que se
// deslizan, cinta de anclas) → eventos → vivir aquí (agentes, otros profesionales, listings)
// → ofertas del barrio → lo último (slider) → todos los negocios.

export const Route = createFileRoute('/barrio/$slug')({
  component: BarrioRoot,
  head: ({ params }) => {
    const b = BARRIOS.find((x) => x.slug === params.slug)
    const nombre = b?.nombre ?? params.slug.replace(/-/g, ' ')
    const base = seo({
      title: `${nombre} · Medellín Social`,
      description: `Eventos, propiedades, negocios y la gente de ${nombre}.`,
      path: `/barrio/${params.slug}`,
    })
    return b ? { ...base, scripts: [placeLd(nombre, `/barrio/${params.slug}`, b.lat, b.lon)] } : base
  },
})

function BarrioRoot() {
  const { slug } = Route.useParams()
  return (
    <ComunidadLayout initialSlug={slug}>
      <BarrioPage key={slug} slug={slug} />
    </ComunidadLayout>
  )
}

// ── Datos de la página: hooks/useDatosBarrio (compartido con la precarga de la home) ──

// ── Piezas de layout ────────────────────────────────────────────────────────

/** Carrusel horizontal (Embla, components/ui/carousel); flechas solo en desktop. */
function Carousel({ children, label }: { children: ReactNode; label: string }) {
  const isMobile = useIsMobile()
  return (
    <UiCarousel opts={{ align: 'start', dragFree: true }} aria-label={label}>
      <CarouselContent className="-ml-4">{children}</CarouselContent>
      {!isMobile && (<><CarouselPrevious className="-left-4" /><CarouselNext className="-right-4" /></>)}
    </UiCarousel>
  )
}

function Slide({ children, width = 260 }: { children: ReactNode; width?: number }) {
  return <CarouselItem className="pl-4" style={{ flexBasis: width + 16 }}>{children}</CarouselItem>
}

/** Rótulo chico en mayúsculas sobre títulos y tarjetas. */
const cardBody = { padding: '10px 12px 12px' }

const kicker = (color: string, size = 11) => ({
  fontSize: size, fontWeight: 800, letterSpacing: '.13em', textTransform: 'uppercase' as const, color,
})

function Section({ id, kicker: kickerText, title, children, tone = 'paper', action }: {
  id: string; kicker: string; title: string; children: ReactNode; tone?: 'paper' | 'surface'; action?: ReactNode
}) {
  const isMobile = useIsMobile()
  return (
    <section id={id} style={{ background: tone === 'surface' ? K.surface : 'transparent', borderTop: `1px solid ${K.line}`, padding: isMobile ? '32px 16px' : '56px 26px' }}>
      <div style={{ maxWidth: 1200, margin: '0 auto' }}>
        <div className="ms-sechead" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', marginBottom: 22, borderTop: `3px solid ${K.ink}`, paddingTop: 14 }}>
          <div>
            <div style={{ ...kicker(K.rojo), marginBottom: 6 }}>{kickerText}</div>
            <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(1.5rem, 4vw, 2.2rem)', letterSpacing: '-.5px', color: K.ink, margin: 0, lineHeight: 1.05 }}>{title}</h2>
          </div>
          {action}
        </div>
        {children}
      </div>
    </section>
  )
}

const pill = (bg: string, fg: string) => ({
  display: 'inline-block', background: bg, color: fg, fontWeight: 800, fontSize: '.85rem',
  padding: '11px 20px', borderRadius: 999, textDecoration: 'none', whiteSpace: 'nowrap' as const, border: 'none', cursor: 'pointer',
})

/** Historia: enlace si tiene URL válida; si no, bloque sin enlace (nada de href="#"). */
function StoryLink({ href, style, children }: { href: string | null | undefined; style: CSSProperties; children: ReactNode }) {
  return href
    ? <a href={href} target="_blank" rel="noopener noreferrer" style={style}>{children}</a>
    : <div style={style}>{children}</div>
}

function Empty({ children }: { children: ReactNode }) {
  return <p style={{ color: K.muted, fontSize: '.92rem', margin: 0, padding: '18px 0' }}>{children}</p>
}

function ImgBox({ src, alt, height, fallback, round = false, bg = `linear-gradient(135deg, ${K.azul}, ${K.tealDeep})` }: {
  src: string | null | undefined; alt: string; height: number; fallback: string; round?: boolean; bg?: string
}) {
  const [broken, setBroken] = useState(false)
  return (
    <div style={{
      height, flexShrink: 0, overflow: 'hidden', background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center',
      ...(round ? { width: height, borderRadius: '50%', fontSize: height * 0.4 } : { borderRadius: 12, fontSize: 34 }),
    }}>
      {src && !broken
        ? <img src={src} alt={alt} loading="lazy" onError={() => setBroken(true)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        : <span aria-hidden>{fallback}</span>}
    </div>
  )
}

// ── Página ──────────────────────────────────────────────────────────────────

function BarrioPage({ slug }: { slug: string }) {
  const t = useT()
  const rol = useRolCuenta()
  const { lang } = useLang()
  const isMobile = useIsMobile()
  const { formatPrice } = usePriceFormat()
  const b = BARRIOS.find((x) => x.slug === slug && x.slug !== 'todos')

  const cd = b?.cd_comuna ?? null
  // Artículo editorial de la comuna (blog de GHL): el post lleva el slug del barrio como tag.
  const { data: features = [] } = useBlogFeatures(3, cd != null ? slug : undefined)

  // Buscador de eventos: la fecha filtra en el servidor, el texto en vivo.
  const [q, setQ] = useState('')
  const [desde, setDesde] = useState('')

  const datos = useDatosBarrio(b, desde)
  const page = datos.page.data
  const eventos = datos.eventos.data ?? []
  const deals = datos.deals.data ?? []
  const negocios = datos.negocios.data ?? []
  const noticias = datos.noticias.data ?? []
  // Primero lo que alguien destacó (de este barrio, de su comuna o de toda la ciudad). Si no hay nada destacado:
  // inmuebles de agentes preferentes de la comuna → del barrio → al azar. El título y la etiqueta dicen cuál es.
  const listings = page?.listings_destacados ?? []
  const listingsOrigen = page?.listings_origen ?? 'ninguno'
  const listingsTitulo = listingsOrigen === 'destacados' ? t('Propiedades destacadas', 'Featured listings')
    : listingsOrigen === 'aleatorio' ? t('Propiedades en la zona', 'Listings in the area')
    : t('Propiedades de agentes preferentes', 'Listings from preferred agents')

  const eventosOrden = useMemo(() => {
    const ql = q.trim().toLowerCase()
    return ql ? eventos.filter((e) => e.titulo.toLowerCase().includes(ql) || (e.organizador ?? '').toLowerCase().includes(ql)) : eventos
  }, [eventos, q])
  const eventoDestacado = eventosOrden.find((e) => e.destacado) ?? eventosOrden[0]
  const otrosEventos = eventosOrden.filter((e) => e !== eventoDestacado)

  const historias = page?.historias ?? []
  const emb = page?.embajador ?? null
  const historiaClave = (emb?.post_id && historias.find((h) => h.id === emb.post_id)) || historias.find((h) => h.destacado) || historias[0]
  const realtors = page?.realtors ?? []

  // Categorías de negocios presentes, para el filtro "por categoría".
  const [cat, setCat] = useState<string | null>(null)
  const [verTodas, setVerTodas] = useState(false)
  const navigate = useNavigate()
  const otrosBarrios = useMemo(() => BARRIOS.filter((x) => x.slug !== 'todos' && (!x.oculto || x.slug === slug)), [slug])
  const [verNegocios, setVerNegocios] = useState(false)
  // MI BARRIO del menú: recuerda el último barrio abierto en este dispositivo.
  useEffect(() => { if (b) { try { localStorage.setItem('ms_mi_barrio', b.slug) } catch { /* sin storage */ } } }, [b])
  const categorias = useMemo(() => [...new Set(negocios.map((n) => n.categoria))], [negocios])
  const negociosFiltrados = cat ? negocios.filter((n) => n.categoria === cat) : negocios

  if (!b) {
    return (
      <div style={{ maxWidth: 800, margin: '80px auto', padding: '0 16px', textAlign: 'center' }}>
        <h1 style={{ fontFamily: K.serif }}>{t('Barrio no encontrado', 'Neighborhood not found')}</h1>
        <a href="/" style={{ color: K.rojo, fontWeight: 700 }}>{t('Volver al inicio', 'Back home')}</a>
      </div>
    )
  }

  const listingsHref = `/map?${zonaQS(b)}&nombre=${encodeURIComponent(b.nombre)}&zoom=12`

  // ── Hero (Ken 15-dic): ancho completo como la home, sin cajas. Título + reseña corta de la
  //    comuna, embajador chico, eventos destacados que se deslizan y una cinta de anclas. ──
  const heroFeature = cd != null ? features[0] : undefined
  const heroImg = heroFeature?.image_url || historiaClave?.imagen_url || '/hero/atardecer-valle.jpg'
  const eventosHero = [...eventos].sort((a, c) => Number(c.destacado) - Number(a.destacado)).slice(0, 8)
  const anclas: { href: string; label: string }[] = [
    { href: '#eventos', label: t('Eventos destacados', 'Featured events') },
    { href: '#real-estate', label: t(`¿Buscas vivir en ${b.nombre}?`, `Looking to live in ${b.nombre}?`) },
    { href: '#ofertas', label: t('Ofertas del barrio', 'Neighborhood deals') },
  ]
  // Historias con imagen para el slider de "Lo último" (el resto va en la lista completa).
  const historiasSlider = historias.filter((h) => h !== historiaClave || !!heroFeature)
  // Sin cd_comuna (municipios) el blog no llega filtrado por zona: no se muestra aquí.
  const featuresSlider = cd != null ? features.slice(1) : []
  const haySlider = featuresSlider.length + historiasSlider.length > 0
  const clamp = (n: number) => ({ display: '-webkit-box', WebkitLineClamp: n, WebkitBoxOrient: 'vertical' as const, overflow: 'hidden' })

  return (
    <>
      {/* ── 1. Hero a todo el ancho ── */}
      <section style={{ position: 'relative', background: K.ink, color: '#fff', overflow: 'hidden' }}>
        <img src={heroImg} alt="" aria-hidden style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
          onError={(e) => { e.currentTarget.style.display = 'none' }} />
        <div aria-hidden style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(17,20,24,.55) 0%, rgba(17,20,24,.72) 55%, rgba(17,20,24,.94) 100%)' }} />
        <div style={{ position: 'relative', maxWidth: 1200, margin: '0 auto', padding: isMobile ? '28px 16px 20px' : '64px 26px 30px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'minmax(0,1.35fr) minmax(0,1fr)', gap: isMobile ? 24 : 44, alignItems: 'end' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 8 }}>
                <div style={kicker(K.amarillo)}>{t('Tu barrio', 'Your neighborhood')}</div>
                {/* Cambiar de barrio sin volver al mapa (antes la página no tenía salida a otro barrio). */}
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '.8rem', fontWeight: 700, color: 'rgba(255,255,255,.9)' }}>
                  <span>{t('Cambiar', 'Change')}</span>
                  <select data-testid="cambiar-barrio" value={b.slug} aria-label={t('Cambiar de barrio', 'Change neighborhood')}
                    onChange={(e) => navigate({ to: '/barrio/$slug', params: { slug: e.target.value } })}
                    style={{ minHeight: 36, padding: '0 10px', borderRadius: 999, border: '1px solid rgba(255,255,255,.6)', background: 'rgba(17,20,24,.6)', color: '#fff', fontWeight: 700, fontSize: '.85rem', fontFamily: 'inherit', cursor: 'pointer' }}>
                    {/* La lista desplegable hereda el fondo oscuro del select: sin fondo propio la letra oscura no se leía. */}
                    {otrosBarrios.map((x) => <option key={x.slug} value={x.slug} style={{ background: '#fff', color: '#111418' }}>{x.nombre}</option>)}
                  </select>
                </label>
              </div>
              <h1 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(2.6rem, 8vw, 5rem)', letterSpacing: '-2px', lineHeight: .95, margin: '0 0 16px' }}>
                <Name>{b.nombre}</Name>
              </h1>
              <p style={{ fontSize: isMobile ? '1.02rem' : '1.18rem', lineHeight: 1.5, color: 'rgba(255,255,255,.92)', margin: '0 0 18px', maxWidth: 620 }}>
                {t('Acá encuentras los mejores eventos, las mejores ofertas y las historias de lo que pasa en tu barrio.',
                   "This is where you'll find the best events, the best special offers and the stories about what's happening in your neighborhood.")}
              </p>
              {heroFeature ? (
                <div data-i18n-skip lang={heroFeature.lang} style={{ borderLeft: `3px solid ${K.amarillo}`, paddingLeft: 14, maxWidth: 620 }}>
                  <div style={{ fontFamily: K.serif, fontWeight: 800, fontSize: isMobile ? '1.15rem' : '1.35rem', lineHeight: 1.2, marginBottom: 6 }}>{heroFeature.title}</div>
                  {heroFeature.description && <p style={{ ...clamp(3), color: 'rgba(255,255,255,.85)', lineHeight: 1.55, margin: '0 0 8px', fontSize: '.95rem' }}>{heroFeature.description}</p>}
                  <a href={`/blog/${heroFeature.key}`} style={{ color: K.amarillo, fontWeight: 800, textDecoration: 'none', fontSize: '.9rem' }}>
                    {heroFeature.lang === 'en' ? 'Read the story →' : 'Leer la historia →'}
                  </a>
                </div>
              ) : historiaClave ? (
                <div style={{ borderLeft: `3px solid ${K.amarillo}`, paddingLeft: 14, maxWidth: 620 }}>
                  <div style={{ fontFamily: K.serif, fontWeight: 800, fontSize: isMobile ? '1.15rem' : '1.35rem', lineHeight: 1.2, marginBottom: 6 }}><AutoTranslate text={historiaClave.titulo} /></div>
                  <p style={{ ...clamp(3), color: 'rgba(255,255,255,.85)', lineHeight: 1.55, margin: '0 0 8px', fontSize: '.95rem' }}><AutoTranslate text={historiaClave.cuerpo} /></p>
                  {safeHref(historiaClave.enlace_url) && (
                    <a href={safeHref(historiaClave.enlace_url)!} target="_blank" rel="noopener noreferrer" style={{ color: K.amarillo, fontWeight: 800, textDecoration: 'none', fontSize: '.9rem' }}>
                      {t('Leer la historia →', 'Read the story →')}
                    </a>
                  )}
                </div>
              ) : null}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 18, minWidth: 0 }}>
              {/* Embajador: chico, con su cara */}
              <aside style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                <ImgBox round src={emb?.foto_url} alt={emb?.nombre ?? ''} height={64} fallback="🙋" bg={K.amarillo} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ ...kicker(K.amarillo, 10.5), marginBottom: 3 }}>
                    {t('Conoce a tu embajador del barrio', 'Meet your neighborhood ambassador')}
                  </div>
                  {emb ? (
                    <>
                      <div style={{ fontFamily: K.serif, fontWeight: 800, fontSize: '1.15rem' }}><Name>{emb.nombre}</Name></div>
                      {safeHref(emb.video_url) && (
                        <a href={safeHref(emb.video_url)!} target="_blank" rel="noopener noreferrer" style={{ color: '#fff', fontWeight: 700, fontSize: '.84rem' }}>
                          ▶ {t(`Mira mi último video desde ${b.nombre}`, `Check out my latest video from inside ${b.nombre}`)}
                        </a>
                      )}
                    </>
                  ) : (
                    <>
                      <div style={{ fontFamily: K.serif, fontWeight: 800, fontSize: '1.02rem', marginBottom: 2 }}>{t('¿Conoces este barrio como nadie?', 'Know this neighborhood like no one else?')}</div>
                      <a href="/embajador" style={{ color: K.amarillo, fontWeight: 800, fontSize: '.84rem' }}>{t('Sé el embajador →', 'Become the ambassador →')}</a>
                    </>
                  )}
                </div>
              </aside>

              {/* Eventos destacados: se deslizan; el clic abre los eventos ya filtrados a la zona */}
              {eventosHero.length > 0 && (
                <div style={{ minWidth: 0 }}>
                  <div style={{ ...kicker('rgba(255,255,255,.8)', 10.5), marginBottom: 8 }}>{t('Eventos destacados', 'Featured events')}</div>
                  <div className="barrio-hero-eventos" style={{ display: 'flex', gap: 10, overflowX: 'auto', scrollSnapType: 'x mandatory', paddingBottom: 6 }}>
                    {eventosHero.map((e) => (
                      <a key={e.id} href={`/eventos/${b.slug}`} style={{ flex: '0 0 190px', scrollSnapAlign: 'start', textDecoration: 'none', color: '#fff', borderTop: '2px solid rgba(255,255,255,.55)', paddingTop: 8 }}>
                        <div style={{ fontSize: '.74rem', fontWeight: 800, color: K.amarillo, textTransform: 'uppercase', letterSpacing: '.06em' }}>
                          {formatDate(e.fecha_inicio, lang, { weekday: 'short', day: 'numeric', month: 'short' })}
                        </div>
                        <div style={{ ...clamp(2), fontFamily: K.serif, fontWeight: 700, fontSize: '.98rem', lineHeight: 1.25, marginTop: 3 }}><AutoTranslate text={e.titulo} /></div>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Cinta de anclas al pie del hero */}
          <nav aria-label={t('Secciones del barrio', 'Neighborhood sections')} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: isMobile ? 22 : 36, paddingTop: 18, borderTop: '1px solid rgba(255,255,255,.22)' }}>
            {anclas.map((a, i) => (
              <a key={a.href} href={a.href} style={{ ...pill(i === 0 ? K.rojo : 'rgba(255,255,255,.14)', '#fff'), border: i === 0 ? 'none' : '1px solid rgba(255,255,255,.4)' }}>{a.label} ↓</a>
            ))}
          </nav>
        </div>
      </section>

      {/* ── 2. Eventos ── */}
      <Section id="eventos" tone="surface" kicker={t('Qué pasa aquí', "What's on")} title={t(`Eventos destacados en ${b.nombre}`, `Featured events in ${b.nombre}`)}
        action={<a href="/publicar" style={pill(K.rojo, '#fff')}>{t('+ Publica tu evento', '+ List your event')}</a>}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 20 }}>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Buscar eventos…', 'Search events…')}
            aria-label={t('Buscar eventos', 'Search events')}
            style={{ flex: '1 1 220px', padding: '11px 14px', borderRadius: 10, border: `1px solid ${K.line}`, background: '#fff', fontSize: '.95rem' }} />
          <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} aria-label={t('Desde la fecha', 'From date')}
            style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${K.line}`, background: '#fff', fontSize: '.95rem' }} />
          <a href={`/eventos/${b.slug}`} style={{ ...pill('#fff', K.ink), border: `1px solid ${K.line}` }}>{t('Calendario completo', 'Full calendar')}</a>
        </div>
        {eventoDestacado ? (
          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'minmax(0,1fr) minmax(0,1.6fr)', gap: 20, alignItems: 'start' }}>
            <EventCardFeatured evento={eventoDestacado} />
            {otrosEventos.length > 0 ? (
              <Carousel label={t('Más eventos', 'More events')}>
                {otrosEventos.map((e) => <Slide key={e.id} width={220}><EventCardMini evento={e} /></Slide>)}
              </Carousel>
            ) : <Empty>{t('No hay más eventos con esos filtros.', 'No more events match those filters.')}</Empty>}
          </div>
        ) : <Empty>{t('Sin eventos próximos en este barrio todavía.', 'No upcoming events in this neighborhood yet.')}</Empty>}
      </Section>

      {/* ── 3. Vivir aquí: agentes de la zona, otros profesionales y listings destacados ── */}
      <Section id="real-estate" kicker={t('Vivir aquí', 'Live here')} title={t(`¿Buscas vivir en ${b.nombre}?`, `Looking to live in ${b.nombre}?`)}
        action={<a href={listingsHref} style={pill(K.ink, '#fff')}>{t('Ver todas en el mapa →', 'See all on the map →')}</a>}>
        <p style={{ color: K.muted, fontSize: '1rem', lineHeight: 1.55, margin: '-8px 0 12px', maxWidth: 640 }}>
          {t('Estas son las personas que te echan una mano para encontrar dónde vivir por acá.', 'Here are the people who can give you a hand finding a place to live here.')}
        </p>
        <RealtorUpsell variante="linea" publico origen="barrio" style={{ margin: '0 0 18px' }} />
        <div style={{ display: 'grid', gridTemplateColumns: isMobile || realtors.length === 0 ? '1fr' : '1fr 1fr', gap: 16, marginBottom: 16 }}>
          {(realtors.length === 0 ? [0] : [0, 1]).map((i) => {
            const r = realtors[i]
            return r ? (
              <a key={r.id} href={`/agentes?agente=${r.id}`} style={{ display: 'flex', gap: 16, alignItems: 'center', background: K.paper, border: `1px solid ${K.line}`, borderRadius: 16, padding: 16, textDecoration: 'none', color: K.ink }}>
                <ImgBox round src={r.foto_url} alt={r.nombre} height={76} fallback="🏠" bg={K.azulLight} />
                <div style={{ minWidth: 0 }}>
                  <div style={kicker(K.azul, 10.5)}>{r.tier === 'preferred' ? 'Preferred' : t('Agente inmobiliario destacado', 'Featured realtor')}</div>
                  <div style={{ fontFamily: K.serif, fontWeight: 800, fontSize: '1.15rem' }}><Name>{r.nombre}</Name></div>
                  <div style={{ fontSize: '.85rem', color: K.muted }}>
                    {r.agencia_nombre ? <Name>{r.agencia_nombre}</Name> : null}
                    {r.rating_promedio != null ? ` · ★ ${r.rating_promedio.toFixed(1)} (${r.n_resenas})` : ''}
                  </div>
                  <div style={{ fontSize: '.85rem', fontWeight: 700, color: K.rojo, marginTop: 4 }}>{t(`Conecta con ${r.nombre.split(' ')[0]} →`, `Connect with ${r.nombre.split(' ')[0]} →`)}</div>
                </div>
              </a>
            ) : (
              <a key={`slot-${i}`} href={`/planes/featured-realtor?zona_nivel=barrio&zona_codigo=${b.barrio_id}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', minHeight: 108, border: `2px dashed ${K.line}`, borderRadius: 16, padding: 16, color: K.muted, fontWeight: 700, textDecoration: 'none' }}>
                {t(`¿Eres agente inmobiliario en ${b.nombre}? Este espacio es tuyo →`, `Realtor in ${b.nombre}? This spot is yours →`)}
              </a>
            )
          })}
        </div>
        {/* Otros profesionales inmobiliarios de la zona (Ken 15-dic): prestamista, inspector, avaluador. */}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 26 }}>
          <span style={{ ...kicker(K.muted, 10.5) }}>{t('Otros profesionales inmobiliarios', 'Other real estate professionals')}</span>
          {[t('Prestamista hipotecario', 'Lender'), t('Inspector de vivienda', 'Home inspector'), t('Avaluador', 'Appraiser')].map((rol) => (
            <a key={rol} href="/negocios/unirse" style={{ border: `1px dashed ${K.line}`, borderRadius: 999, padding: '7px 14px', fontSize: '.84rem', fontWeight: 700, color: K.muted, textDecoration: 'none' }}>
              {rol} · {t('este espacio es tuyo →', 'this spot is yours →')}
            </a>
          ))}
          {negocios.length > 0 && (
            <a href="#negocios" style={{ fontSize: '.84rem', fontWeight: 800, color: K.azul, textDecoration: 'none' }}>
              {t(`Servicios para el hogar en ${b.nombre} ↓`, `Home services in ${b.nombre} ↓`)}
            </a>
          )}
        </div>
        {listings.length > 0 && <div style={{ ...kicker(K.rojo), marginBottom: 12 }}>{listingsTitulo}</div>}
        {listings.length > 0 ? (
          <Carousel label={t('Listings', 'Listings')}>
            {listings.map((l) => (
              <Slide key={l.id} width={250}>
                <a href={`/listing/${l.id}`} style={{ display: 'block', textDecoration: 'none', color: K.ink, background: K.paper, borderRadius: 14, overflow: 'hidden', border: `1px solid ${K.line}` }}>
                  <ImgBox src={l.foto_principal} alt={l.barrio_nombre ?? b.nombre} height={150} fallback="🏢" />
                  <div style={cardBody}>
                    {l.destacado_nivel ? (
                      <span style={{ display: 'inline-block', fontSize: 10, fontWeight: 800, letterSpacing: '.5px', textTransform: 'uppercase', background: K.amarillo, color: K.ink, borderRadius: 999, padding: '2px 8px', marginBottom: 6 }}>
                        {l.destacado_nivel === 'barrio' ? t('★ Destacado en el barrio', '★ Featured in the neighborhood')
                          : l.destacado_nivel === 'comuna' ? t('★ Destacado en la comuna', '★ Featured in the district')
                          : t('★ Destacado en toda la ciudad', '★ Featured citywide')}
                      </span>
                    ) : listingsOrigen === 'preferentes_comuna' || listingsOrigen === 'preferentes_barrio' ? (
                      <span style={{ display: 'inline-block', fontSize: 10, fontWeight: 800, letterSpacing: '.5px', textTransform: 'uppercase', background: K.azulLight, color: K.azul, borderRadius: 999, padding: '2px 8px', marginBottom: 6 }}>
                        {listingsOrigen === 'preferentes_comuna' ? t('Agente preferente de la comuna', 'Preferred agent of the district') : t('Agente preferente del barrio', 'Preferred agent of the neighborhood')}
                      </span>
                    ) : null}
                    <div style={{ fontFamily: K.serif, fontWeight: 800, fontSize: '1.1rem' }}>{formatPrice(l.precio_cop)}</div>
                    <div style={{ fontSize: '.82rem', color: K.muted }}>
                      {l.habitaciones != null ? `${l.habitaciones} ${t('hab', 'bd')} · ` : ''}<Name>{l.barrio_display ?? l.barrio_nombre ?? b.nombre}</Name>
                    </div>
                  </div>
                </a>
              </Slide>
            ))}
          </Carousel>
        ) : null}
      </Section>

      {b.barrio_id != null && (
        <div className="ds" style={{ paddingBottom: 36 }}>
          <div className="ds-ancho" style={{ paddingTop: 28 }} data-i18n-skip><BotonSeguir tipo="barrio" id={b.barrio_id} nombre={b.nombre} /></div>
          <Reels barrio={b.barrio_id} titulo={t(`${b.nombre} en video`, `${b.nombre} on video`)} />
        </div>
      )}

      {/* ── 4. Ofertas del barrio ── */}
      <Section id="ofertas" tone="surface" kicker={t('Para los que viven aquí', 'For the people who live here')}
        title={t('Ofertas del barrio', 'Neighborhood deals')}
        action={<a href={`/local-business/${b.slug}`} style={pill(K.teal, '#fff')}>{t('Ver ofertas especiales →', 'See special offers →')}</a>}>
        {/* Quien ya tiene cuenta ya está suscrito: no se le pide suscribirse otra vez. */}
        {rol.verSuscripcion && (
          <a href="/suscribirse" style={{ display: 'block', background: K.amarillo, color: K.ink, borderRadius: 14, padding: '14px 18px', fontWeight: 800, textDecoration: 'none', marginBottom: 18 }}>
            {t('¿Ya eres suscriptor de Medellín Social? Entra aquí y mira las ofertas de los negocios 5 estrellas →',
               "If you're a subscriber to Medellín Social, click here to find special offers from five-star rated businesses →")}
          </a>
        )}
        {deals.length > 0 ? (
          <Carousel label={t('Ofertas del barrio', 'Neighborhood deals')}>
            {deals.map((d) => (
              <Slide key={`d-${d.id}`} width={230}>
                <div
                  ref={(el) => observeImpression(el, { entity_type: 'oferta', entity_id: String(d.id), categoria: d.categoria })}
                  style={{ background: K.paper, borderRadius: 14, border: `2px solid ${K.rojo}`, overflow: 'hidden' }}
                >
                  <ImgBox src={d.foto_url} alt={d.tienda_nombre} height={120} fallback="🏷️" />
                  <div style={cardBody}>
                    <span style={{ fontSize: 10, fontWeight: 800, color: '#fff', background: K.rojo, padding: '3px 8px', borderRadius: 999 }}>{d.tipo_deal}</span>
                    <div style={{ fontWeight: 800, margin: '6px 0 2px' }}>{d.tienda_id ? <a href={`/negocio/${d.tienda_id}`} style={{ color: 'inherit' }}><Name>{d.tienda_nombre}</Name></a> : <Name>{d.tienda_nombre}</Name>}</div>
                    <div style={{ fontSize: '.84rem', color: K.muted }}>{d.descripcion}</div>
                  </div>
                </div>
              </Slide>
            ))}
          </Carousel>
        ) : null}
        <BusinessCta variante="tarjeta" origen="barrio-ofertas" zona={b.nombre} style={{ marginTop: 20 }} />
      </Section>

      {/* ── 5. Lo último del barrio: slider con imagen; "Ver todas las historias" abre la lista ── */}
      <Section id="lo-ultimo" kicker={t('Historias', 'Stories')} title={t('Lo último del barrio', 'Latest from the neighborhood')}
        action={(haySlider && (noticias.length > 0 || historias.length > 0)) ? (
          <button type="button" onClick={() => setVerTodas((v) => !v)} aria-expanded={verTodas} style={{ ...pill('#fff', K.ink), border: `1px solid ${K.line}` }}>
            {verTodas ? t('Ver menos', 'Show less') : t('Ver todas las historias →', 'See all stories →')}
          </button>
        ) : undefined}>
        {haySlider && (
          <Carousel label={t('Lo último del barrio', 'Latest from the neighborhood')}>
            {featuresSlider.map((f) => <Slide key={`f-${f.key}`} width={isMobile ? 280 : 380}><BlogFeatureCard post={f} /></Slide>)}
            {historiasSlider.map((h) => (
              <Slide key={`h-${h.id}`} width={isMobile ? 280 : 380}>
                <StoryLink href={safeHref(h.enlace_url)} style={{ textDecoration: 'none', color: K.ink, display: 'block' }}>
                  <ImgBox src={h.imagen_url} alt={h.titulo} height={isMobile ? 190 : 250} fallback="📰" />
                  <h3 style={{ fontFamily: K.serif, fontWeight: 800, fontSize: '1.15rem', lineHeight: 1.25, margin: '12px 0 4px' }}><AutoTranslate text={h.titulo} /></h3>
                  <div style={{ fontSize: '.82rem', color: K.muted }}><Name>{h.autor_nombre}</Name></div>
                </StoryLink>
              </Slide>
            ))}
          </Carousel>
        )}
        {(!haySlider || verTodas) && (
          noticias.length > 0 || historias.length > 0 ? (
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fill, minmax(260px, 1fr))', gap: '6px 28px', marginTop: haySlider ? 26 : 0 }}>
              {historias.map((h) => (
                <StoryLink key={`hl-${h.id}`} href={safeHref(h.enlace_url)} style={{ display: 'block', borderTop: `1px solid ${K.line}`, padding: '14px 0', textDecoration: 'none', color: K.ink }}>
                  <div style={{ ...kicker(K.rojo, 10), marginBottom: 6 }}><Name>{h.autor_nombre}</Name></div>
                  <h3 style={{ fontFamily: K.serif, fontWeight: 700, fontSize: '1.02rem', lineHeight: 1.3, margin: 0 }}><AutoTranslate text={h.titulo} /></h3>
                  {!safeHref(h.enlace_url) && <p style={{ color: K.muted, fontSize: '.9rem', lineHeight: 1.5, margin: '6px 0 0' }}><AutoTranslate text={h.cuerpo} /></p>}
                </StoryLink>
              ))}
              {noticias.map((n) => (
                <a key={n.id} href={n.url} target="_blank" rel="noopener noreferrer" style={{ display: 'block', borderTop: `1px solid ${K.line}`, padding: '14px 0', textDecoration: 'none', color: K.ink }}>
                  <div style={{ ...kicker(K.rojo, 10), marginBottom: 6 }}>
                    {n.fuente === 'el_colombiano' ? 'El Colombiano' : (n.fuente ?? 'Medellín')}
                    {n.fecha_publicacion ? ` · ${formatDate(n.fecha_publicacion, lang, { day: 'numeric', month: 'short' })}` : ''}
                  </div>
                  <h3 style={{ fontFamily: K.serif, fontWeight: 700, fontSize: '1.02rem', lineHeight: 1.3, margin: 0 }}>
                    <AutoTranslate text={n.titulo} />
                  </h3>
                </a>
              ))}
            </div>
          ) : <Empty>{t('Sin noticias de este barrio por ahora.', 'No news from this neighborhood right now.')}</Empty>
        )}
      </Section>

      {/* ── 6. Todos los negocios de la zona (el directorio, al pie de la página) ── */}
      <Section id="negocios" tone="surface" kicker={t('Directorio', 'Directory')} title={t(`Todos los negocios en ${b.nombre}`, `All businesses in ${b.nombre}`)}
        action={<a href={`/local-business/${b.slug}`} style={{ ...pill('#fff', K.ink), border: `1px solid ${K.line}` }}>{t('Buscar en el directorio →', 'Search the directory →')}</a>}>
        {categorias.length > 1 && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
            {[null, ...categorias].map((c) => (
              <button key={c ?? 'all'} type="button" onClick={() => setCat(c)} style={{
                padding: '7px 14px', borderRadius: 999, border: `1px solid ${cat === c ? K.ink : K.line}`,
                background: cat === c ? K.ink : '#fff', color: cat === c ? '#fff' : K.ink, fontWeight: 700, fontSize: '.82rem', cursor: 'pointer',
              }} data-i18n-skip>{c ? categoriaNegocioLabel(c, lang) : t('Todos', 'All')}</button>
            ))}
          </div>
        )}
        {negociosFiltrados.length > 0 ? (
          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, minmax(0,1fr))' : 'repeat(auto-fill, minmax(210px, 1fr))', gap: 16 }}>
            {(verNegocios ? negociosFiltrados : negociosFiltrados.slice(0, 12)).map((n) => (
              <div key={`n-${n.id}`} style={{ minWidth: 0 }}>
                <ImgBox src={n.foto_url} alt={n.nombre} height={120} fallback="⭐" />
                <div style={{ fontWeight: 800, marginTop: 8 }}><Name>{n.nombre}</Name></div>
                <div style={{ fontSize: '.84rem', color: K.muted }}>
                  {n.rating_google != null ? `★ ${n.rating_google.toFixed(1)} · ` : ''}{categoriaNegocioLabel(n.categoria, lang)}
                </div>
              </div>
            ))}
          </div>
        ) : <Empty>{t('Aún no hay negocios destacados aquí.', 'No featured businesses here yet.')}</Empty>}
        <p style={{ margin: '20px 0 0', fontSize: '.92rem', color: K.muted }}>
          {negociosFiltrados.length > 12 && !verNegocios && (
            <button type="button" onClick={() => setVerNegocios(true)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: K.azul, fontWeight: 800, fontSize: 'inherit', marginRight: 18 }}>
              {t(`Ver los ${negociosFiltrados.length} negocios →`, `See all ${negociosFiltrados.length} businesses →`)}
            </button>
          )}
        </p>
        <BusinessCta variante="linea" origen="barrio-negocios" style={{ marginTop: 10 }} />
      </Section>

    </>
  )
}
