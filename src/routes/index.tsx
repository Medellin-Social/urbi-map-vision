import { llamarA } from "@/lib/whatsapp";
import { enlaceWhatsapp } from "@/lib/descubre";
import { EscaleraAgente } from "@/components/agentes/EscaleraAgente";
import { BusinessCta } from "@/components/ventas/ProductCta";
import { AutoTranslate, Name, useT, useLang } from "@/lib/i18n";
import { useRolCuenta } from "@/hooks/useRolCuenta";
import { ctasAgente } from "@/lib/rolCuenta";
import { observeImpression } from "@/lib/impressions";
import { seo } from "@/lib/seo";
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useState, useCallback, useEffect } from 'react'
import { MapView } from '@/components/MapView'
import { ComunidadLayout } from '@/components/comunidad/ComunidadLayout'
import { BARRIOS, comunaRep, type Barrio } from '@/components/comunidad/BarrioContext'
import { PrecargarBarrio } from '@/hooks/useDatosBarrio'
import { useIsMobile } from '@/hooks/use-mobile'
import { useDeals } from '@/hooks/useDeals'
import { useDirectorio } from '@/hooks/useDirectorio'
import { useNoticias } from '@/hooks/useNoticias'
import { useEventosSemana } from '@/hooks/useEventosSemana'
import { useCiudadStats } from '@/hooks/useBarrios'
import { HomeTourModal } from '@/components/HomeTourModal'
import { safeHref } from '@/lib/utils'
import { K as TOKENS } from "@/design/tokens";
import { CATEGORIA_COLORS, CATEGORIA_EMOJI, categoriaNegocioLabel } from "@/lib/categorias_comunidad";

export const Route = createFileRoute('/')({
  component: HomePage,
  head: () => seo({ title: "Medellín Social · Tu Ciudad. Tu Barrio. Tu Historia.", description: "Eventos, negocios y cultura local en Medellín y el Valle de Aburrá.", path: "/" }),
})

const K = TOKENS;
// El home es siempre todo el valle (cada barrio tiene su propia página).
const barrio = BARRIOS.find((b) => b.slug === 'todos')!;

