import { useT } from "@/lib/i18n";
import { useEffect, useMemo, useRef, useState } from 'react'
import { BARRIOS, useBarrio } from './BarrioContext'
import { useTicker } from '../../hooks/useTicker'
import { useBlogFeatures } from '../../hooks/useBlogFeatures'
import { useLang, LanguageToggle } from '../../lib/i18n'
import { Wordmark } from '../Wordmark'
import { GraduationCap } from '@/lib/icons'
import { useIsAgente } from '@/components/LockedField'
import { useRealtorPerfil } from '@/hooks/useRealtorDashboard'
import { auth } from '../../lib/auth'
import { useAuthSearch } from '@/hooks/useAuthSearch'
import { NotificacionesBell } from '@/components/NotificacionesBell'
import { K as TOKENS } from "@/design/tokens";

const K = TOKENS;

const CATEGORIA_EMOJI: Record<string, string> = {
  musica:       '🎵',
  cultura:      '🎨',
  gastronomia:  '🍽️',
  bienestar:    '🧘',
  deporte:      '🏃',
  social:       '✨',
}

function getNoticiaEmoji(titulo: string): string {
  const t = titulo.toLowerCase()
  if (t.includes('música') || t.includes('concierto') || t.includes('jazz') ||
      t.includes('tango') || t.includes('festival') || t.includes('rock') ||
      t.includes('cantante') || t.includes('canción') || t.includes('álbum'))
    return '🎵'
  if (t.includes('arte') || t.includes('exposición') || t.includes('museo') ||
      t.includes('pintura') || t.includes('escultura') || t.includes('galería') ||
      t.includes('fotografía') || t.includes('diseño'))
    return '🎨'
  if (t.includes('teatro') || t.includes('danza') || t.includes('ballet') ||
      t.includes('ópera') || t.includes('cine') || t.includes('película') ||
      t.includes('serie') || t.includes('premio'))
    return '🎭'
  if (t.includes('restaurante') || t.includes('chef') || t.includes('gastronom') ||
      t.includes('cocina') || t.includes('plato') || t.includes('comida') ||
      t.includes('cerveza') || t.includes('vino'))
    return '🍽️'
  if (t.includes('deport') || t.includes('atletis') || t.includes('ciclism') ||
      t.includes('fútbol') || t.includes('maratón') || t.includes('carrera') ||
      t.includes('campeón') || t.includes('medalla'))
    return '🏆'
  if (t.includes('libro') || t.includes('literatura') || t.includes('novela') ||
      t.includes('poesía') || t.includes('escritor') || t.includes('biblioteca') ||
      t.includes('lectura'))
    return '📚'
  if (t.includes('feria') || t.includes('flores') || t.includes('silletero') ||
      t.includes('desfile') || t.includes('tradición') || t.includes('folclor') ||
      t.includes('patrimonio') || t.includes('cultura'))
    return '🌸'
  if (t.includes('turismo') || t.includes('turista') || t.includes('viaje') ||
      t.includes('destino') || t.includes('visitar'))
    return '✈️'
  if (t.includes('parque') || t.includes('naturaleza') || t.includes('ambiental') ||
      t.includes('sostenible') || t.includes('ecológ'))
    return '🌿'
  if (t.includes('innovación') || t.includes('tecnología') || t.includes('startup') ||
      t.includes('emprendim') || t.includes('digital') || t.includes('videojuego'))
    return '💡'
  if (t.includes('barrio') || t.includes('comunidad') || t.includes('vecinos'))
    return '🏘️'
  if (t.includes('medellín') || t.includes('antioquia') || t.includes('ciudad'))
    return '🌆'
  return '📰'
}

const FALLBACK_ITEMS_ES = [
  { tipo: 'noticia' as const, titulo: '🌸 Medellín Social · Tu ciudad, tu barrio, tu historia', link: '/', fecha: null },
]
const FALLBACK_ITEMS_EN = [
  { tipo: 'noticia' as const, titulo: '🌸 Medellín Social · Your city, your barrio, your story', link: '/', fecha: null },
]

