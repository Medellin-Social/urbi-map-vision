import { enlaceWhatsapp } from "@/lib/descubre";
export type { TiendaData } from '@/hooks/useTiendas'
import { llamarA } from "@/lib/whatsapp";
import { Name, useLang } from "@/lib/i18n";
import type { TiendaData } from '@/hooks/useTiendas'
import { CATEGORIA_LABELS, CATEGORIA_COLORS, CATEGORIA_EMOJI, SERVICIOS_PROPIETARIO_MAP } from '@/lib/categorias_comunidad'
import { useState } from 'react'
import { Globe2, MapPin, Phone, Star, Store, WhatsappLogo } from '@/lib/icons'
import { safeHref } from '@/lib/utils'
import { track } from '@/lib/tracking'
import { useImpression } from '@/lib/impressions'
import { K as TOKENS } from "@/design/tokens";
import { fotoMiniatura } from '@/lib/fotos'

// Las fotos aparecen suaves al terminar de cargar (no de golpe).
const FOTO_OCULTA: React.CSSProperties = { opacity: 0, transition: 'opacity .35s ease' }
const aparecer = (e: React.SyntheticEvent<HTMLImageElement>) => { e.currentTarget.style.opacity = '1' }

const K = TOKENS;

// Click anywhere on a business card = category engagement. Feeds the B2B funnel
// (and user_interests.categorias_tiendas_top once the cron reads 'negocio_%').
function trackNegocioView(tienda: TiendaData) {
  track('negocio_view', {
    entity_type: 'negocio',
    entity_id: String(tienda.id),
    barrio_id: tienda.barrio_id ?? undefined,
    metadata: { categoria: tienda.categoria ?? null },
  })
}

// Alcance (capa 1): payload de impresión para useImpression.
function negocioImpression(tienda: TiendaData) {
  return {
    entity_type: 'negocio',
    entity_id: String(tienda.id),
    barrio_id: tienda.barrio_id ?? undefined,
    categoria: tienda.categoria,
  }
}

// Intención (capa 3): click a WhatsApp / Maps / Web = el negocio recibe un lead.
// La señal de conversión que convierte "vistas" en funnel con tasas.
function trackNegocioAction(tienda: TiendaData, action: 'wa' | 'tel' | 'maps' | 'web') {
  track(`negocio_${action}_click`, {
    entity_type: 'negocio',
    entity_id: String(tienda.id),
    barrio_id: tienda.barrio_id ?? undefined,
    metadata: { categoria: tienda.categoria ?? null },
  })
}

function Stars({ rating }: { rating: number | null | undefined }) {
  if (!rating) return null
  const full = Math.min(Math.round(rating), 5)
  return (
    <div style={{ color: K.amarillo, fontSize: '.88rem', letterSpacing: 1, marginTop: 4 }}>
      {'★'.repeat(full)}{'☆'.repeat(5 - full)}
      <span style={{ color: K.muted, fontSize: '.68rem', marginLeft: 5 }}>{rating.toFixed(1)}</span>
    </div>
  )
}