function SecTitle({ children, link, linkLabel }: { children: string; link?: string; linkLabel?: string }) {
  return (
    <div className="ms-sechead" style={{ marginBottom: 24, borderTop: `3px solid ${K.ink}`, paddingTop: 12 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', rowGap: 6 }}>
        <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(1.45rem, 4.5vw, 2.1rem)', letterSpacing: '-.6px', lineHeight: 1.05, color: K.ink, margin: 0 }}>
          {children}
        </h2>
        {link && (
          <a href={link} style={{ fontSize: '.76rem', fontWeight: 800, textTransform: 'uppercase', color: K.tealDeep, whiteSpace: 'nowrap', letterSpacing: '.5px', textDecoration: 'none', flexShrink: 0 }}>
            {linkLabel ?? 'Ver todo →'}
          </a>
        )}
      </div>
    </div>
  )
}

// Hero (Ken, 21-nov): titular fijo + beneficios rotando con crossfade y zoom lento.

// Slider del hero (Ken): fotos a pantalla completa, sin marco. 14-dic v3: fotos reales con gente, mezcla elegante (rooftop, Provenza, atardecer) y calle (Comuna 13, conciertos, estadio, festival), para locales y turistas. Licencias libres (Pexels / Wikimedia Commons); créditos en el pie del hero.
const HERO_SLIDES = [
  { src: '/hero/comuna13-breakdance.jpg',  pos: 'center 55%', kb: 'heroKbB', credit: 'Breakdance en la Comuna 13 · © José Luiz, CC BY-SA 4.0', href: 'https://commons.wikimedia.org/wiki/File:Dancing_crew_near_the_ball_court_-_Comuna_13_-_Medell%C3%ADn_-_Colombia_2024_(4).jpg' },
  { src: '/hero/atardecer-valle.jpg',      pos: 'center 55%', kb: 'heroKbC', credit: 'Atardecer sobre Medellín · César Gaviria / Pexels', href: 'https://www.pexels.com/photo/clouds-over-medellin-at-sunset-16637471/' },
  { src: '/hero/concierto-noche.jpg',      pos: 'center 40%', kb: 'heroKbA', credit: 'Concierto en Medellín · Adrian Camilo / Pexels', href: 'https://www.pexels.com/photo/friends-during-concert-15130393/' },
  { src: '/hero/provenza-noche.jpg',       pos: 'center 60%', kb: 'heroKbB', credit: 'Provenza de noche · © Xemenendura, CC BY-SA 4.0', href: 'https://commons.wikimedia.org/wiki/File:Provenza,_Medell%C3%ADn.jpg' },
  { src: '/hero/estadio-humo.jpg',         pos: 'center 50%', kb: 'heroKbC', credit: 'Estadio en Medellín · Jose David Cortes / Pexels', href: 'https://www.pexels.com/photo/aerial-view-of-stadium-with-blue-and-red-smoke-13830794/' },
  { src: '/hero/metrocable.jpg',           pos: 'center 42%', kb: 'heroKbB', credit: 'Metrocable · Pexels', href: 'https://www.pexels.com/photo/cable-car-in-medellin-19480422/' },
]
// soloVisitante: invita a suscribirse, así que no se le muestra a quien ya tiene cuenta.
const BENEFITS: { es: string; en: string; soloVisitante?: boolean }[] = [
  { es: 'Descubrí los eventos destacados de toda la ciudad', en: 'Discover featured events across the city' },
  { es: 'Publicá tus propios eventos y llegá al público correcto', en: 'List your own events and reach the right crowd' },
  { es: 'La búsqueda más completa de eventos e inmuebles', en: 'The most complete search for events and real estate' },
  { es: 'Encontrá dónde comprar o arrendar: todos los inmuebles en venta o arriendo', en: 'Find a place to buy or rent: every property for sale or rent' },
  { es: 'Publicá tu inmueble en venta o arriendo', en: 'List your property for sale or rent' },
  { es: 'Ofertas exclusivas por barrio, solo para suscriptores', en: 'Exclusive barrio offers, for subscribers only', soloVisitante: true },
  { es: 'Mostrá tu negocio como destacado', en: 'Showcase your business as featured' },
  { es: 'Publicá tus historias y construí tu comunidad', en: 'Publish your stories and build your community' },
]

/** Botón de "Explora tu barrio". Navega dentro de la app (sin recargar) y precarga:
 *  el código de la página (preload="intent") y sus datos al pasar el mouse / enfocar /
 *  tocar — al hacer click la página del barrio ya tiene todo en caché. */
function BarrioTile({ barrio, activo, onActivo }: { barrio: Barrio; activo: boolean; onActivo: () => void }) {
  const [precargar, setPrecargar] = useState(false)
  const on = () => { setPrecargar(true); onActivo() }
  return (
    <Link to="/barrio/$slug" params={{ slug: barrio.slug }} preload="intent" className="barrio-tile" data-slug={barrio.slug}
      onMouseEnter={on} onFocus={on} onTouchStart={on}
      aria-current={activo ? 'true' : undefined}
      style={{
        // Mismo botón del 14-dic, sin cambios de tamaño.
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
        padding: '12px 14px', borderRadius: 12, background: K.paper, border: `1px solid ${K.line}`,
        textDecoration: 'none', color: K.ink, fontWeight: 700, fontSize: '.95rem',
      }}>
      {(precargar || activo) && <PrecargarBarrio barrio={barrio} />}
      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}><Name>{barrio.nombre}</Name></span>
      <span style={{ color: K.rojo }}>→</span>
    </Link>
  )
}

/** Explora tu barrio (Ken 21-dic): vuelve el mapa con la caja de nombres al lado, pero la
 *  caja es angosta y lleva todos los nombres en UNA columna. Pasar el mouse por un nombre
 *  enciende su zona en el mapa. En celular la lista va debajo, a dos columnas. */
function BarrioLista({ barrios, activo, setActivo, isMobile }: { barrios: Barrio[]; activo: string; setActivo: (slug: string) => void; isMobile: boolean }) {
  return (
    <div role="list" className="barrio-lista" style={isMobile
      ? { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, alignContent: 'start' }
      : { display: 'flex', flexDirection: 'column', gap: 10 }}>
      {barrios.map((b) => (
        <BarrioTile key={b.slug} barrio={b} activo={b.slug === activo} onActivo={() => setActivo(b.slug)} />
      ))}
    </div>
  )
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const on = () => setReduced(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return reduced
}

function HomeHero({ isMobile }: { isMobile: boolean }) {
  const t = useT()
  const rol = useRolCuenta()
  const reduced = usePrefersReducedMotion()
  const [i, setI] = useState(0)
  const beneficios = BENEFITS.filter((x) => !(x.soloVisitante && rol.logueado))
  useEffect(() => {
    if (reduced) { setI(0); return }
    const id = window.setInterval(() => setI((n) => (n + 1) % beneficios.length), 2500)
    return () => window.clearInterval(id)
  }, [reduced, beneficios.length])
  const b = beneficios[i % beneficios.length]
  // Slider de fotos (Ken): rota cada 6 s con crossfade mientras el beneficio es de "eventos/ciudad" (img 0).
  const [slide, setSlide] = useState(0)
  useEffect(() => {
    if (reduced) return
    const id = window.setInterval(() => setSlide((n) => (n + 1) % HERO_SLIDES.length), 6000)
    return () => window.clearInterval(id)
  }, [reduced])
  const bullets = [
    { icon: '🎉', label: t('Eventos', 'Events'), href: '#eventos' },
    { icon: '🏡', label: t('Inmuebles', 'Real estate'), href: '/real-estate' },
    { icon: '🏷️', label: t('Ofertas especiales', 'Special offers'), href: '#ofertas' },
    { icon: '🤝', label: t('Comunidad', 'Community'), href: '/comunidad' },
  ]
  return (
    <section>
      <style>{`
        @keyframes heroKbA { from { transform: scale(1.04) translate3d(0,0,0) } to { transform: scale(1.16) translate3d(-2.5%,-1.5%,0) } }
        @keyframes heroKbB { from { transform: scale(1.14) translate3d(2%,0,0) } to { transform: scale(1.03) translate3d(-1%,1%,0) } }
        @keyframes heroKbC { from { transform: scale(1.04) translate3d(-2%,1%,0) } to { transform: scale(1.16) translate3d(2%,-1%,0) } }
        @keyframes heroKenBurns { from { transform: scale(1) } to { transform: scale(1.08) } }
        @keyframes heroBar { from { transform: scaleX(0) } to { transform: scaleX(1) } }
        @keyframes heroBenefitIn { from { opacity: 0; transform: translateY(12px) } to { opacity: 1; transform: none } }
        .hero-bg { transition: opacity 1.4s ease; animation: heroKenBurns 12s ease-in-out infinite alternate; filter: saturate(1.25) contrast(1.06) brightness(.92); }
        .hero-benefit { animation: heroBenefitIn .4s ease both; }
        @media (prefers-reduced-motion: reduce) { .hero-bg, .hero-benefit, .hero-bar { animation: none !important; transition: none; } }
      `}</style>
      <div style={{
        position: 'relative', width: '100%', overflow: 'hidden',
        minHeight: isMobile ? 'min(92svh, 700px)' : 'min(92vh, 860px)', display: 'flex', alignItems: 'flex-end', background: '#0b0d10',
      }}>
        {HERO_SLIDES.map((sl, k) => (
          <div key={sl.src} className="hero-bg" aria-hidden style={{
            position: 'absolute', inset: 0, opacity: k === slide ? 1 : 0,
            backgroundImage: `url('${sl.src}')`, backgroundSize: 'cover', backgroundPosition: sl.pos,
            animation: reduced ? 'none' : `${sl.kb} 9s ease-out forwards`,
          }} />
        ))}
        <div aria-hidden style={{ position: 'absolute', inset: 0, background: 'linear-gradient(90deg, rgba(8,10,14,.78) 0%, rgba(8,10,14,.35) 48%, rgba(8,10,14,0) 75%), linear-gradient(180deg, rgba(8,10,14,.35) 0%, rgba(8,10,14,0) 28%, rgba(8,10,14,0) 55%, rgba(8,10,14,.82) 100%)' }} />
        <div style={{ display: 'flex', height: 5, position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 2 }} aria-hidden>
          <div style={{ flex: 2, background: K.amarillo }} /><div style={{ flex: 1, background: K.azul }} /><div style={{ flex: 1, background: K.rojo }} />
        </div>
        <div style={{ position: 'relative', padding: isMobile ? '28px 20px 100px' : '72px max(26px, 6vw) 90px', color: '#fff', maxWidth: 940 }}>
          <h1 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(2.1rem, 6vw, 4.6rem)', lineHeight: 1, letterSpacing: '-2px', margin: '0 0 16px', textShadow: '0 4px 40px rgba(0,0,0,.45)' }}>
            {/* Ken, 14-dic: titular = el lema; secundario = "Experience Medellín, one neighborhood at a time". */}
            {t('Convertimos a los locales en turistas y a los turistas en locales.', 'Turning locals into tourists and tourists into locals.')}
          </h1>
          <p style={{ fontSize: isMobile ? '1.02rem' : '1.2rem', lineHeight: 1.5, color: 'rgba(255,255,255,.88)', margin: '0 0 18px', maxWidth: 640, fontStyle: 'italic' }}>
            {t('Vive Medellín, un barrio a la vez.', 'Experience Medellín, one neighborhood at a time.')}
          </p>
          <p aria-live="polite" style={{ minHeight: isMobile ? '3.2em' : '1.6em', margin: '0 0 20px', fontWeight: 800, fontSize: isMobile ? '1.1rem' : '1.4rem', color: K.amarillo }}>
            <span key={i} className="hero-benefit" style={{ display: 'inline-block' }}>{t(b.es, b.en)}</span>
          </p>
          <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 24px', display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {bullets.map((x) => (
              <li key={x.href}>
                <a href={x.href} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 999, background: 'rgba(255,255,255,.14)', border: '1px solid rgba(255,255,255,.3)', color: '#fff', fontWeight: 700, fontSize: '.9rem', textDecoration: 'none' }}>
                  <span aria-hidden>{x.icon}</span>{x.label}
                </a>
              </li>
            ))}
            <li>
              <a href="/para" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 36, padding: '0 6px', color: '#fff', fontSize: 14, fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: 4 }}>{t('¿Qué puedes hacer aquí?', 'What can you do here?')}</a>
            </li>
          </ul>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <a href="#explorar" data-tour="home-cta-explorar" style={{ background: K.rojo, color: '#fff', fontWeight: 800, padding: '14px 26px', borderRadius: 999, textDecoration: 'none' }}>
              {t('Explorá el mapa', 'Explore the map')}
            </a>
            {/* Cada cuenta ve solo lo suyo: quien ya tiene cuenta no ve «Suscribite»; quien ya es agente
                no ve «Soy agente», sino lo que aún puede comprar (certificarse, ser preferente). */}
            {rol.verSuscripcion && (
              <Link to="/register" data-testid="hero-suscribirse" style={{ background: 'rgba(255,255,255,.14)', border: '1px solid rgba(255,255,255,.4)', color: '#fff', fontWeight: 800, padding: '14px 26px', borderRadius: 999, textDecoration: 'none', backdropFilter: 'blur(6px)' }}>
                {t('Suscríbete gratis', 'Subscribe free')}
              </Link>
            )}
            {rol.verRegistroAgente && (
              <Link to="/agentes/programa" data-testid="hero-soy-agente" style={{ background: K.amarillo, color: K.ink, fontWeight: 800, padding: '14px 26px', borderRadius: 999, textDecoration: 'none' }}>
                {t('Soy agente inmobiliario', "I'm a real estate agent")}
              </Link>
            )}
            {ctasAgente(rol, t).map((c, k) => (
              <a key={c.id} href={c.href} data-testid={`hero-${c.id}`}
                style={k === 0
                  ? { background: K.amarillo, color: K.ink, fontWeight: 800, padding: '14px 26px', borderRadius: 999, textDecoration: 'none' }
                  : { background: 'rgba(255,255,255,.14)', border: '1px solid rgba(255,255,255,.4)', color: '#fff', fontWeight: 800, padding: '14px 26px', borderRadius: 999, textDecoration: 'none', backdropFilter: 'blur(6px)' }}>
                {c.texto}
              </a>
            ))}
          </div>
        </div>
        <div style={{ position: 'absolute', right: isMobile ? 14 : 'max(26px, 6vw)', bottom: isMobile ? 20 : 28, zIndex: 2, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 10 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            {HERO_SLIDES.map((sl, k) => (
              <button key={sl.src} aria-label={`Foto ${k + 1}`} onClick={() => setSlide(k)} style={{ width: isMobile ? 34 : 56, height: 14, border: 0, padding: 0, cursor: 'pointer', background: 'transparent', display: 'flex', alignItems: 'center' }}>
                <span style={{ display: 'block', width: '100%', height: 3, borderRadius: 3, background: 'rgba(255,255,255,.35)', overflow: 'hidden' }}>
                  <span key={k === slide ? `on-${slide}` : 'off'} className="hero-bar" style={{ display: 'block', height: '100%', background: '#fff', transformOrigin: 'left', transform: k < slide ? 'scaleX(1)' : 'scaleX(0)', animation: k === slide && !reduced ? 'heroBar 6s linear forwards' : 'none' }} />
                </span>
              </button>
            ))}
          </div>
          {HERO_SLIDES[slide].credit && (
            <a href={HERO_SLIDES[slide].href} target="_blank" rel="noopener noreferrer" style={{ fontSize: 10, color: 'rgba(255,255,255,.65)', textDecoration: 'none', maxWidth: isMobile ? 190 : 340, textAlign: 'right' }}>{HERO_SLIDES[slide].credit}</a>
          )}
        </div>
      </div>
    </section>
  )
}

