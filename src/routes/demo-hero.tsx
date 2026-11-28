import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { RotatingHeadline, type HeadlineVariant } from '@/components/hero/RotatingHeadline'
import { K } from '@/design/tokens'
import { useT } from '@/lib/i18n'

export const Route = createFileRoute('/demo-hero')({ component: DemoHero })


const OPTS: { v: HeadlineVariant; name: string; note: string }[] = [
  { v: 'fade-slide', name: 'A · Fade + slide', note: 'Sube con desenfoque suave. Sobrio, legible, el más seguro.' },
  { v: 'typewriter', name: 'B · Typewriter', note: 'Se escribe letra a letra con cursor. Llama la atención, pero más lento de leer.' },
  { v: 'flip', name: 'C · Flip vertical', note: 'Giro tipo tablero de aeropuerto. Más "wow", más juguetón.' },
]

function DemoHero() {
  const t = useT()
  const MSGS = [
    t('Medellín, barrio por barrio.', 'Medellín, one barrio at a time.'),
    t('Eventos cerca de ti, esta semana.', 'Events near you, this week.'),
    t('Tu próximo hogar, con vecinos de confianza.', 'Your next home, with neighbors you can trust.'),
    t('Negocios 5 estrellas, con descuento.', '5-star businesses, discounted.'),
  ]
  const [only, setOnly] = useState<HeadlineVariant | 'all'>('all')
  return (
    <div style={{ background: K.paper, minHeight: '100vh', padding: '24px 16px 60px' }}>
      <div style={{ maxWidth: 1100, margin: '0 auto' }}>
        <h2 style={{ fontFamily: K.serif, color: K.ink, margin: '0 0 6px' }}>Hero · 3 transiciones</h2>
        <p style={{ color: K.muted, margin: '0 0 16px' }}>Todas respetan prefers-reduced-motion (crossfade simple, sin movimiento).</p>
        <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
          {(['all', ...OPTS.map((o) => o.v)] as const).map((v) => (
            <button key={v} onClick={() => setOnly(v)} style={{ padding: '6px 14px', borderRadius: 999, border: `1px solid ${K.line}`, background: only === v ? K.ink : '#fff', color: only === v ? '#fff' : K.ink, cursor: 'pointer' }}>{v === 'all' ? 'Todas' : v}</button>
          ))}
        </div>
        <div style={{ display: 'grid', gap: 22 }}>
          {OPTS.filter((o) => only === 'all' || only === o.v).map((o) => (
            <section key={o.v} data-variant={o.v}>
              <div style={{ fontWeight: 800, color: K.ink, marginBottom: 2 }}>{o.name}</div>
              <div style={{ color: K.muted, fontSize: '.9rem', marginBottom: 8 }}>{o.note}</div>
              <div style={{ borderRadius: 22, overflow: 'hidden', minHeight: 260, display: 'flex', alignItems: 'flex-end', position: 'relative',
                backgroundImage: `linear-gradient(180deg, rgba(17,20,24,.05) 0%, rgba(17,20,24,.35) 45%, rgba(17,20,24,.88) 100%), url('https://images.unsplash.com/photo-1697082390861-9f5186b44431?auto=format&fit=crop&w=1400&q=70')`, backgroundSize: 'cover', backgroundPosition: 'center 40%' }}>
                <div style={{ padding: '28px 32px', color: '#fff' }}>
                  <span style={{ display: 'inline-block', fontSize: 11, fontWeight: 800, letterSpacing: '.18em', textTransform: 'uppercase', background: K.amarillo, color: K.ink, padding: '6px 12px', borderRadius: 999, marginBottom: 14 }}>La revista de tu barrio</span>
                  <h1 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(1.8rem, 5vw, 3.6rem)', lineHeight: 1.02, letterSpacing: '-1.5px', margin: 0 }}>
                    <RotatingHeadline messages={MSGS} variant={o.v} />
                  </h1>
                </div>
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