function ActionButtons({ tienda, compact }: { tienda: TiendaData; compact?: boolean }) {
  const { lang } = useLang()
  const btnBase: React.CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: 4,
    fontWeight: 700, fontSize: '.72rem',
    padding: compact ? '4px 10px' : '6px 13px',
    borderRadius: 999, textDecoration: 'none', border: 'none',
    cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0,
  }
  const wa = enlaceWhatsapp({ whatsapp: tienda.whatsapp ?? null, telefono: tienda.telefono })
  const mapsUrl = tienda.google_place_id
    ? `https://www.google.com/maps/place/?q=place_id:${tienda.google_place_id}`
    : tienda.lat && tienda.lon
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(tienda.nombre + ' ' + (tienda.barrio_nombre ?? 'Medellín'))}`
      : null
  const webHref = safeHref(tienda.website)
  const tel = wa ? null : llamarA(tienda.telefono || tienda.whatsapp)

  if (!wa && !tel && !mapsUrl && !webHref) return null

  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
      {wa && (
        <a href={wa} target="_blank" rel="noopener noreferrer"
          onClick={() => trackNegocioAction(tienda, 'wa')}
          style={{ ...btnBase, background: K.green, color: '#fff' }}>
          💬 WA
        </a>
      )}
      {tel && (
        <a href={tel} onClick={() => trackNegocioAction(tienda, 'tel')}
          style={{ ...btnBase, background: K.green, color: '#fff' }}>
          📞 {lang === 'en' ? 'Call' : 'Llamar'}
        </a>
      )}
      {mapsUrl && (
        <a href={mapsUrl} target="_blank" rel="noopener noreferrer"
          onClick={() => trackNegocioAction(tienda, 'maps')}
          style={{ ...btnBase, background: '#4285F4', color: '#fff' }}>
          📍 Maps
        </a>
      )}
      {webHref && (
        <a href={webHref} target="_blank" rel="noopener noreferrer"
          onClick={() => trackNegocioAction(tienda, 'web')}
          style={{ ...btnBase, background: K.coralLight, color: K.coral }}>
          🌐 Web
        </a>
      )}
    </div>
  )
}

export function BusinessCardDirectory({ tienda }: { tienda: TiendaData }) {
  const { lang } = useLang()
  const catLabel = tienda.categoria ? (CATEGORIA_LABELS[tienda.categoria] ?? tienda.categoria) : null
  const catColor = tienda.categoria ? (CATEGORIA_COLORS[tienda.categoria] ?? '#F3F0E8') : '#F3F0E8'
  const catEmoji = tienda.categoria ? (CATEGORIA_EMOJI[tienda.categoria] ?? '⭐') : '⭐'

  const wa = enlaceWhatsapp({ whatsapp: tienda.whatsapp ?? null, telefono: tienda.telefono })
  const mapsUrl = tienda.google_place_id
    ? `https://www.google.com/maps/place/?q=place_id:${tienda.google_place_id}`
    : (tienda.lat && tienda.lon)
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(tienda.nombre + ' ' + (tienda.barrio_nombre ?? 'Medellín'))}`
      : null

  const tel = wa ? null : llamarA(tienda.telefono || tienda.whatsapp)
  const contacto = wa || tel
  const primaryBtn = contacto || mapsUrl
  const secondaryBtn = contacto ? mapsUrl : null
  const impRef = useImpression(negocioImpression(tienda))

  return (
    <div ref={impRef} className="neg-card" onClick={() => trackNegocioView(tienda)} style={{
      background: '#fff',
      border: '1px solid #E5E0D5',
      borderRadius: 12,
      overflow: 'hidden',
      display: 'flex',
      flexDirection: 'column',
      height: '100%',
      boxShadow: '0 2px 8px rgba(20,32,29,.06)',
    }}>
      {/* Foto */}
      <div style={{
        height: 120, flexShrink: 0, position: 'relative',
        background: catColor,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        overflow: 'hidden',
      }}>
        {tienda.foto_url ? (
          <img
            src={fotoMiniatura(tienda.foto_url, 320) ?? tienda.foto_url} alt={tienda.nombre}
            loading="lazy" decoding="async" onLoad={aparecer}
            style={{ width: '100%', height: '100%', objectFit: 'cover', ...FOTO_OCULTA }}
            onError={e => { e.currentTarget.style.display = 'none' }}
          />
        ) : (
          <span style={{ fontSize: 36 }}>{catEmoji}</span>
        )}
        {catLabel && (
          <div style={{
            position: 'absolute', top: 8, left: 8,
            background: '#FCD116', color: '#111418',
            fontWeight: 800, fontSize: 10, padding: '3px 7px',
            borderRadius: 4, letterSpacing: '0.4px', whiteSpace: 'nowrap',
            maxWidth: 'calc(100% - 16px)', overflow: 'hidden', textOverflow: 'ellipsis',
          }}>
            {catLabel}
          </div>
        )}
      </div>

      {/* Body */}
      <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', flex: 1, gap: 4 }}>
        {/* Barrio */}
        {tienda.barrio_nombre && (
          <p style={{
            fontSize: 10, color: '#5B5F5C', margin: 0,
            textTransform: 'uppercase', letterSpacing: '0.6px', fontWeight: 700,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            <Name>{tienda.barrio_nombre}</Name>
          </p>
        )}

        {/* Nombre */}
        <p style={{
          fontWeight: 700, fontSize: 14, color: '#111418',
          margin: 0, lineHeight: 1.25,
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
        }}>
          <Name>{tienda.nombre}</Name>
        </p>

        {/* Rating + precio */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 2 }}>
          {tienda.rating_google ? (
            <>
              <span style={{ color: '#FCD116', fontSize: 12, letterSpacing: 1 }}>
                {'★'.repeat(Math.min(Math.round(tienda.rating_google), 5))}
              </span>
              <span style={{ fontSize: 11, color: '#5B5F5C', fontWeight: 600 }}>
                {tienda.rating_google.toFixed(1)}
              </span>
            </>
          ) : (
            <span style={{ fontSize: 11, color: '#6E726E' }}>Sin calificación</span>
          )}
        </div>

        {/* Dirección */}
        {tienda.direccion && (
          <p style={{
            fontSize: 11, color: '#6E726E', margin: 0, lineHeight: 1.3,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {tienda.direccion}
          </p>
        )}

        {/* Spacer */}
        <div style={{ flex: 1 }} />

        {/* Botones */}
        <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
          {primaryBtn && (
            <a href={primaryBtn} target="_blank" rel="noopener noreferrer"
              onClick={() => trackNegocioAction(tienda, wa ? 'wa' : tel ? 'tel' : 'maps')} style={{
              flex: 1, textAlign: 'center', padding: '7px 0',
              background: wa ? '#25D366' : tel ? K.green : '#4285F4',
              borderRadius: 7, fontSize: 11, color: '#fff',
              textDecoration: 'none', fontWeight: 700,
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            }}>
              {wa ? '💬 WhatsApp' : tel ? `📞 ${lang === 'en' ? 'Call' : 'Llamar'}` : '📍 Maps'}
            </a>
          )}
          {secondaryBtn && (
            <a href={secondaryBtn} target="_blank" rel="noopener noreferrer"
              onClick={() => trackNegocioAction(tienda, 'maps')} style={{
              flex: '0 0 auto', padding: '7px 10px',
              background: '#F3F0E8', border: '1px solid #E5E0D5',
              borderRadius: 7, fontSize: 11, color: '#111418',
              textDecoration: 'none', fontWeight: 600,
              whiteSpace: 'nowrap',
            }}>
              📍
            </a>
          )}
          {!primaryBtn && !secondaryBtn && safeHref(tienda.website) && (
            <a href={safeHref(tienda.website)} target="_blank" rel="noopener noreferrer"
              onClick={() => trackNegocioAction(tienda, 'web')} style={{
              flex: 1, textAlign: 'center', padding: '7px 0',
              background: '#F3F0E8', border: '1px solid #E5E0D5',
              borderRadius: 7, fontSize: 11, color: '#111418',
              textDecoration: 'none', fontWeight: 600,
            }}>
              🌐 Web
            </a>
          )}
        </div>
      </div>
    </div>
  )
}

/** Color del ítem seleccionado — el mismo magenta del inmueble seleccionado en /map (MapView). */
export const SELECTED_COLOR = '#E0218A'

// ── Tarjeta de servicio para propietarios (/local-business) ──────────────────
// Mismo lenguaje que las tarjetas de /agentes: borde suave, radio 2xl, serif en el
// nombre, íconos Phosphor (sin emojis) y la acción principal a un tap (WhatsApp).

function contactLinks(tienda: TiendaData) {
  const wa = enlaceWhatsapp({ whatsapp: tienda.whatsapp ?? null, telefono: tienda.telefono })
  const tel = llamarA(tienda.telefono)
  const maps = tienda.google_place_id
    ? `https://www.google.com/maps/place/?q=place_id:${tienda.google_place_id}`
    : tienda.lat && tienda.lon
      ? `https://www.google.com/maps/search/?api=1&query=${tienda.lat},${tienda.lon}`
      : null
  return { wa, tel, maps }
}

