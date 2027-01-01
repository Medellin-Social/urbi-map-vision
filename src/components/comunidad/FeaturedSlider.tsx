import { useCallback, useEffect, useRef, useState } from 'react'
import { K } from '@/design/tokens'
import { useT } from '@/lib/i18n'
import { useImpression, type ImpressionPayload } from '@/lib/impressions'

// Franja destacada a todo el ancho (pedido de Ken, 15-dic-2026): "one thing across, a big
// one, instead of a container", con los eventos / ofertas que los negocios promocionan.
// Una diapositiva a la vez, de lado a lado; avanza sola, se detiene al pasar el cursor o al
// enfocar, y respeta "reducir movimiento". Sin diapositivas no se dibuja nada.

export interface FeaturedSlide {
  id: string | number
  image?: string | null
  kicker?: string
  title: string
  /** Etiqueta amarilla de esta diapositiva (si falta, la del carrusel). */
  label?: string
  meta?: string
  href?: string | null
  cta?: string
  onOpen?: () => void
  /** Qué se cuenta como visto mientras esta diapositiva está en pantalla. */
  impresion?: ImpressionPayload
}

function Vista({ dato }: { dato: ImpressionPayload }) {
  return <span ref={useImpression(dato)} aria-hidden style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />
}

export function FeaturedSlider({ slides, label, sponsored = true, intervalMs = 6500 }: {
  slides: FeaturedSlide[]; label: string; sponsored?: boolean; intervalMs?: number
}) {
  const t = useT()
  const [i, setI] = useState(0)
  // Se detiene con el cursor encima, con el foco dentro, o con el botón de pausa (cada uno por separado).
  const [encima, setEncima] = useState(false)
  const [foco, setFoco] = useState(false)
  const [detenido, setDetenido] = useState(false)
  const pausa = encima || foco || detenido
  const n = slides.length
  const idx = n ? Math.min(i, n - 1) : 0
  const ir = useCallback((k: number) => setI(((k % n) + n) % n), [n])
  const quieto = useRef(false)

  useEffect(() => {
    quieto.current = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  }, [])
  useEffect(() => {
    if (n < 2 || pausa || quieto.current) return
    const id = window.setInterval(() => setI((v) => (v + 1) % n), intervalMs)
    return () => window.clearInterval(id)
  }, [n, pausa, intervalMs])

  if (n === 0) return null
  const flecha = (lado: 'left' | 'right') => ({
    position: 'absolute' as const, top: '50%', [lado]: 14, transform: 'translateY(-50%)', zIndex: 3,
    width: 42, height: 42, borderRadius: 999, border: '1px solid rgba(255,255,255,.35)',
    background: 'rgba(17,20,24,.45)', color: '#fff', fontSize: 20, lineHeight: 1, cursor: 'pointer',
    backdropFilter: 'blur(4px)',
  })

  return (
    <section data-i18n-skip aria-roledescription="carousel" aria-label={label}
      onMouseEnter={() => setEncima(true)} onMouseLeave={() => setEncima(false)}
      onFocusCapture={() => setFoco(true)}
      onBlurCapture={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFoco(false) }}
      style={{ position: 'relative', width: '100%', background: K.ink, overflow: 'hidden' }}>
      <div className="ms-fs-stage">
        {slides[idx].impresion && <Vista key={slides[idx].id} dato={slides[idx].impresion} />}
        {slides.map((s, k) => {
          const activo = k === idx
          // Solo rutas internas o http(s) (sin window: también corre en el servidor).
          const href = s.href && /^(\/(?!\/)|https?:\/\/)/i.test(s.href) ? s.href : undefined
          const externo = !!href && /^https?:/i.test(href)
          const contenido = (
            <>
              {s.image
                ? <img src={s.image} alt="" loading={k === 0 ? 'eager' : 'lazy'} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
                : <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(120deg, ${K.azul} 0%, ${K.ink} 70%)` }} />}
              <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(90deg, rgba(13,16,20,.88) 0%, rgba(13,16,20,.55) 45%, rgba(13,16,20,.15) 100%)' }} />
              <div className="ms-fs-text">
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
                  <span style={{ background: K.amarillo, color: K.ink, fontFamily: K.sans, fontWeight: 900, fontSize: '.68rem', letterSpacing: '.9px', textTransform: 'uppercase', padding: '4px 10px', borderRadius: 5 }}>{s.label ?? label}</span>
                  {s.kicker && <span style={{ color: 'rgba(255,255,255,.85)', fontFamily: K.sans, fontWeight: 700, fontSize: '.78rem', letterSpacing: '.4px' }}>{s.kicker}</span>}
                </div>
                <h2 style={{ fontFamily: K.serif, fontWeight: 900, color: '#fff', fontSize: 'clamp(1.5rem,3.6vw,2.9rem)', lineHeight: 1.06, letterSpacing: '-.5px', margin: '0 0 10px', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{s.title}</h2>
                {s.meta && <p style={{ fontFamily: K.sans, color: 'rgba(255,255,255,.88)', fontSize: 'clamp(.9rem,1.4vw,1.05rem)', margin: '0 0 18px', lineHeight: 1.45, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{s.meta}</p>}
                {(href || s.onOpen) && s.cta && (
                  <span style={{ display: 'inline-block', alignSelf: 'flex-start', background: '#fff', color: K.ink, fontFamily: K.sans, fontWeight: 800, fontSize: '.9rem', padding: '11px 20px', borderRadius: 999 }}>{s.cta} →</span>
                )}
              </div>
            </>
          )
          const base = {
            position: 'absolute' as const, inset: 0, display: 'block', textDecoration: 'none',
            opacity: activo ? 1 : 0, pointerEvents: activo ? 'auto' as const : 'none' as const,
            transition: 'opacity .6s ease',
          }
          return href
            ? <a key={s.id} href={href} target={externo ? '_blank' : undefined} rel={externo ? 'noopener noreferrer' : undefined}
                onClick={s.onOpen} aria-hidden={!activo} tabIndex={activo ? 0 : -1} style={base}>{contenido}</a>
            : s.onOpen
              ? <button key={s.id} type="button" onClick={s.onOpen} aria-hidden={!activo} tabIndex={activo ? 0 : -1}
                  style={{ ...base, border: 0, padding: 0, background: 'none', cursor: 'pointer', textAlign: 'left', width: '100%', height: '100%' }}>{contenido}</button>
              : <div key={s.id} aria-hidden={!activo} style={base}>{contenido}</div>
        })}
      </div>
      {n > 1 && (
        <>
          <button type="button" aria-label={t('Anterior', 'Previous')} onClick={() => ir(idx - 1)} className="ms-fs-arrow" style={flecha('left')}>‹</button>
          <button type="button" aria-label={t('Siguiente', 'Next')} onClick={() => ir(idx + 1)} className="ms-fs-arrow" style={flecha('right')}>›</button>
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 4, zIndex: 3, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
            {/* Con muchas diapositivas los puntos no caben en un celular: contador con anterior / siguiente. */}
            {n > 8 && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#fff', fontFamily: K.manrope, fontSize: 12, fontWeight: 700 }}>
                <button type="button" aria-label={t('Anterior', 'Previous')} onClick={() => ir(idx - 1)} style={{ width: 28, height: 28, border: 0, background: 'none', color: '#fff', fontSize: 18, cursor: 'pointer', lineHeight: 1 }}>‹</button>
                <span aria-live="off" style={{ fontVariantNumeric: 'tabular-nums' }}>{idx + 1} / {n}</span>
                <button type="button" aria-label={t('Siguiente', 'Next')} onClick={() => ir(idx + 1)} style={{ width: 28, height: 28, border: 0, background: 'none', color: '#fff', fontSize: 18, cursor: 'pointer', lineHeight: 1 }}>›</button>
              </span>
            )}
            {n <= 8 && slides.map((s, k) => (
              <button key={s.id} type="button" onClick={() => ir(k)} aria-label={`${k + 1} / ${n}`} aria-current={k === idx}
                style={{ minWidth: 26, height: 28, border: 0, padding: '0 3px', cursor: 'pointer', background: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                <span style={{ display: 'block', width: k === idx ? 22 : 8, height: 8, borderRadius: 999, background: k === idx ? K.amarillo : 'rgba(255,255,255,.55)', transition: 'width .3s ease, background .3s ease' }} />
              </button>
            ))}
            <button type="button" onClick={() => setDetenido((v) => !v)} aria-pressed={detenido}
              aria-label={detenido ? t('Reanudar', 'Resume') : t('Pausar', 'Pause')}
              style={{ marginLeft: 6, width: 28, height: 28, flex: '0 0 28px', borderRadius: 999, border: '1px solid rgba(255,255,255,.4)', background: 'rgba(17,20,24,.45)', color: '#fff', fontSize: 11, cursor: 'pointer', lineHeight: 1 }}>
              {detenido ? '▶' : '❚❚'}
            </button>
          </div>
        </>
      )}
      {sponsored && (
        <span style={{ position: 'absolute', top: 12, right: 16, zIndex: 3, color: 'rgba(255,255,255,.7)', fontFamily: K.sans, fontSize: 10, fontWeight: 600, letterSpacing: '.08em' }}>
          {t('PATROCINADO', 'SPONSORED')}
        </span>
      )}
      <style>{`
        .ms-fs-stage { position: relative; width: 100%; height: clamp(300px, 42vw, 520px); }
        .ms-fs-text { position: absolute; left: 0; right: 0; bottom: 0; top: 0; display: flex; flex-direction: column; justify-content: center;
          max-width: 1252px; margin: 0 auto; padding: 28px 72px 44px 72px; }
        .ms-fs-text > * { max-width: 640px; }
        @media (max-width: 720px) {
          .ms-fs-stage { height: 340px; }
          .ms-fs-text { padding: 22px 18px 46px; justify-content: flex-end; }
          .ms-fs-arrow { display: none; }
        }
        @media (prefers-reduced-motion: reduce) { .ms-fs-stage a, .ms-fs-stage button, .ms-fs-stage > div { transition: none !important; } }
      `}</style>
    </section>
  )
}