function HomeContent() {
  const { lang } = useLang()
  const isMobile = useIsMobile()
  const t = useT()
  const { data: ciudad } = useCiudadStats()
  const catLabel = (cat: string) => categoriaNegocioLabel(cat, lang)

  const navigate = useNavigate()
  // Click en comuna/municipio del mapa → su página de barrio (Ken, 23-oct: el home
  // no cambia según el barrio; cada barrio tiene su propia página).
  const handleComunaClick = useCallback((cd: number | null, nombre: string) => {
    const rep = comunaRep(cd, cd == null ? nombre : null)
    if (rep) navigate({ to: '/barrio/$slug', params: { slug: rep.slug } })
  }, [navigate])
  // Explora tu barrio: el nombre activo de la fila enciende su zona en el mapa.
  const barriosExplorar = BARRIOS.filter((x) => x.slug !== 'todos' && !x.oculto)
  const [barrioActivo, setBarrioActivo] = useState(barriosExplorar[0].slug)
  const bActivo = barriosExplorar.find((x) => x.slug === barrioActivo) ?? barriosExplorar[0]


  const { data: noticias   = [], isLoading: noticiasLoading } = useNoticias(4)
  const { data: deals      = [], isLoading: dealsLoading }  = useDeals(1)
  const { data: directorio = [], isLoading: dirLoading }    = useDirectorio(1)
  // Eventos ya expanden a la comuna del barrio_id vía raw.barrios.comuna — sin cambio.
  const { data: eventosSemana = [] }                        = useEventosSemana(null, undefined, 4)

  return (
    <>
      <HomeTourModal isMobile={isMobile} />

      <HomeHero isMobile={isMobile} />

      {/* ── EXPLORA TU BARRIO — mapa a media página + lista; cada uno abre su página ── */}
      <section id="explorar" data-tour="home-explorar" style={{ padding: isMobile ? '36px 16px' : '64px 26px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <SecTitle>{t('Explora tu barrio', 'Explore your barrio')}</SecTitle>
          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'minmax(0, 588px) 280px', justifyContent: 'center', gap: 24, alignItems: 'start' }}>
            <div style={{
              position: 'relative', overflow: 'hidden', borderRadius: 16,
              // Caja vertical a media página, como el 14-dic. La columna de nombres es más alta
              // que el mapa: en escritorio el mapa acompaña el scroll (sticky).
              ...(isMobile ? {} : { position: 'sticky' as const, top: 84 }),
              height: isMobile ? '48vh' : 'min(70vh, 640px)', minHeight: isMobile ? 300 : 460,
              boxShadow: '0 8px 30px rgba(20,32,29,.12)',
            }}>
              <MapView
                mapView="zonas"
                selectedId={null}
                onSelect={() => {}}
                onComunaClick={(cd, nombre) => handleComunaClick(cd, nombre)}
                focusComuna={{ cd: bActivo.cd_comuna ?? null, municipio: bActivo.cd_comuna == null ? bActivo.municipio_nombre : undefined }}
                focusSinEncuadre
                cooperativeGestures={isMobile}
                fitValle
                pitch={0}
                bearing={0}
              />
            </div>
            <BarrioLista barrios={barriosExplorar} activo={barrioActivo} setActivo={setBarrioActivo} isMobile={isMobile} />
          </div>
          <style>{`.barrio-tile { transition: transform .12s ease, border-color .12s ease; } .barrio-tile:hover, .barrio-tile[aria-current] { transform: translateY(-1px); border-color: ${K.ink}; }`}</style>
        </div>
      </section>

      {/* ── SECCIÓN 1 — LO ÚLTIMO DEL BARRIO ─────────── */}
      <section data-tour="home-noticias" className="section-padding" style={{ padding: isMobile ? '28px 16px 20px' : '72px 26px 56px', borderBottom: `1px solid ${K.line}` }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <SecTitle link="/blog" linkLabel={t('Todas las noticias →', 'All news →')}>
            {t('Lo último del barrio', 'Latest from the Barrio')}
          </SecTitle>

          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(auto-fill, minmax(260px, 1fr))', gap: isMobile ? 10 : 16 }} className="noticias-grid">
            {noticias.length === 0 ? (
              <p style={{ color: K.muted, gridColumn: '1/-1' }}>
                {noticiasLoading
                  ? t('Cargando noticias...', 'Loading news...')
                  : t('Aún no hay noticias de este barrio. Vuelve pronto.', 'No news for this barrio yet. Check back soon.')}
              </p>
            ) : (isMobile ? noticias.slice(0, 2) : noticias).map((n, i) => (
              <a key={n.id ?? i} href={n.url} target="_blank" rel="noopener noreferrer" style={{
                display: 'block', padding: isMobile ? '12px 0 10px' : '16px 0 14px',
                borderTop: `1px solid ${K.ink}`,
                textDecoration: 'none',
              }}>
                <span style={{
                  display: 'inline-block',
                  fontFamily: K.manrope,
                  fontSize: 9, fontWeight: 700, textTransform: 'uppercase',
                  letterSpacing: '0.07em', color: K.coral,
                  background: K.coralLight,
                  padding: '2px 7px', borderRadius: 999,
                  marginBottom: 7,
                }}>
                  {n.fuente === 'el_colombiano' ? 'El Colombiano' : (n.fuente ?? 'Medellín')}
                </span>
                <h3 style={{
                  fontFamily: K.serif, fontSize: isMobile ? 13 : 16, fontWeight: 600,
                  color: K.ink, lineHeight: 1.3, margin: '0 0 6px',
                  display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                }}>
                  <AutoTranslate text={n.titulo} />
                </h3>
                {!isMobile && n.fecha_publicacion && (
                  <span style={{ fontFamily: K.manrope, fontSize: 11, color: K.muted, letterSpacing: '.2px' }}>
                    {new Date(n.fecha_publicacion).toLocaleDateString(lang === 'es' ? 'es-CO' : 'en-US', { day: 'numeric', month: 'short' })}
                  </span>
                )}
              </a>
            ))}
          </div>
        </div>
      </section>

      {/* ── QUÉ HACER ESTA SEMANA ─────────────────────── */}
      <section id="eventos" data-tour="home-eventos-semana" style={{ padding: isMobile ? '24px 16px' : '48px 26px' }}>
        <div style={{
          maxWidth: 1200, margin: '0 auto',
          background: `linear-gradient(125deg, ${K.tealDeep}, ${K.teal})`, color: '#fff',
          borderRadius: 18, padding: isMobile ? '24px 18px' : '36px',
          boxShadow: '0 18px 44px rgba(8,80,65,.25)',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12, marginBottom: 22 }}>
            <div>
              <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: isMobile ? '1.3rem' : '1.7rem', margin: 0 }}>
                {t('Qué hacer esta semana', "What's On This Week")}
              </h2>
              <p style={{ opacity: .9, fontSize: '.95rem', margin: '4px 0 0' }}>
                {t('Cada evento de tu barrio, en un solo lugar.', 'Every event in your barrio, in one place.')}
              </p>
              <a href="/descubre" data-i18n-skip style={{ display: 'inline-block', marginTop: 10, color: '#fff', fontWeight: 700, fontSize: '.95rem', textUnderlineOffset: 3 }}>
                {t('¿De visita? Descubre planes, lugares y ofertas', 'Visiting? Discover plans, places and deals')}
              </a>
            </div>
            <a href={`/eventos/${barrio.slug}`} style={{
              background: '#fff', color: K.ink, padding: '11px 22px', borderRadius: 999,
              fontWeight: 800, fontSize: '.86rem', textDecoration: 'none', whiteSpace: 'nowrap',
            }}>
              {t('Ver calendario →', 'Full Calendar →')}
            </a>
          </div>

          {eventosSemana.length === 0 ? (
            <p style={{ opacity: .9 }}>{t('Sin eventos programados esta semana.', 'No events scheduled this week.')}</p>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(auto-fill, minmax(210px, 1fr))', gap: 16 }}>
              {eventosSemana.map(evt => {
                const d = new Date(evt.fecha_inicio.replace(' ', 'T'))
                const valid = !isNaN(d.getTime())
                const day = valid ? d.toLocaleDateString(lang === 'es' ? 'es-CO' : 'en-US', { day: 'numeric' }) : '?'
                const month = valid ? d.toLocaleDateString(lang === 'es' ? 'es-CO' : 'en-US', { month: 'short' }).replace('.', '').toUpperCase() : ''
                return (
                  <a key={evt.id} href={safeHref(evt.url_externo) ?? `/eventos/${barrio.slug}`} target="_blank" rel="noopener noreferrer" style={{
                    display: 'block', minWidth: 0, background: 'rgba(255,255,255,.13)', border: '1px solid rgba(255,255,255,.22)',
                    borderRadius: 14, padding: 18, backdropFilter: 'blur(8px)', textDecoration: 'none', color: '#fff',
                  }}>
                    <div style={{ fontFamily: K.serif, fontSize: '2.1rem', fontWeight: 900, lineHeight: 1, color: K.amarillo }}>{day}</div>
                    <div style={{ fontSize: '.72rem', textTransform: 'uppercase', letterSpacing: '1.2px', opacity: .88, marginTop: 3 }}>{month}</div>
                    <h4 style={{
                      fontSize: '1.02rem', margin: '11px 0 5px', fontWeight: 700, lineHeight: 1.25, overflowWrap: 'anywhere',
                      overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' as const,
                    }}>
                      {evt.titulo}
                    </h4>
                    <div style={{ fontSize: '.82rem', opacity: .85, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{evt.barrio_nombre || evt.organizador || 'Medellín'}</div>
                  </a>
                )
              })}
            </div>
          )}
        </div>
      </section>

      {/* ── SECCIÓN 2 — HOTSPOTS & DEALS ─────────────── */}
{(dealsLoading || deals.length > 0) && (
      <section id="ofertas" data-tour="home-deals" className="section-padding" style={{ padding: '72px 26px 56px', background: K.surface, borderBottom: `1px solid ${K.line}` }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <SecTitle link={`/local-business/${barrio.slug}`} linkLabel={t('Ver todos →', 'See all →')}>
            {t('Hotspots & Deals exclusivos', 'Hotspots & Exclusive Deals')}
          </SecTitle>

          <div className="deals-grid" style={isMobile
            ? { display: 'flex', overflowX: 'auto', gap: 12, paddingBottom: 6, WebkitOverflowScrolling: 'touch' }
            : { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }
          }>
            {dealsLoading ? (
              <p style={{ color: K.muted, gridColumn: '1/-1', fontSize: 14 }}>
                {t('Cargando deals...', 'Loading deals...')}
              </p>
            ) : deals.length === 0 ? (
              <div style={{ gridColumn: '1/-1', padding: '2rem', textAlign: 'center', background: K.paper, borderRadius: 10, border: `0.5px solid ${K.line}` }}>
                <p style={{ color: K.muted, marginBottom: 8, margin: '0 0 8px' }}>
                  {t(`Aún no hay deals en ${barrio.nombre}.`, `No deals in ${barrio.nombre} yet.`)}
                </p>
                <a href="/negocios/unirse" style={{ color: K.coral, textDecoration: 'none', fontWeight: 600, fontSize: 14 }}>
                  {t('¿Tienes un negocio? Publícalo aquí →', 'Have a business? List it here →')}
                </a>
              </div>
            ) : deals.map((deal, i) => (
              <div
                key={deal.id ?? i}
                ref={(el) => observeImpression(el, { entity_type: 'oferta', entity_id: String(deal.id ?? i), categoria: deal.categoria })}
                style={{
                background: K.paper,
                borderRadius: 14,
                overflow: 'hidden',
                boxShadow: '0 2px 10px rgba(20,32,29,.08)',
                display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center',
                padding: '18px 14px 16px',
                ...(isMobile ? { flex: '0 0 200px' } : {}),
              }}>
                {/* Foto circular */}
                <div style={{
                  width: 72, height: 72, borderRadius: '50%', overflow: 'hidden', position: 'relative',
                  background: CATEGORIA_COLORS[deal.categoria ?? ''] ?? K.surface,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  marginBottom: 12, flexShrink: 0,
                }}>
                  <span style={{ fontSize: 28, zIndex: 1 }}>
                    {deal.categoria === 'bares' ? '🍸' : deal.categoria === 'masajes_spa' ? '💆' : deal.categoria === 'brunch' ? '🥞' : '🍽️'}
                  </span>
                  {deal.foto_url && (
                    <img
                      src={deal.foto_url}
                      alt={deal.tienda_nombre}
                      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', zIndex: 2 }}
                      onError={e => { e.currentTarget.style.display = 'none' }}
                    />
                  )}
                </div>

                <div style={{ display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
                  <span style={{ fontFamily: K.manrope, fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.6px', color: K.muted, background: K.surface, padding: '3px 8px', borderRadius: 999 }}>
                    {catLabel(deal.categoria ?? '')}
                  </span>
                  <span style={{ fontFamily: K.manrope, fontSize: 10, fontWeight: 800, color: '#fff', background: K.coral, padding: '3px 9px', borderRadius: 999 }}>
                    {deal.tipo_deal}
                  </span>
                </div>
                <p style={{ fontFamily: K.manrope, fontWeight: 600, fontSize: 14, color: K.ink, margin: '0 0 3px' }}>
                  {deal.descripcion}
                </p>
                <p style={{ fontFamily: K.manrope, fontSize: 12, color: K.muted, margin: 0 }}>
                  {deal.tienda_nombre}{deal.barrio_nombre ? ` · ${deal.barrio_nombre}` : ''}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
      )}

      {/* ── PARA NEGOCIOS — compra directa de oferta / negocio destacado ─── */}
{/* Sin ofertas publicadas, esta banda hace de sección de ofertas (ancla y paso del tutorial). */}
      <div {...(!(dealsLoading || deals.length > 0) ? { id: 'ofertas', 'data-tour': 'home-deals' } : {})}>
        <BusinessCta variante="banda" origen="home"
        style={{ maxWidth: 1200, width: isMobile ? 'calc(100% - 32px)' : 'calc(100% - 52px)', margin: isMobile ? '0 auto 28px' : '0 auto 48px', boxSizing: 'border-box' }} />
      </div>

      {/* ── SECCIÓN 3 — DIRECTORIO 5 ESTRELLAS ───────── */}
      <section data-tour="home-directorio" className="section-padding" style={{ padding: '72px 26px', borderBottom: `1px solid ${K.line}` }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <SecTitle link={`/local-business/${barrio.slug}`} linkLabel={t('Ver todo →', 'Browse all →')}>
            {t('Directorio 5 Estrellas', '5-Star Directory')}
          </SecTitle>
          <p style={{ color: K.muted, marginBottom: 22, maxWidth: 700, fontSize: '1rem', marginTop: 0 }}>
            {t(
              'Un nombre de confianza por categoría: los negocios que tus vecinos ya quieren.',
              'One trusted name per category: the businesses your neighbors already love.',
            )}
          </p>

          <div className="directorio-grid" style={isMobile
            ? { display: 'flex', overflowX: 'auto', gap: 12, paddingBottom: 6, WebkitOverflowScrolling: 'touch' }
            : { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }
          }>
            {dirLoading ? (
              <p style={{ color: K.muted, gridColumn: '1/-1', fontSize: 14 }}>
                {t('Cargando directorio...', 'Loading directory...')}
              </p>
            ) : directorio.length === 0 ? (
              <div style={{ gridColumn: '1/-1', padding: '2rem', textAlign: 'center', background: K.paper, borderRadius: 10, border: `0.5px solid ${K.line}` }}>
                <p style={{ color: K.muted, marginBottom: 8, margin: '0 0 8px' }}>
                  {t(`Sin negocios destacados en ${barrio.nombre} aún.`, `No featured businesses in ${barrio.nombre} yet.`)}
                </p>
                <a href={`/local-business/${barrio.slug}`} style={{ color: K.coral, textDecoration: 'none', fontWeight: 600, fontSize: 14 }}>
                  {t('Explorar directorio completo →', 'Explore full directory →')}
                </a>
              </div>
            ) : directorio.slice(0, 4).map((negocio, i) => (
              <div key={negocio.id ?? i} style={{
                background: K.paper,
                borderRadius: 14,
                overflow: 'hidden',
                boxShadow: '0 2px 10px rgba(20,32,29,.08)',
                display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center',
                padding: '18px 14px 16px',
                ...(isMobile ? { flex: '0 0 200px' } : {}),
              }}>
                {/* Foto circular */}
                <div style={{
                  width: 72, height: 72, borderRadius: '50%', overflow: 'hidden', position: 'relative',
                  background: CATEGORIA_COLORS[negocio.categoria] ?? K.surface,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  marginBottom: 12, flexShrink: 0,
                }}>
                  <span style={{ fontSize: 32, zIndex: 1 }}>
                    {CATEGORIA_EMOJI[negocio.categoria] ?? '⭐'}
                  </span>
                  {negocio.foto_url && (
                    <img
                      src={negocio.foto_url}
                      alt={negocio.nombre}
                      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', zIndex: 2 }}
                      onError={e => { e.currentTarget.style.display = 'none' }}
                    />
                  )}
                </div>

                <div style={{ display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
                  <span style={{ fontFamily: K.manrope, fontSize: 10, fontWeight: 800, color: K.ink, background: K.amarillo, padding: '3px 9px', borderRadius: 999, letterSpacing: '.4px' }}>
                    ★ {catLabel(negocio.categoria)}
                  </span>
                  {negocio.barrio_nombre && (
                    <span style={{ fontFamily: K.manrope, fontSize: 10, fontWeight: 600, color: K.muted, background: K.surface, padding: '3px 8px', borderRadius: 999, letterSpacing: '.3px' }}>
                      <Name>{negocio.barrio_nombre}</Name>
                    </span>
                  )}
                </div>

                <p style={{ fontFamily: K.manrope, fontWeight: 700, fontSize: 15, color: K.ink, margin: '0 0 5px', lineHeight: 1.2 }}>
                  <Name>{negocio.nombre}</Name>
                </p>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, marginBottom: 11 }}>
                  {negocio.rating_google != null ? (
                    <>
                      <span style={{ color: '#FCD116', fontSize: 13, letterSpacing: 1 }}>
                        {'★'.repeat(Math.round(negocio.rating_google))}
                        {'☆'.repeat(5 - Math.round(negocio.rating_google))}
                      </span>
                      <span style={{ fontFamily: K.manrope, fontSize: 12, color: K.muted }}>{negocio.rating_google.toFixed(1)}</span>
                    </>
                  ) : (
                    <span style={{ fontFamily: K.manrope, fontSize: 12, color: K.muted }}>
                      {t('Sin reseñas aún', 'No reviews yet')}
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 8, width: '100%' }}>
                  {(negocio.google_place_id || negocio.lat) && (
                    <a
                      href={negocio.google_place_id
                        ? `https://www.google.com/maps/place/?q=place_id:${negocio.google_place_id}`
                        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(negocio.nombre + ' ' + (negocio.barrio_nombre ?? 'Medellín'))}`
                      }
                      target="_blank" rel="noopener noreferrer"
                      style={{
                        flex: 1, textAlign: 'center', padding: '7px 0',
                        background: K.surface,
                        borderRadius: 8, fontFamily: K.manrope, fontSize: 12, color: K.ink,
                        textDecoration: 'none', fontWeight: 600,
                      }}
                    >
                      📍 {t('Ver en Maps', 'View on Maps')}
                    </a>
                  )}
                  {(enlaceWhatsapp(negocio) ?? llamarA(negocio.telefono || negocio.whatsapp)) && (
                    <a
                      href={enlaceWhatsapp(negocio) ?? llamarA(negocio.telefono || negocio.whatsapp) ?? undefined}
                      target="_blank" rel="noopener noreferrer"
                      style={{
                        flex: 1, textAlign: 'center', padding: '7px 0',
                        background: '#25D366', borderRadius: 8,
                        fontFamily: K.manrope, fontSize: 12, color: '#fff',
                        textDecoration: 'none', fontWeight: 600,
                      }}
                    >
                      {enlaceWhatsapp(negocio) ? '💬 WhatsApp' : t('📞 Llamar', '📞 Call')}
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── REAL ESTATE ───────────────────────────────── */}
      <section className="section-padding" style={{ padding: '72px 26px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <div data-tour="home-realestate" className="real-estate-grid" style={{ display: 'grid', gridTemplateColumns: '1.1fr 1fr', background: K.paper, borderRadius: 20, overflow: 'hidden', boxShadow: '0 8px 40px rgba(20,32,29,.12)' }}>
            {/* 14-dic: café con plantas en Medellín en vez del edificio gris. */}
            <div style={{ position: 'relative', minHeight: 340, backgroundImage: `url('/hero/cafe-plantas.jpg'), linear-gradient(145deg, #0D1F1A 0%, #1A2B22 100%)`, backgroundSize: 'cover', backgroundPosition: 'center' }}>
              <a href="https://www.pexels.com/photo/cozy-indoor-cafe-with-plants-and-socializing-31956081/" target="_blank" rel="noopener noreferrer" style={{ position: 'absolute', left: 10, bottom: 8, fontSize: 10, color: 'rgba(255,255,255,.85)', textShadow: '0 1px 2px rgba(0,0,0,.6)', textDecoration: 'none' }}>Medellín · Pexels</a>
            </div>
            <div style={{ padding: 'clamp(24px, 5vw, 48px)', display: 'flex', flexDirection: 'column', justifyContent: 'center', background: K.paper }}>
              <span style={{ display: 'inline-block', fontFamily: K.manrope, background: K.coralLight, color: K.coral, fontWeight: 800, fontSize: '.68rem', letterSpacing: '1.4px', textTransform: 'uppercase', padding: '6px 13px', borderRadius: 999, alignSelf: 'flex-start', marginBottom: 16 }}>
                {t('Inversión Inmobiliaria', 'Real Estate Investment')}
              </span>
              <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(1.55rem,3.5vw,2rem)', margin: '0 0 10px', letterSpacing: '-.5px', color: K.ink }}>
                {t('Invierte en Medellín con datos reales.', 'Invest in Medellín with real data.')}
              </h2>
              <p style={{ fontFamily: K.manrope, color: K.muted, marginBottom: 28, lineHeight: 1.6, fontSize: '.98rem' }}>
                {t(
                  'Yields, precios justos y oportunidades por barrio. La primera herramienta del Valle de Aburrá para decidir bien en finca raíz.',
                  'Yields, fair prices and opportunities by neighborhood. The first tool in the Aburrá Valley built to help you decide well in real estate.',
                )}
              </p>

              {/* Cifras reales (GET /stats/ciudad). Sin datos → no se muestra el bloque: nunca cifras fijas. */}
              {ciudad && (ciudad.barrios_analizados > 0 || ciudad.yield_promedio != null) && (
                <div data-testid="home-stats" style={{ display: 'flex', gap: 0, marginBottom: 28, borderTop: `1.5px solid ${K.line}`, borderBottom: `1.5px solid ${K.line}`, padding: '20px 0' }}>
                  <div style={{ flex: 1, paddingRight: 22, borderRight: `1.5px solid ${K.line}` }}>
                    <div style={{ fontFamily: K.manrope, fontSize: '.68rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '1.2px', color: K.muted, marginBottom: 8 }}>
                      {t('Barrios analizados', 'Neighborhoods analyzed')}
                    </div>
                    <div style={{ fontFamily: K.serif, fontSize: 'clamp(2rem, 4.5vw, 2.8rem)', fontWeight: 900, color: K.tealDeep, letterSpacing: '-1.5px', lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>
                      {ciudad.barrios_analizados}
                    </div>
                  </div>
                  {ciudad.yield_promedio != null && (
                    <div style={{ flex: 1, paddingLeft: 22 }}>
                      <div style={{ fontFamily: K.manrope, fontSize: '.68rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '1.2px', color: K.muted, marginBottom: 8 }}>
                        {t('Yield bruto promedio', 'Avg. gross yield')}
                      </div>
                      <div style={{ fontFamily: K.serif, fontSize: 'clamp(2rem, 4.5vw, 2.8rem)', fontWeight: 900, color: K.coral, letterSpacing: '-1.5px', lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>
                        {ciudad.yield_promedio.toFixed(1)}%
                      </div>
                    </div>
                  )}
                </div>
              )}

              <a href="/map" style={{ fontFamily: K.manrope, display: 'inline-block', background: K.ink, color: '#fff', fontWeight: 800, padding: '13px 26px', borderRadius: 999, textDecoration: 'none', fontSize: '.92rem', alignSelf: 'flex-start', letterSpacing: '.2px' }}>
                {t('Ver el mapa de inversión', 'Explore investment map')}
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* ── PARA AGENTES — la escalera: de miembro a preferente de comuna ─── */}
      <EscaleraAgente origen="home" />

      {/* ── EMPRESAS QUE CONFÍAN EN NOSOTROS — tira de logos aliados ─── */}
      <section className="section-padding" style={{ padding: '56px 26px', background: K.surface, borderBottom: `1px solid ${K.line}` }}>
        <div style={{ maxWidth: 1200, margin: '0 auto', textAlign: 'center' }}>
          <p style={{
            fontFamily: K.manrope, fontSize: '.78rem', fontWeight: 700, textTransform: 'uppercase',
            letterSpacing: '.1em', color: K.muted, margin: '0 0 20px',
          }}>
            {t('Empresas que confían en nosotros', 'Companies that trust us')}
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: 16 }}>
            <a href="https://casadolcecasa.com.co" target="_blank" rel="noopener noreferrer" style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: K.paper, padding: '14px 28px', borderRadius: 10,
              boxShadow: '0 2px 10px rgba(20,32,29,.08)',
            }}>
              <img src="/partners/casa-dolce-casa.png" alt="Casa Dolce Casa" style={{ height: 40, width: 'auto' }} />
            </a>
          </div>
        </div>
      </section>
    </>
  )
}

function HomePage() {
  return (
    <ComunidadLayout initialSlug="todos">
      <HomeContent />
    </ComunidadLayout>
  )
}