export function ServiceCard({ tienda, active, selected, onHover, onSelect }: {
  tienda: TiendaData
  /** hover (tarjeta o pin) — resalte suave */
  active?: boolean
  /** seleccionado (click en tarjeta o pin) — resalte fijo, sincronizado con el mapa */
  selected?: boolean
  onHover?: (id: number | null) => void
  onSelect?: (id: number) => void
}) {
  const lang = useLang().lang
  const svc = tienda.categoria ? SERVICIOS_PROPIETARIO_MAP[tienda.categoria] : undefined
  const Icon = svc?.icon ?? Store
  const color = svc?.color ?? K.tealDeep
  const label = svc ? (lang === 'en' ? svc.labelEn : svc.label) : tienda.categoria === 'otro' ? (lang === 'en' ? 'Other service' : 'Otro servicio') : (tienda.categoria ?? '')
  const { wa, tel, maps } = contactLinks(tienda)
  const impRef = useImpression(negocioImpression(tienda))
  const [fotoRota, setFotoRota] = useState(false)
  const [fotoLista, setFotoLista] = useState(false)
  const btn = 'inline-flex items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-[12.5px] font-semibold whitespace-nowrap transition hover:opacity-90'

  return (
    <article
      ref={impRef}
      data-tienda-id={tienda.id}
      aria-current={selected ? 'true' : undefined}
      onClick={() => { trackNegocioView(tienda); onSelect?.(tienda.id) }}
      onMouseEnter={() => onHover?.(tienda.id)}
      onMouseLeave={() => onHover?.(null)}
      className={`neg-card flex gap-4 rounded-2xl p-4${onSelect ? ' cursor-pointer' : ''}`}
      style={selected
        ? { background: '#FFFFFF', border: `1.5px solid ${SELECTED_COLOR}`, boxShadow: `0 0 0 3px ${SELECTED_COLOR}26` }
        : { background: '#FFFFFF', border: `1px solid ${active ? color : K.line}` }}
    >
      <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl grid place-items-center"
        style={{ background: `${color}14` }}>
        {tienda.foto_url && !fotoRota ? (
          // Miniatura a 64 px: se pide a Google a ese tamaño (no 600×400) y aparece suave.
          <img src={fotoMiniatura(tienda.foto_url, 64) ?? tienda.foto_url} alt="" loading="lazy" decoding="async"
            width={64} height={64} className="h-full w-full object-cover"
            onLoad={() => setFotoLista(true)}
            style={{ opacity: fotoLista ? 1 : 0, transition: 'opacity .35s ease' }}
            onError={() => setFotoRota(true)} />
        ) : (
          <Icon className="h-7 w-7" style={{ color }} />
        )}
      </div>

      <div className="min-w-0 flex-1">
        {/* Sin sello "verificado": el scraper marca verificado=TRUE a todo lo de Google,
            así que hoy no distingue nada. Volver a mostrarlo cuando signifique algo. */}
        <div className="flex items-start justify-between gap-2">
          <h3 className="line-clamp-2 text-[15px] font-bold leading-snug" style={{ fontFamily: K.serif, color: K.ink }}>
            <Name>{tienda.nombre}</Name>
          </h3>
          {selected && (
            <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white"
              style={{ background: SELECTED_COLOR }}>
              <MapPin className="h-3 w-3" /> {lang === 'en' ? 'On map' : 'En el mapa'}
            </span>
          )}
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs" style={{ color: K.muted }}>
          <span className="font-semibold" style={{ color }}>{label}</span>
          {tienda.rating_google ? (
            <span className="inline-flex items-center gap-0.5">
              <Star className="h-3.5 w-3.5" style={{ color: '#E0A800' }} />
              <span className="font-semibold" style={{ color: K.ink }}>{tienda.rating_google.toFixed(1)}</span>
            </span>
          ) : null}
          {tienda.barrio_nombre && <span className="truncate"><Name>{tienda.barrio_nombre}</Name></span>}
        </div>

        {tienda.direccion && (
          <p className="mt-1 flex items-center gap-1 truncate text-xs" style={{ color: K.tertiary }}>
            <MapPin className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{tienda.direccion}</span>
          </p>
        )}

        {(wa || tel || maps) && (
          <div className="mt-3 flex flex-wrap gap-1.5" onClick={e => e.stopPropagation()}>
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" onClick={() => trackNegocioAction(tienda, 'wa')}
                className={`${btn} text-white`} style={{ background: K.green }}>
                <WhatsappLogo className="h-4 w-4" /> WhatsApp
              </a>
            )}
            {tel && (
              <a href={tel} onClick={() => trackNegocioAction(tienda, 'tel')}
                className={btn} style={{ border: `1px solid ${K.line}`, color: K.ink }}>
                <Phone className="h-4 w-4" /> {lang === 'en' ? 'Call' : 'Llamar'}
              </a>
            )}
            {maps && (
              <a href={maps} target="_blank" rel="noopener noreferrer" onClick={() => trackNegocioAction(tienda, 'maps')}
                aria-label={lang === 'en' ? 'Directions' : 'Cómo llegar'}
                className={btn} style={{ border: `1px solid ${K.line}`, color: K.ink }}>
                <MapPin className="h-4 w-4" /> <span className="hidden sm:inline">{lang === 'en' ? 'Directions' : 'Cómo llegar'}</span>
              </a>
            )}
          </div>
        )}
      </div>
    </article>
  )
}