export function ComunidadNavbar({ compact = false, hideTicker = false }: { compact?: boolean; hideTicker?: boolean }) {
  const { barrio } = useBarrio()
  const { lang } = useLang()
  // Iniciar sesión / Suscríbete devuelven a esta misma página al terminar.
  const { redirect: volverA } = useAuthSearch()
  const queryVolver = volverA ? `?redirect=${encodeURIComponent(volverA)}` : ''
  const [path,        setPath]        = useState('')
  const [menuAbierto, setMenuAbierto] = useState(false)
  // auth.get() lee localStorage → difiere SSR(null) vs cliente → hydration #418.
  // Se gatea con `mounted`: SSR y el 1er render cliente coinciden (logged-out), y el
  // chip de cuenta aparece tras montar.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const user = mounted ? auth.get() : null
  const logged = !!user
  const isAgente = useIsAgente()
  // El agente ve su foto/nombre reales del backend (auth.avatar es local al device);
  // no-agentes caen al user de auth. Fetch sólo si es agente.
  const { data: realtorPerfil } = useRealtorPerfil(isAgente)
  const accountName = realtorPerfil?.nombre || user?.name || ''
  const accountAvatar = realtorPerfil?.avatar || user?.avatar
  const accountInitials = accountName.trim().split(/\s+/).map(s => s[0]).slice(0, 2).join('').toUpperCase()

  const t = useT()

  // Móvil: cuando el masthead sale de pantalla al hacer scroll, el wordmark aparece
  // en la barra sticky (nombre · tutorial), igual que en el mapa (modo compact).
  const mastheadRef = useRef<HTMLElement | null>(null)
  const [mastheadOculto, setMastheadOculto] = useState(false)
  useEffect(() => {
    const el = mastheadRef.current
    if (compact || !el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setMastheadOculto(!e.isIntersecting), { threshold: 0 })
    io.observe(el)
    return () => io.disconnect()
  }, [compact])

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      const el = e.target as Element
      if (menuAbierto && !el.closest('nav')) setMenuAbierto(false)
    }
    document.addEventListener('click', handleClick)
    return () => document.removeEventListener('click', handleClick)
  }, [menuAbierto])

  const { data: apiItems = [] } = useTicker(1)

  useEffect(() => {
    setPath(window.location.pathname)
  }, [])

  // En inglés la cinta no puede mostrar titulares en español (las noticias llegan de medios
  // locales y no hay traducción): se muestran nuestros artículos, que sí tienen versión en
  // inglés escrita, junto con los eventos. En español no cambia nada.
  const { data: articulos = [] } = useBlogFeatures(8)
  const tickerItems = useMemo(() => {
    if (lang === 'es') return apiItems.length > 0 ? apiItems : FALLBACK_ITEMS_ES
    const enIngles = articulos.filter(a => a.lang === 'en').map(a => ({
      tipo: 'noticia' as const, titulo: a.title, link: `/blog/${a.key}`, fecha: null, categoria: null as string | null,
    }))
    const items = [...enIngles, ...apiItems.filter(i => i.tipo === 'evento')]
    return items.length > 0 ? items : FALLBACK_ITEMS_EN
  }, [apiItems, articulos, lang])

  const hasEventos = tickerItems.some(i => i.tipo === 'evento')

  const formattedItems = useMemo(() => tickerItems.map(item => {
    if (item.tipo === 'evento') {
      const emoji = CATEGORIA_EMOJI[item.categoria ?? ''] ?? getNoticiaEmoji(item.titulo)
      const fechaStr = item.fecha
        ? new Date(item.fecha.replace(' ', 'T')).toLocaleDateString(lang === 'es' ? 'es-CO' : 'en-US', { day: 'numeric', month: 'short' })
        : ''
      return { ...item, texto: `${emoji} ${item.titulo}${fechaStr ? ` · ${fechaStr}` : ''}` }
    }
    const emoji = getNoticiaEmoji(item.titulo)
    return { ...item, texto: `${emoji} ${item.titulo}` }
  }), [tickerItems, lang])

  const scrollItems = [...formattedItems, ...formattedItems]
  const duracion = Math.max(60, formattedItems.length * 8)

  function isActive(href: string, activeSeg?: string) {
    if (activeSeg) return path.split('/')[1] === activeSeg
    if (href === '/') return path === '/'
    // Compara por primer segmento: '/blog' activo solo en /blog, '/eventos/x'
    // activo en cualquier /eventos/*. El regex viejo colapsaba hrefs de un solo
    // segmento a '/' (startsWith('/') = siempre true → siempre amarillo).
    return path.split('/')[1] === href.split('/')[1]
  }

  // El selector de comuna salió del navbar → ahora vive en la barra de filtros de
  // cada sección (ComunaSelect en /eventos y /local-business).

  // REAL ESTATE = link plano al hub /real-estate (sin dropdown; las antiguas
  // sub-páginas viven como bloques del hub). Decisión Ken 26-nov.
  // MI BARRIO (Ken 15-dic): lleva al mapa de todas las comunas; con sesión iniciada va
  // directo al último barrio que la persona abrió (guardado en este dispositivo).
  let miBarrioSlug: string | null = null
  if (logged) { try { miBarrioSlug = localStorage.getItem('ms_mi_barrio') } catch { /* sin storage */ } }
  const miBarrioHref = miBarrioSlug && BARRIOS.some((x) => x.slug === miBarrioSlug && x.slug !== 'todos') ? `/barrio/${miBarrioSlug}` : '/#explorar'
  const links: { href: string; label: string; activeSeg?: string; skip?: boolean }[] = [
    { href: '/',                              label: t('HOME', 'HOME') },
    { href: miBarrioHref,                     label: 'MI BARRIO', activeSeg: 'barrio', skip: true },
    { href: '/descubre',                       label: t('DESCUBRE', 'DISCOVER') },
    { href: '/eventos/todos',                  label: t('EVENTOS', 'EVENTS') },
    { href: `/local-business/${barrio.slug}`,  label: t('NEGOCIOS', 'BUSINESSES') },
    { href: '/real-estate',                    label: 'REAL ESTATE' },
    { href: '/blog',                           label: 'BLOG' },
  ]

  return (
    <>
      <style>{`
        @keyframes kTick {
          0%   { transform: translateX(0) }
          100% { transform: translateX(-50%) }
        }
        .k-ticker-inner {
          display: inline-block;
          animation: kTick 36s linear infinite;
          white-space: nowrap;
          font-weight: 600;
        }
        .k-nav-link {
          font-weight: 700;
          font-size: 13px;
          letter-spacing: 0.6px;
          text-transform: uppercase;
          padding: 8px 14px;
          border-radius: 6px;
          text-decoration: none;
          transition: background 0.15s, color 0.15s;
          white-space: nowrap;
        }
        @media (max-width: 1365px) { .k-nav-link { padding: 8px 9px; } }
        .k-nav-link { position: relative; }
        .k-nav-link::after {
          content: ''; position: absolute; left: 9px; right: 9px; bottom: 3px; height: 2px;
          background: ${K.amarillo}; border-radius: 2px;
          transform: scaleX(0); transform-origin: left; transition: transform .25s ease;
        }
        .k-nav-link:hover::after, .k-nav-link[aria-current="page"]::after { transform: scaleX(1); }
        .k-nav-link:hover { background: rgba(255,255,255,0.06); }
        .k-subscribe { transition: background .15s, transform .15s; }
        .k-subscribe:hover { background: ${K.tealMid}; transform: translateY(-1px); }
        .k-ticker:hover .k-ticker-inner { animation-play-state: paused; }
        .k-tricolor { display: flex; height: 3px; }
        .k-tricolor > i { display: block; transform-origin: left; animation: kStripe .7s cubic-bezier(.2,.7,.2,1) both; }
        .k-tricolor > i:nth-child(1) { flex: 2; background: ${K.amarillo}; }
        .k-tricolor > i:nth-child(2) { flex: 1; background: ${K.azul}; animation-delay: .12s; }
        .k-tricolor > i:nth-child(3) { flex: 1; background: ${K.rojo}; animation-delay: .24s; }
        @keyframes kStripe { from { transform: scaleX(0) } to { transform: scaleX(1) } }
        @keyframes kRise { from { opacity: 0; transform: translateY(10px) } to { opacity: 1; transform: none } }
        .masthead-logo { animation: kRise .6s cubic-bezier(.2,.7,.2,1) both; }
        @keyframes kFadeIn { from { opacity: 0; transform: translateY(-4px) } to { opacity: 1; transform: none } }
        .k-nav-wordmark { animation: kFadeIn .25s ease both; }
        .masthead-tag { animation: kRise .6s .15s cubic-bezier(.2,.7,.2,1) both; letter-spacing: 4px; }
        @media (max-width: 480px) { .masthead-tag { letter-spacing: 1.5px; font-size: 11px !important; } }
        /* Ticker en móvil: encoge el badge "Lo Próximo" y el padding para que las
           noticias tengan espacio de lectura (el badge es flexShrink:0, no cede solo). */
        @media (max-width: 600px) {
          .k-ticker > div { padding-left: 14px !important; gap: 9px !important; }
          .k-ticker > div > span { font-size: .6rem !important; padding: 2px 7px !important; letter-spacing: .3px !important; }
        }
        @media (prefers-reduced-motion: reduce) {
          .k-ticker-inner, .k-tricolor > i, .masthead-logo, .masthead-tag, .k-nav-wordmark { animation: none !important; }
        }
        /* Colapsa a hamburger <1100px: el nav completo (links centrados + fecha +
           tutorial + Dashboard de agente + cuenta + Suscríbete + idioma) no cabe
           bajo ~1020px y la sección derecha desbordaba sobre los nav links (BLOG).
           Peor caso = logged-OUT (Iniciar sesión + Suscríbete), no el agente. El
           dropdown móvil ya trae todo (incl. Dashboard) → no se pierde nada. */
        @media (max-width: 1099px) {
          .mobile-menu-btn { display: flex !important; align-items: center; justify-content: center; }
          .desktop-nav-links { display: none !important; }
          .desktop-only { display: none !important; }
          .desktop-nav-right { display: none !important; }
        }
        @media (min-width: 1100px) {
          .mobile-menu-btn { display: none !important; }
          .mobile-only { display: none !important; }
        }
        /* Chip de cuenta: nombre solo en pantallas anchas; en desktop angosto deja
           solo la foto para que la sección derecha no desborde sobre los nav links. */
        .nav-account-name { max-width: 150px; }
        @media (max-width: 1100px) { .nav-account-name { display: none !important; } }
      `}</style>

      {/* ── Masthead (hidden in compact mode) ───────── */}
      {!compact && (
        <header ref={mastheadRef} style={{ borderBottom: `3px double ${K.ink}`, background: K.paper, textAlign: 'center', padding: 'clamp(13px,3.5vw,24px) 26px clamp(10px,2.5vw,16px)' }}>
          <a href="/" style={{ textDecoration: 'none', color: K.ink }}>
            <div data-i18n-skip className="masthead-logo" style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(1.8rem,7.5vw,4.5rem)', letterSpacing: -2, lineHeight: .92 }}>
              <Wordmark coral={K.coral} />
            </div>
          </a>
          <div className="masthead-tag" style={{ marginTop: 'clamp(5px,1.5vw,10px)', fontSize: 12, textTransform: 'uppercase', color: K.muted, fontWeight: 600 }}>
            {t('TU CIUDAD · TU BARRIO · TU HISTORIA', 'YOUR CITY · YOUR BARRIO · YOUR STORY')}
          </div>
        </header>
      )}

      {/* ── Single sticky navbar ──────────────────────── */}
      <nav style={{
        background: K.ink,
        position: 'sticky',
        top: 0,
        zIndex: 40,
      }}>
        <div style={{
          maxWidth: 1232, margin: '0 auto', padding: '0 16px',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          height: 52, gap: 8,
        }}>

          {/* LEFT: logo (compact always) or, on mobile, the logo once the masthead scrolls away.
              Ya no se muestra el día/fecha en esta barra. */}
          {/* overflow:hidden → si falta espacio, clipa el tutorial (decorativo)
             en vez de que la sección derecha desborde sobre los nav links centrados */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flex: 1, minWidth: 0, overflow: 'hidden' }}>
            {compact ? (
              <a data-i18n-skip href="/" style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '1.25rem', color: '#fff', textDecoration: 'none', letterSpacing: -0.5, lineHeight: 1 }}>
                <Wordmark coral={K.coral} oscuro />
              </a>
            ) : (
              <>
                {mastheadOculto && (
                  <a data-i18n-skip href="/" className="mobile-only k-nav-wordmark" style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '1.25rem', color: '#fff', textDecoration: 'none', letterSpacing: -0.5, lineHeight: 1, flexShrink: 0 }}>
                    <Wordmark coral={K.coral} oscuro />
                  </a>
                )}
              </>
            )}
            {/* Tutorial pegado al logo (izquierda): fuera del flujo central, no empuja
               los nav links ni la sección derecha. Solo donde hay tour montado. */}
            {/* /publicar solo con sesión: logged-out ve NotLoggedIn (sin tour que reproducir) */}
            {(path === '/' || path === '/map' || path === '/realtor/dashboard' || path === '/agentes' || path === '/agentes/registro' || (path === '/publicar' && logged) || path === '/real-estate') && (
              <button
                onClick={() => window.dispatchEvent(new CustomEvent('replay-tour'))}
                data-tour={path === '/' ? 'tour-replay-home' : path === '/map' ? 'tour-replay' : path === '/realtor/dashboard' ? 'realtor-tour-replay' : path === '/agentes/registro' ? 'registro-tour-replay' : path === '/agentes' ? 'agentes-tour-replay' : path === '/publicar' ? 'publicar-tour-replay' : 'real-estate-tour-replay'}
                aria-label={t('Ver tutorial', 'View tutorial')}
                title={t('Ver tutorial', 'View tutorial')}
                style={{
                  display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, cursor: 'pointer',
                  background: 'transparent', border: '1px solid rgba(255,255,255,0.25)', color: '#fff',
                  borderRadius: 999, padding: '5px 11px', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap',
                }}
              >
                <GraduationCap size={15} style={{ color: K.amarillo }} />
                <span className="desktop-only">{t('Tutorial', 'Tutorial')}</span>
              </button>
            )}
          </div>

          {/* CENTER: nav links — desktop only */}
          <div className="desktop-nav-links" data-tour="nav-links" style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            {links.map((lnk) => (
              <a
                key={lnk.label}
                href={lnk.href}
                className="k-nav-link"
                data-i18n-skip={lnk.skip ? '' : undefined}
                aria-current={isActive(lnk.href, lnk.activeSeg) ? 'page' : undefined}
                style={{ color: isActive(lnk.href, lnk.activeSeg) ? K.amarillo : 'rgba(255,255,255,0.85)' }}
              >
                {lnk.label}
              </a>
            ))}
          </div>

          {/* RIGHT: login/account + subscribe + ES/EN — desktop only */}
          {/* SIN minWidth:0 → piso = min-content: la derecha nunca se encoge bajo su
             contenido (nombre largo del realtor), así no desborda a la izquierda sobre
             BLOG. El déficit lo absorbe la IZQUIERDA (flex:1 minWidth:0 overflow:hidden). */}
          <div className="desktop-nav-right" style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, justifyContent: 'flex-end' }}>
            {isAgente && path !== '/realtor/dashboard' && (
              <a
                href="/realtor/dashboard"
                style={{
                  background: K.teal, color: '#fff', fontSize: 13, fontWeight: 700,
                  textDecoration: 'none', letterSpacing: '.3px',
                  padding: '6px 14px', borderRadius: 999, whiteSpace: 'nowrap',
                }}
              >
                Dashboard
              </a>
            )}
            <NotificacionesBell enabled={logged} />
            {logged ? (
              <a
                href={isAgente ? '/realtor/dashboard?section=cuenta' : '/perfil'}
                aria-label={t('Mi cuenta', 'My account')}
                style={{ display: 'flex', alignItems: 'center', gap: 8, maxWidth: 200, color: '#fff', textDecoration: 'none' }}
              >
                <span style={{ width: 28, height: 28, flexShrink: 0, borderRadius: 999, overflow: 'hidden', display: 'grid', placeItems: 'center', background: 'rgba(255,255,255,0.15)', fontSize: 11, fontWeight: 700, color: '#fff' }}>
                  {accountAvatar ? <img src={accountAvatar} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : accountInitials}
                </span>
                <span className="nav-account-name" style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {accountName || t('Mi cuenta', 'My account')}
                </span>
              </a>
            ) : (
              <a
                href={`/login${queryVolver}`}
                style={{ color: 'rgba(255,255,255,0.85)', fontSize: 13, fontWeight: 600, textDecoration: 'none', letterSpacing: '.3px', whiteSpace: 'nowrap' }}
              >
                {t('Iniciar sesión', 'Log in')}
              </a>
            )}
            {!logged && (
              <a
                href={`/register${queryVolver}`}
                className="k-subscribe"
                style={{
                  background: K.teal, color: '#fff', fontSize: 13, fontWeight: 700,
                  textDecoration: 'none', letterSpacing: '.3px',
                  padding: '6px 14px', borderRadius: 999, whiteSpace: 'nowrap',
                  transition: 'background 0.15s',
                }}
              >
                {t('Suscríbete', 'Subscribe')}
              </a>
            )}
            <LanguageToggle />{/* principal (compartido i18n) — mismo botón que el resto del sitio */}
          </div>

          {/* Mobile: ES/EN siempre visible (fuera del menú) + hamburger */}
          <div className="mobile-only" style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            {/* Campanita fuera del menú: un toque para ver qué hay nuevo (también en el dashboard compacto) */}
            <NotificacionesBell enabled={logged} />
            <LanguageToggle />{/* principal (compartido i18n) — mismo botón que el resto del sitio */}
            <button
              onClick={() => setMenuAbierto(prev => !prev)}
              className="mobile-menu-btn"
              data-tour="nav-hamburger"
              aria-label="Menú"
              style={{
                background: 'transparent',
                border: 'none',
                color: '#fff',
                fontSize: 22,
                cursor: 'pointer',
                padding: 4,
                lineHeight: 1,
                flexShrink: 0,
              }}
            >
              {menuAbierto ? '✕' : '☰'}
            </button>
          </div>

        </div>

        {/* Mobile dropdown */}
        {menuAbierto && (
          <div style={{
            background: '#111418',
            padding: '12px 16px 16px',
            borderTop: '0.5px solid rgba(255,255,255,0.1)',
          }}>
            {links.map(link => (
              <a
                key={link.href}
                href={link.href}
                data-i18n-skip={link.skip ? '' : undefined}
                onClick={() => setMenuAbierto(false)}
                style={{
                  display: 'block',
                  color: isActive(link.href, link.activeSeg) ? K.amarillo : 'rgba(255,255,255,0.85)',
                  padding: '10px 0',
                  fontSize: 15,
                  fontWeight: isActive(link.href, link.activeSeg) ? 700 : 500,
                  textDecoration: 'none',
                  borderBottom: '0.5px solid rgba(255,255,255,0.08)',
                }}
              >
                {link.label}
              </a>
            ))}

            {isAgente && path !== '/realtor/dashboard' && (
              <a
                href="/realtor/dashboard"
                onClick={() => setMenuAbierto(false)}
                style={{
                  display: 'block', color: K.amarillo, fontSize: 15, fontWeight: 700,
                  textDecoration: 'none', padding: '10px 0', borderBottom: '0.5px solid rgba(255,255,255,0.08)',
                }}
              >
                Dashboard
              </a>
            )}

            <a
              href={logged ? (isAgente ? '/realtor/dashboard?section=cuenta' : '/perfil') : `/login${queryVolver}`}
              onClick={() => setMenuAbierto(false)}
              style={{
                display: 'flex', alignItems: 'center', gap: 10, color: 'rgba(255,255,255,0.85)', fontSize: 15, fontWeight: 500,
                textDecoration: 'none', padding: '10px 0', borderBottom: '0.5px solid rgba(255,255,255,0.08)',
              }}
            >
              {logged && (
                <span style={{ width: 30, height: 30, flexShrink: 0, borderRadius: 999, overflow: 'hidden', display: 'grid', placeItems: 'center', background: 'rgba(255,255,255,0.15)', fontSize: 12, fontWeight: 700, color: '#fff' }}>
                  {accountAvatar ? <img src={accountAvatar} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : accountInitials}
                </span>
              )}
              {logged ? (accountName || t('Mi cuenta', 'My account')) : t('Iniciar sesión', 'Log in')}
            </a>

            {!logged && (
              <a
                href={`/register${queryVolver}`}
                onClick={() => setMenuAbierto(false)}
                style={{ display: 'block', marginTop: 12, color: K.amarillo, fontSize: 13, fontWeight: 600, textDecoration: 'none' }}
              >
                {t('Suscríbete →', 'Subscribe →')}
              </a>
            )}
          </div>
        )}

        {/* Franja tricolor (amarillo · azul · rojo) — firma visual en todas las páginas */}
        <div className="k-tricolor" aria-hidden="true"><i /><i /><i /></div>
      </nav>

      {/* ── Ticker ───────────────────────────────────── */}
      {!hideTicker && (
      <div className="k-ticker" style={{ background: K.azul, color: '#fff', overflow: 'hidden', fontSize: '.82rem' }}>
        <div style={{ maxWidth: 1226, margin: '0 auto', padding: '0 0 0 26px', display: 'flex', alignItems: 'center', gap: 14, height: 38 }}>
          <span style={{
            background: K.amarillo, color: K.ink, fontWeight: 900,
            padding: '3px 11px', borderRadius: 5,
            textTransform: 'uppercase', fontSize: '.7rem',
            flexShrink: 0, letterSpacing: '.8px',
          }}>
            {hasEventos
              ? (lang === 'es' ? 'Lo Próximo' : 'Coming Up')
              : (lang === 'es' ? 'Lo Último'  : 'Buzz')}
          </span>
          <div style={{ overflow: 'hidden', flex: 1 }}>
            <div
              className="k-ticker-inner"
              style={{ animationDuration: `${duracion}s` }}
            >
              {scrollItems.map((item, i) => (
                <a
                  key={i}
                  href={item.link ?? '#'}
                  target={item.link?.startsWith('http') ? '_blank' : '_self'}
                  rel="noopener noreferrer"
                  style={{
                    marginRight: 46,
                    fontWeight: 600,
                    color: '#fff',
                    textDecoration: 'none',
                    cursor: item.link ? 'pointer' : 'default',
                  }}
                >
                  {item.texto}
                </a>
              ))}
            </div>
          </div>
        </div>
      </div>
      )}
    </>
  )
}