// ── Popup del mapa de servicios ───────────────────────────────────────────────
// Mismo lenguaje que el primer popup de /map (ListingPopup): tarjeta papel con
// borde fino y sombra larga, banda superior (foto o ícono del servicio) con la
// etiqueta arriba-izquierda y el botón redondo arriba-derecha, cuerpo compacto y
// pie fijo con las acciones. Solo React (texto escapado): nombre/dirección/web los
// edita el dueño del negocio.

/** "@mi.negocio", "mi.negocio" o la URL del perfil → { handle, url } seguro; si no, null. */
function instagramDe(raw?: string | null): { handle: string; url: string } | null {
  const v = (raw ?? '').trim()
  if (!v) return null
  const m = v.match(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\/([A-Za-z0-9._]{1,30})\/?/i) ?? v.match(/^@?([A-Za-z0-9._]{1,30})$/)
  return m ? { handle: m[1], url: `https://instagram.com/${m[1]}` } : null
}

export function ServicePopup({ tienda, onClose, style }: {
  tienda: TiendaData
  onClose: () => void
  style?: React.CSSProperties
}) {
  const lang = useLang().lang
  const svc = tienda.categoria ? SERVICIOS_PROPIETARIO_MAP[tienda.categoria] : undefined
  const Icon = svc?.icon ?? Store
  const color = svc?.color ?? K.tealDeep
  const label = svc ? (lang === 'en' ? svc.labelEn : svc.label) : tienda.categoria === 'otro' ? (lang === 'en' ? 'Other service' : 'Otro servicio') : (tienda.categoria ?? '')
  const { wa, tel, maps } = contactLinks(tienda)
  const web = safeHref(tienda.website)
  const ig = instagramDe(tienda.instagram)
  const [fotoRota, setFotoRota] = useState(false)
  const rating = tienda.rating_google
  const btn = 'flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl text-[13px] font-bold transition active:scale-[0.98]'

  return (
    <div
      role="dialog"
      aria-label={tienda.nombre}
      className="flex flex-col overflow-hidden rounded-2xl"
      onClick={e => e.stopPropagation()}
      style={{
        background: '#FAF8F3',
        border: '0.5px solid #E5E0D5',
        boxShadow: '0 2px 6px rgba(26,18,8,0.10), 0 24px 48px -20px rgba(26,18,8,0.45)',
        ...style,
      }}
    >
      {/* 1. Banda superior: foto si carga; si no, ícono del servicio sobre su color */}
      <div className="relative grid h-[92px] shrink-0 place-items-center" style={{ background: `${color}1A` }}>
        {tienda.foto_url && !fotoRota ? (
          <img src={fotoMiniatura(tienda.foto_url, 320) ?? tienda.foto_url} alt="" decoding="async" onLoad={aparecer}
            className="absolute inset-0 h-full w-full object-cover" style={FOTO_OCULTA} onError={() => setFotoRota(true)} />
        ) : (
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-white/80 shadow-sm">
            <Icon className="h-7 w-7" style={{ color }} />
          </span>
        )}
        <span className="absolute left-2 top-2 rounded px-2 py-0.5 text-[10px] font-bold" style={{ background: '#FFFFFF', color }}>
          {label}
        </span>
        <button type="button" onClick={onClose} aria-label={lang === 'en' ? 'Close' : 'Cerrar'}
          className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-white/95 text-[15px] font-bold leading-none text-[#111418] shadow-md transition hover:scale-105 hover:bg-white">
          ✕
        </button>
      </div>

      {/* 2. Cuerpo: nombre, calificación, ubicación, contacto */}
      <div className="space-y-1.5 p-3">
        <h3 className="line-clamp-2 text-[17px] font-bold leading-tight" style={{ fontFamily: K.serif, color: K.ink }}>
          <Name>{tienda.nombre}</Name>
        </h3>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs" style={{ color: K.muted }}>
          {rating ? (
            <span className="inline-flex items-center gap-1">
              <span style={{ color: '#E0A800', letterSpacing: 1 }}>{'★'.repeat(Math.min(Math.round(rating), 5))}</span>
              <span className="font-bold" style={{ color: K.ink }}>{rating.toFixed(1)}</span>
              <span>· Google</span>
            </span>
          ) : (
            <span>{lang === 'en' ? 'No rating yet' : 'Sin calificación aún'}</span>
          )}
        </div>

        {tienda.barrio_nombre && (
          <div className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide" style={{ color: K.tertiary }}>
            <MapPin className="h-3 w-3 shrink-0" /><Name>{tienda.barrio_nombre}</Name>
          </div>
        )}
        {tienda.direccion && (
          <p className="line-clamp-2 text-[11.5px] leading-snug" style={{ color: K.muted }}>{tienda.direccion}</p>
        )}
        {/* Descripción que escribe el dueño en el formulario (los de Google no traen). */}
        {tienda.descripcion && (
          <p className="line-clamp-3 border-t pt-1.5 text-[12px] leading-snug" style={{ color: K.ink, borderColor: K.line }}>
            {tienda.descripcion}
          </p>
        )}
        {(tienda.telefono || web || ig) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 pt-0.5 text-[11.5px]" style={{ color: K.muted }}>
            {tienda.telefono && (
              <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3 shrink-0" />{tienda.telefono}</span>
            )}
            {web && (
              <a href={web} target="_blank" rel="noopener noreferrer" onClick={() => trackNegocioAction(tienda, 'web')}
                className="inline-flex items-center gap-1 underline-offset-2 hover:underline" style={{ color: K.tealDeep }}>
                <Globe2 className="h-3 w-3 shrink-0" />{lang === 'en' ? 'Website' : 'Sitio web'}
              </a>
            )}
            {ig && (
              <a href={ig.url} target="_blank" rel="noopener noreferrer" onClick={() => trackNegocioAction(tienda, 'web')}
                className="inline-flex items-center gap-1 underline-offset-2 hover:underline" style={{ color: K.tealDeep }}>
                @{ig.handle}
              </a>
            )}
          </div>
        )}
      </div>

      {/* 3. Pie fijo con las acciones */}
      {(wa || tel || maps) && (
        <div className="flex shrink-0 gap-2 border-t p-2.5" style={{ borderColor: '#E5E0D5', background: '#FFFFFF' }}>
          {wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" onClick={() => trackNegocioAction(tienda, 'wa')}
              className={`${btn} flex-1 text-white`} style={{ background: K.green }}>
              <WhatsappLogo className="h-4 w-4" /> WhatsApp
            </a>
          )}
          {tel && (
            <a href={tel} onClick={() => trackNegocioAction(tienda, 'tel')} aria-label={lang === 'en' ? 'Call' : 'Llamar'}
              className={`${btn} ${wa ? 'w-11' : 'flex-1'}`} style={{ background: '#FFFFFF', color: K.ink, border: `1px solid ${K.line}` }}>
              <Phone className="h-4 w-4" />{!wa && (lang === 'en' ? ' Call' : ' Llamar')}
            </a>
          )}
          {maps && (
            <a href={maps} target="_blank" rel="noopener noreferrer" onClick={() => trackNegocioAction(tienda, 'maps')}
              aria-label={lang === 'en' ? 'Directions' : 'Cómo llegar'}
              className={`${btn} w-11`} style={{ background: '#FFFFFF', color: K.ink, border: `1px solid ${K.line}` }}>
              <MapPin className="h-4 w-4" />
            </a>
          )}
        </div>
      )}
    </div>
  )
}

export function BusinessCardList({ tienda }: { tienda: TiendaData }) {
  const catLabel = tienda.categoria ? (CATEGORIA_LABELS[tienda.categoria] ?? tienda.categoria) : null
  const catColor = tienda.categoria ? (CATEGORIA_COLORS[tienda.categoria] ?? K.line) : K.line
  const catEmoji = tienda.categoria ? (CATEGORIA_EMOJI[tienda.categoria] ?? '⭐') : '⭐'
  const impRef = useImpression(negocioImpression(tienda))

  return (
    <div ref={impRef} className="neg-card" onClick={() => trackNegocioView(tienda)} style={{
      display: 'flex', gap: 14, padding: 14,
      background: '#fff', border: `1px solid ${K.line}`, borderRadius: 12,
      boxShadow: '0 1px 3px rgba(20,32,29,.05)',
    }}>
      {/* Foto */}
      <div style={{
        width: 108, height: 108, borderRadius: 10, flexShrink: 0, position: 'relative',
        background: catColor, overflow: 'hidden',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        {tienda.foto_url ? (
          <img
            src={fotoMiniatura(tienda.foto_url, 108) ?? tienda.foto_url} alt={tienda.nombre} loading="lazy"
            decoding="async" onLoad={aparecer}
            style={{ width: '100%', height: '100%', objectFit: 'cover', ...FOTO_OCULTA }}
            onError={e => { e.currentTarget.style.display = 'none' }}
          />
        ) : (
          <span style={{ fontSize: 32 }}>{catEmoji}</span>
        )}
        {tienda.verificado && (
          <span title="Negocio verificado" style={{
            position: 'absolute', top: 6, right: 6, width: 20, height: 20, borderRadius: '50%',
            background: K.teal, color: '#fff', fontSize: 11, fontWeight: 700,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 1px 4px rgba(0,0,0,.25)',
          }}>
            ✓
          </span>
        )}
      </div>

      {/* Contenido */}
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <h4 style={{
          fontFamily: K.serif, fontWeight: 700, fontSize: 15, margin: 0, color: K.ink, lineHeight: 1.3,
          display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
        }}>
          <Name>{tienda.nombre}</Name>
        </h4>

        {catLabel && (
          <span style={{
            fontSize: 10, fontWeight: 700, color: K.tealDeep, textTransform: 'uppercase',
            letterSpacing: '.5px', marginTop: 4,
          }}>
            {catEmoji} {catLabel}
          </span>
        )}

        <Stars rating={tienda.rating_google} />

        {tienda.direccion && (
          <p style={{
            fontSize: 12, color: K.muted, margin: '4px 0 0', lineHeight: 1.35,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            📍 {tienda.direccion}
          </p>
        )}

        <div style={{ flex: 1, minHeight: 6 }} />
        <ActionButtons tienda={tienda} compact />
      </div>
    </div>
  )
}
