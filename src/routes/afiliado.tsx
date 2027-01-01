import { seo } from "@/lib/seo";
import { createFileRoute } from '@tanstack/react-router'
import { useState, useEffect } from 'react'
import { HabeasCheckbox, TerminosProgramaCheckbox } from '@/components/ConsentFields'
import { API_BASE_URL } from '@/config/api'
import { BARRIOS } from '@/components/comunidad/BarrioContext'
import { ComunidadLayout } from '@/components/comunidad/ComunidadLayout'
import { useIsMobile } from '@/hooks/use-mobile'
import { K as TOKENS } from "@/design/tokens";

export const Route = createFileRoute('/afiliado')({
  component: AfiliadoPage,
  head: () => seo({ title: "Programa de Afiliados · Medellín Social", description: "Presenta negocios de Medellín a Medellín Social y gana comisión: 50% del primer mes y 10% cada mes después.", path: "/afiliado" }),
})

const K = TOKENS;

const CANALES = [
  { value: 'red_negocios', label: 'Red de negocios locales' },
  { value: 'redes', label: 'Redes sociales / comunidades online' },
  { value: 'conocidos', label: 'Contactos y conocidos directos' },
  { value: 'eventos', label: 'Eventos y networking' },
  { value: 'camara', label: 'Cámara de comercio / gremio' },
  { value: 'marketing', label: 'Marketing / publicidad / ventas' },
  { value: 'otro', label: 'Otro' },
]

const WHY_ITEMS = [
  { ico: '🏆', titulo: 'Un solo cupo por categoría', desc: 'En cada barrio hay un solo negocio por categoría. Así no le ofreces lo mismo a diez vecinos: le ofreces el único cupo que queda.' },
  { ico: '📈', titulo: 'No es pauta que se acaba', desc: 'El negocio se ve en el mapa del barrio y en Google, y eso se va sumando mes a mes. Lo que paga no se esfuma como un anuncio cuando termina.' },
  { ico: '💸', titulo: 'Entrar sale barato', desc: 'El Hotspot arranca desde US$29. Al negocio le sale barato decir que sí, y después puede subir de plan.' },
  { ico: '⚙️', titulo: 'Tú vendes, nosotros hacemos el resto', desc: 'Cuando el negocio dice que sí, el Embajador de la zona lo recibe y el equipo se encarga del contenido. Tú no das soporte.' },
  { ico: '📞', titulo: 'Clientes que llegan y clientes que buscas', desc: 'La página trae contactos de negocios que llegan solos. Además te damos listas de negocios bien calificados en Google y de las cámaras de comercio, para que sepas a quién llamar.' },
  { ico: '🔁', titulo: 'Un ingreso que se repite', desc: 'Featured Business se paga cada mes. Tu cartera de negocios crece y te sigue pagando aunque un mes no cierres nada nuevo.' },
]

const COMP_CARDS = [
  {
    tier: 'Cómo se calcula',
    titulo: '50% + 10% recurrente',
    price: 'En cada producto y en cada nivel',
    items: [
      '50% del primer pago de cada cuenta nueva que cierres',
      '10% cada mes mientras el cliente siga pagando',
      'Una sola regla, sin tablas de niveles que aprender',
    ],
  },
  {
    tier: 'Ejemplo mensual',
    titulo: 'Featured Business',
    price: '~$317K COP al mes*, un solo cupo por categoría',
    items: [
      '$158K COP el mes que firman (50%)',
      '$32K COP cada mes que renuevan (10%)',
      'En 12 meses, una sola cuenta te deja ~$507K COP',
    ],
  },
  {
    tier: 'Ejemplo por Hotspot',
    titulo: 'Hotspot / Oferta especial',
    price: 'desde US$29 (~$93K COP)',
    items: [
      '$46K COP por cada Hotspot (50%)',
      'La mayoría repite pedido, así que la relación sigue',
      'Es la forma más rápida de abrir una cuenta nueva',
    ],
  },
  {
    tier: 'Ejemplo con varios negocios',
    titulo: 'Varios negocios en tu barrio',
    price: 'Sin límite de referidos',
    items: [
      'Entre más negocios cierres, más grande es tu cartera mensual',
      'Especialízate en lo que conoces: restaurantes, salud, servicios profesionales',
      'Al terminar el año 1, 104 clientes te pagan ~$3.3M COP al mes',
    ],
  },
]

const MATH = {
  left: { label: '8.67 clientes nuevos al mes\n× 50% × $317K COP', value: '~$1.37M COP' },
  right: { label: '95 clientes recurrentes\n× 10% × $317K COP', value: '~$3.0M COP' },
  result: { label: 'Ingreso mensual en el mes 12', value: '~$4.4M COP' },
  foot: 'Son cifras de ejemplo: el precio de Featured Business todavía no está confirmado. Cerrando 2 negocios por semana, al final del año 1 tu cartera recurrente te paga cerca de $3.3M COP al mes, aunque dejes de cerrar nuevos. Si sigues cerrando, la cartera sigue creciendo.',
}

const WHO_TILES = [
  { ico: '🏢', titulo: 'Dueños de negocios locales', desc: 'Ya conoces a otros empresarios del barrio. Esto les sirve, y tú eres quien se los presenta.' },
  { ico: '🏠', titulo: 'Agentes inmobiliarios', desc: 'Ya trabajas con servicios del hogar, abogados y todos los que rodean una venta.' },
  { ico: '📊', titulo: 'Contadores y asesores', desc: 'Hablas con dueños de pequeños negocios de todas las categorías.' },
  { ico: '🛡️', titulo: 'Corredores de seguros', desc: 'Ya tratas a profesionales, agentes inmobiliarios y dueños de negocio en toda la ciudad.' },
  { ico: '📣', titulo: 'Gente de marketing', desc: 'Si ya les vendes pauta, páginas web o redes a negocios locales, esto te queda como anillo al dedo.' },
  { ico: '🏘️', titulo: 'Miembros de cámara de comercio', desc: 'Ya conoces a los negocios de la zona y ellos te conocen a ti.' },
  { ico: '🎯', titulo: 'Ex vendedores de medios', desc: 'Periódico local, radio, correo directo. Es el mismo comprador, con un mejor producto.' },
  { ico: '🌎', titulo: 'Gente muy conectada', desc: 'Si conoces a medio Medellín y quieres sacarle provecho en tus propios horarios.' },
]

const KIT_ITEMS = [
  { ico: '📋', titulo: 'Listas de negocios para llamar', desc: 'Los negocios mejor calificados en Google de tu zona, separados por categoría.' },
  { ico: '💻', titulo: 'Acceso al CRM', desc: 'Tu perfil en el CRM de la plataforma: seguimiento de clientes, contratos digitales y enlaces de pago.' },
  { ico: '📧', titulo: 'Mensajes listos para enviar', desc: 'Correos y mensajes de WhatsApp con tu nombre y el de tu comunidad. Los activas y ya.' },
  { ico: '📞', titulo: 'Guiones de venta', desc: 'Cómo llamar, qué preguntar, cómo presentar el precio y qué responder cuando dudan.' },
  { ico: '🎬', titulo: 'Video y material', desc: 'Un video corto de 2 a 3 minutos, un volante de una página y la presentación completa. Úsalos tal cual.' },
  { ico: '🤝', titulo: 'Clientes que te llegan', desc: 'Los contactos que lleguen de tu zona los recibes tú. Respóndeles en un día hábil y son tuyos.' },
]

const DEAL_STEPS = [
  { n: 1, titulo: 'Busca clientes', desc: 'Saca una lista de tu categoría o de tu comunidad y súbela al CRM. O atiende a los que llegan por la página.' },
  { n: 2, titulo: 'Escríbeles', desc: 'Correo, WhatsApp y llamada. El sistema manda los mensajes y tú entras cuando alguien responde.' },
  { n: 3, titulo: 'Llamada de 15 minutos', desc: 'Confirmas la categoría, presentas el precio y respondes las dudas. El cliente elige su plan.' },
  { n: 4, titulo: 'Cierre', desc: 'Envías el contrato y el enlace de pago desde el CRM. Cuando paga, recibes tu comisión.' },
  { n: 5, titulo: 'Entrega', desc: 'El Embajador de la zona recibe la cuenta y la pone a andar. Tú sigues cerca del cliente para ofrecerle un plan mejor más adelante.' },
]

const FAQS = [
  { q: '¿Tengo que trabajar solo para Medellín Social?', a: 'No. Eres independiente. La mayoría de los afiliados tiene otro trabajo o negocio y lo hace en paralelo.' },
  { q: '¿Hay una meta mínima?', a: 'No hay cuota. Lo que cuenta es la constancia. Después de los primeros 30 días, la mayoría de los afiliados activos cierra entre 1 y 3 negocios al mes.' },
  { q: '¿Qué pasa si mi cliente cancela?', a: 'Mientras pague, tu comisión sigue. Si cancela, esa comisión se detiene. Pasados los primeros 30 días no te descontamos nada.' },
  { q: '¿La comisión mensual dura para siempre?', a: 'Mientras la cuenta siga activa y pagando, tú sigues ganando el 10%, sin límite de tiempo. Y puedes sumar cuentas nuevas todas las veces que quieras.' },
  { q: '¿Puedo especializarme en un sector?', a: 'Sí, y casi todos lo hacen. Los más comunes son restaurantes, inmobiliario, salud y bienestar, y servicios profesionales.' },
  { q: '¿Y si un cliente me pregunta algo que no sé?', a: 'Metes al Embajador de tu zona o al equipo de Medellín Social en la conversación. Te echamos una mano ahí mismo.' },
  { q: '¿Cuánto tarda cerrar un negocio?', a: 'Un Hotspot o una oferta, entre 7 y 14 días desde el primer contacto. Un Featured Business, entre 14 y 30 días. Los mensajes automáticos ayudan a acelerar.' },
]

function AfiliadoPage() {
  const isMobile = useIsMobile()
  const [nombre, setNombre] = useState('')
  const [apellido, setApellido] = useState('')
  const [email, setEmail] = useState('')
  const [telefono, setTelefono] = useState('')
  const [canal, setCanal] = useState('')
  const [codigoDeseado, setCodigoDeseado] = useState('')
  const [barrioId, setBarrioId] = useState('')
  const [experiencia, setExperiencia] = useState('')
  const [loading, setLoading] = useState(false)
  const [success, setSuccess] = useState(false)
  const [redes, setRedes] = useState('')
  const [motivacion, setMotivacion] = useState('')
  const [error, setError] = useState('')
  const [habeas, setHabeas] = useState(false)
  const [terminos, setTerminos] = useState(false)
  // window.* NO en render (rompe hidratación SSR vs cliente): se setea tras montar.
  const [origin, setOrigin] = useState('')
  useEffect(() => { setOrigin(window.location.origin) }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`${API_BASE_URL}/afiliados/aplicar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          habeas_data: habeas,
          acepta_terminos: terminos,
          nombre: `${nombre} ${apellido}`.trim(),
          email,
          telefono,
          canal,
          barrio_id: /^\d+$/.test(barrioId) ? Number(barrioId) : null,
          redes,
          experiencia,
          motivacion,
          codigo: codigoDeseado.trim().toLowerCase(),
        }),
      })
      if (!res.ok) {
        const detail = await res.json().catch(() => null)
        throw new Error(detail?.detail || 'No pudimos enviar tu solicitud. Intenta de nuevo.')
      }
      await res.json().catch(() => null)
      setSuccess(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos enviar tu solicitud. Intenta de nuevo.')
    } finally {
      setLoading(false)
    }
  }

  const inputStyle: React.CSSProperties = {
    width: '100%', padding: '12px 14px',
    border: `1px solid ${K.line}`, borderRadius: 8,
    fontSize: '.96rem', fontFamily: 'inherit',
    background: '#fff', color: K.ink, outline: 'none',
    boxSizing: 'border-box',
  }

  const labelStyle: React.CSSProperties = {
    display: 'block', fontSize: '.75rem', fontWeight: 700,
    color: K.ink, marginBottom: 6,
    textTransform: 'uppercase', letterSpacing: '.4px',
  }

  // En móvil la sub-nav scrollea horizontal dentro de su propio contenedor (no
  // desborda la página): items flexShrink:0 + overflowX:auto. Desktop queda igual.
  const navLink: React.CSSProperties = { color: K.muted, fontSize: '.85rem', textDecoration: 'none', fontWeight: 500, flexShrink: 0, whiteSpace: 'nowrap' }
  const subNav = (
    <div style={{ background: K.paper, borderBottom: `1px solid ${K.line}`, padding: isMobile ? '0 14px' : '0 26px' }}>
      <div style={{ maxWidth: 1200, margin: '0 auto', display: 'flex', gap: isMobile ? 14 : 24, alignItems: 'center', height: 44, overflowX: isMobile ? 'auto' : 'visible', scrollbarWidth: 'none' }}>
        <a href="#por-que" style={navLink}>Por qué funciona</a>
        <a href="#compensacion" style={navLink}>Compensación</a>
        <a href="#kit" style={navLink}>Lo que recibes</a>
        <a href="#aplicar" style={{
          marginLeft: isMobile ? 0 : 'auto', background: K.coral, color: '#fff', fontWeight: 700,
          padding: '6px 16px', borderRadius: 8, fontSize: '.85rem', textDecoration: 'none', flexShrink: 0, whiteSpace: 'nowrap',
        }}>Quiero ser afiliado</a>
      </div>
    </div>
  )

  return (
    <ComunidadLayout subNav={subNav}>

      {/* HERO */}
      <section style={{
        background: `radial-gradient(circle at 12% 20%, rgba(255,201,40,.10), transparent 55%),
          radial-gradient(circle at 88% 80%, rgba(29,158,117,.10), transparent 55%),
          linear-gradient(180deg, #fff 0%, ${K.paper} 100%)`,
        padding: '72px 26px 56px', borderBottom: `1px solid ${K.line}`,
      }}>
        <div style={{ maxWidth: 1200, margin: '0 auto', display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1.15fr 1fr', gap: isMobile ? 32 : 56, alignItems: 'center' }}>
          <div>
            <span style={{
              display: 'inline-block', background: `rgba(255,201,40,.2)`, color: '#7a5800',
              padding: '6px 14px', borderRadius: 999, fontWeight: 700, fontSize: '.75rem',
              letterSpacing: '.6px', textTransform: 'uppercase', marginBottom: 18,
            }}>
              Programa de afiliados de Medellín Social
            </span>
            <h1 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(2.2rem,5vw,3.4rem)', color: K.ink, margin: '0 0 18px', lineHeight: 1.05, letterSpacing: '-1px' }}>
              Vende un producto que los negocios de Medellín
              <span style={{ color: K.teal }}> de verdad quieren.</span>
            </h1>
            <p style={{ fontSize: '1.05rem', color: K.muted, margin: '0 0 30px', lineHeight: 1.6, maxWidth: 580 }}>
              Los afiliados son personas independientes que le presentan Medellín Social a los negocios que ya conocen. Tú pones la relación con el cliente. Nosotros ponemos el producto, los contactos, el CRM y los guiones de venta.
            </p>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 18 }}>
              <a href="#aplicar" style={{
                background: K.teal, color: '#fff', fontWeight: 700, fontSize: '1rem',
                padding: '15px 28px', borderRadius: 10, textDecoration: 'none',
                boxShadow: '0 8px 24px rgba(29,158,117,.28)',
              }}>
                Quiero ser afiliado
              </a>
              <a href="#por-que" style={{
                background: '#fff', color: K.ink, fontWeight: 700, fontSize: '1rem',
                padding: '15px 28px', borderRadius: 10, textDecoration: 'none',
                border: `2px solid ${K.ink}`,
              }}>
                Ver la propuesta
              </a>
            </div>
            <p style={{ fontSize: '.85rem', color: K.muted, margin: 0 }}>
              <strong style={{ color: K.ink }}>50% del primer mes y 10% cada mes después.</strong> Sin cuota mínima. Vendes donde está tu gente.
            </p>
          </div>

          {/* Earnings card */}
          <div style={{
            background: '#fff', borderRadius: 16, padding: 28,
            border: `1px solid ${K.line}`, boxShadow: '0 8px 30px rgba(20,32,29,.08)',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 16, borderBottom: `1px solid ${K.line}`, marginBottom: 16 }}>
              <span style={{ fontSize: '.75rem', color: K.muted, textTransform: 'uppercase', letterSpacing: '.6px', fontWeight: 700 }}>
                Lo que podrías ganar en tu primer año
              </span>
              <span style={{ background: K.teal, color: '#fff', fontSize: '.65rem', fontWeight: 800, padding: '4px 10px', borderRadius: 4, letterSpacing: '.6px' }}>
                2 POR SEMANA
              </span>
            </div>
            <div style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '2.4rem', color: K.teal, letterSpacing: '-1px', marginBottom: 4 }}>
              ~$4.4M COP al mes
            </div>
            <div style={{ fontSize: '.8rem', color: K.muted, marginBottom: 20 }}>
              Mes 12 cerrando 2 cuentas por semana. Unos $35M COP en total durante el año 1, y cerca de $3.3M COP al mes solo de cartera recurrente al terminar el año.
            </div>
            <div style={{ fontSize: '.7rem', color: K.coral, marginBottom: 4, fontWeight: 600 }}>
              *Cifras de ejemplo. El precio de Featured Business todavía no está confirmado.
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {[
                { label: 'Mes 1: 8.67 clientes nuevos', sub: '50% × 8.67 × $317K COP', am: '~$1.37M' },
                { label: 'Mes 3: 8.67 nuevos y 17 recurrentes', sub: '$1.37M del primer mes + $0.54M recurrente', am: '~$1.9M' },
                { label: 'Mes 6: 8.67 nuevos y 43 recurrentes', sub: '$1.37M del primer mes + $1.36M recurrente', am: '~$2.7M' },
                { label: 'Mes 9: 8.67 nuevos y 69 recurrentes', sub: '$1.37M del primer mes + $2.19M recurrente', am: '~$3.6M' },
                { label: 'Mes 12: 8.67 nuevos y 95 recurrentes', sub: '$1.37M del primer mes + $3.0M recurrente', am: '~$4.4M' },
              ].map(row => (
                <div key={row.label} style={{
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  padding: '10px 12px', background: K.surface, borderRadius: 8,
                }}>
                  <div>
                    <div style={{ color: K.ink, fontWeight: 700, fontSize: '.82rem' }}>{row.label}</div>
                    <div style={{ color: K.muted, fontSize: '.72rem', marginTop: 2 }}>{row.sub}</div>
                  </div>
                  <div style={{ color: K.teal, fontWeight: 800, fontSize: '.96rem', flexShrink: 0, marginLeft: 12 }}>{row.am} COP</div>
                </div>
              ))}
            </div>
            <p style={{ fontSize: '.72rem', color: K.muted, marginTop: 14, lineHeight: 1.4 }}>
              Calculado con Featured Business a <strong>$317K COP al mes</strong>, <strong>50% el primer mes y 10% cada mes después</strong>, cerrando 2 cuentas nuevas por semana.
            </p>
          </div>
        </div>
      </section>

      {/* POR QUÉ */}
      <section id="por-que" style={{ padding: '72px 26px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(1.6rem,3.4vw,2.2rem)', color: K.ink, margin: '0 0 14px' }}>
            Por qué se vende fácil
          </h2>
          <p style={{ color: K.muted, fontSize: '1.05rem', maxWidth: 660, margin: '0 0 40px' }}>
            Si ya has vendido publicidad local, sabes qué objeciones salen. Medellín Social te quita la mayoría.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 20 }}>
            {WHY_ITEMS.map(w => (
              <div key={w.titulo} style={{
                background: '#fff', borderRadius: 12, padding: '26px 22px',
                borderTop: `4px solid ${K.teal}`, boxShadow: '0 4px 16px rgba(20,32,29,.06)',
              }}>
                <div style={{ fontSize: 26, marginBottom: 14 }}>{w.ico}</div>
                <h3 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '1.05rem', color: K.ink, margin: '0 0 10px' }}>{w.titulo}</h3>
                <p style={{ fontSize: '.88rem', color: K.muted, lineHeight: 1.5, margin: 0 }}>{w.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* COMPENSACIÓN — dark band */}
      <section id="compensacion" style={{ background: `linear-gradient(135deg, ${K.ink} 0%, #2A302C 100%)`, padding: '72px 26px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(1.6rem,3.4vw,2.2rem)', color: '#fff', margin: '0 0 14px' }}>
            Cómo te pagamos
          </h2>
          <p style={{ color: 'rgba(255,255,255,.8)', fontSize: '1.05rem', maxWidth: 640, margin: '0 0 40px' }}>
            Claro, cada mes, y sin descuentos mientras tu cliente siga activo.
            <span style={{ display: 'block', fontSize: '.8rem', color: K.amarillo, marginTop: 8, fontWeight: 600 }}>
              *El precio de Featured Business es de ejemplo y falta confirmarlo. El porcentaje de comisión sí está definido.
            </span>
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 18 }}>
            {COMP_CARDS.map(c => (
              <div key={c.titulo} style={{
                background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.12)',
                borderRadius: 12, padding: '26px 22px',
              }}>
                <div style={{ fontSize: '.7rem', fontWeight: 800, letterSpacing: '.8px', textTransform: 'uppercase', color: K.amarillo, marginBottom: 10 }}>
                  {c.tier}
                </div>
                <h4 style={{ fontFamily: K.serif, fontWeight: 900, color: '#fff', fontSize: '1.2rem', margin: '0 0 8px' }}>{c.titulo}</h4>
                <div style={{ color: K.teal, fontWeight: 700, marginBottom: 16, fontSize: '.88rem' }}>{c.price}</div>
                <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                  {c.items.map(item => (
                    <li key={item} style={{ padding: '5px 0 5px 22px', position: 'relative', color: 'rgba(255,255,255,.82)', fontSize: '.85rem' }}>
                      <span style={{ position: 'absolute', left: 0, color: K.amarillo, fontWeight: 800 }}>•</span>
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* MATH */}
      <section style={{ padding: '72px 26px', background: '#fff', borderTop: `1px solid ${K.line}`, borderBottom: `1px solid ${K.line}` }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(1.6rem,3.4vw,2.2rem)', color: K.ink, margin: '0 0 14px' }}>
            Hagamos la cuenta
          </h2>
          <p style={{ color: K.muted, fontSize: '1.05rem', maxWidth: 600, margin: '0 0 36px' }}>
            Así se ve tu mes 12 cerrando 2 negocios por semana. *Con un precio de Featured Business de ejemplo, por confirmar.
          </p>
          <div style={{
            background: '#fff', borderRadius: 16, padding: '36px 32px',
            border: `2px solid ${K.teal}`, boxShadow: '0 4px 24px rgba(29,158,117,.12)',
          }}>
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr auto 1fr auto 1fr', gap: isMobile ? 10 : 20, alignItems: 'center', marginBottom: 24 }}>
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: '.75rem', color: K.muted, textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: 8, whiteSpace: 'pre-line' }}>
                  {MATH.left.label}
                </div>
                <div style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '1.6rem', color: K.ink }}>{MATH.left.value}</div>
              </div>
              <div style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '1.5rem', color: K.muted }}>+</div>
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: '.75rem', color: K.muted, textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: 8, whiteSpace: 'pre-line' }}>
                  {MATH.right.label}
                </div>
                <div style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '1.6rem', color: K.ink }}>{MATH.right.value}</div>
              </div>
              <div style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '1.5rem', color: K.muted }}>=</div>
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: '.75rem', color: K.muted, textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: 8 }}>
                  {MATH.result.label}
                </div>
                <div style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '2rem', color: K.teal }}>{MATH.result.value}</div>
              </div>
            </div>
            <p style={{ fontSize: '.85rem', color: K.muted, textAlign: 'center', lineHeight: 1.6, margin: 0 }}>
              {MATH.foot}
            </p>
          </div>
        </div>
      </section>

      {/* PARA QUIÉN */}
      <section style={{ padding: '72px 26px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(1.6rem,3.4vw,2.2rem)', color: K.ink, margin: '0 0 14px' }}>
            A quién le sirve esto
          </h2>
          <p style={{ color: K.muted, fontSize: '1.05rem', maxWidth: 640, margin: '0 0 40px' }}>
            Si ya conoces a dueños de negocios locales, ya tienes lo más importante.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 18 }}>
            {WHO_TILES.map(w => (
              <div key={w.titulo} style={{ background: K.surface, borderRadius: 12, padding: '22px 18px', border: `1px solid ${K.line}` }}>
                <div style={{
                  width: 36, height: 36, borderRadius: 8, background: K.ink,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 18, marginBottom: 12,
                }}>
                  {w.ico}
                </div>
                <h4 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '.96rem', color: K.ink, margin: '0 0 6px' }}>{w.titulo}</h4>
                <p style={{ fontSize: '.82rem', color: K.muted, lineHeight: 1.4, margin: 0 }}>{w.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* KIT */}
      <section id="kit" style={{ padding: '72px 26px', background: '#fff', borderTop: `1px solid ${K.line}`, borderBottom: `1px solid ${K.line}` }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(1.6rem,3.4vw,2.2rem)', color: K.ink, margin: '0 0 14px' }}>
            Lo que te entregamos el primer día
          </h2>
          <p style={{ color: K.muted, fontSize: '1.05rem', maxWidth: 600, margin: '0 0 40px' }}>
            Un kit completo para vender. No tienes que armar nada desde cero.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 18 }}>
            {KIT_ITEMS.map(k => (
              <div key={k.titulo} style={{ background: K.paper, border: `1px solid ${K.line}`, borderRadius: 12, padding: '24px 20px' }}>
                <div style={{
                  width: 40, height: 40, borderRadius: 10, marginBottom: 14,
                  background: `linear-gradient(135deg, ${K.teal}, ${K.tealDeep})`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18,
                }}>
                  {k.ico}
                </div>
                <h3 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '.96rem', color: K.ink, margin: '0 0 8px' }}>{k.titulo}</h3>
                <p style={{ fontSize: '.85rem', color: K.muted, lineHeight: 1.4, margin: 0 }}>{k.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CÓMO AVANZA UN TRATO */}
      <section style={{ padding: '72px 26px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(1.6rem,3.4vw,2.2rem)', color: K.ink, margin: '0 0 14px' }}>
            Cómo avanza un trato
          </h2>
          <p style={{ color: K.muted, fontSize: '1.05rem', maxWidth: 660, margin: '0 0 40px' }}>
            Del primer contacto al cierre: un Hotspot toma de 7 a 14 días y un Featured Business de 14 a 30 días.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 20 }}>
            {DEAL_STEPS.map(s => (
              <div key={s.n} style={{
                background: '#fff', borderRadius: 12, padding: '24px 20px', position: 'relative',
                borderLeft: `4px solid ${K.teal}`, boxShadow: '0 4px 16px rgba(20,32,29,.06)',
              }}>
                <div style={{
                  position: 'absolute', top: -14, left: 18,
                  background: K.ink, color: '#fff', width: 28, height: 28,
                  borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontWeight: 800, fontSize: '.82rem',
                }}>
                  {s.n}
                </div>
                <h4 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '1rem', color: K.ink, margin: '6px 0 8px' }}>{s.titulo}</h4>
                <p style={{ fontSize: '.85rem', color: K.muted, lineHeight: 1.5, margin: 0 }}>{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section style={{ padding: '0 26px 72px', background: '#fff', borderTop: `1px solid ${K.line}`, paddingTop: 72 }}>
        <div style={{ maxWidth: 860, margin: '0 auto' }}>
          <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(1.6rem,3.4vw,2.2rem)', color: K.ink, margin: '0 0 14px' }}>
            Preguntas comunes
          </h2>
          <p style={{ color: K.muted, fontSize: '1.05rem', margin: '0 0 36px' }}>
            Lo que más nos preguntan los afiliados nuevos.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {FAQS.map(f => (
              <div key={f.q} style={{ background: K.paper, border: `1px solid ${K.line}`, borderRadius: 10, padding: '22px 24px' }}>
                <h4 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '.96rem', color: K.ink, margin: '0 0 8px' }}>{f.q}</h4>
                <p style={{ fontSize: '.88rem', color: K.muted, lineHeight: 1.5, margin: 0 }}>{f.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FORMULARIO */}
      <section id="aplicar" style={{ padding: '72px 26px 80px' }}>
        <div style={{ maxWidth: 860, margin: '0 auto' }}>
          <div style={{
            background: `linear-gradient(180deg, #fff 0%, ${K.paper} 100%)`,
            borderRadius: 16, padding: '48px 40px',
            border: `1px solid ${K.line}`, boxShadow: '0 8px 32px rgba(20,32,29,.07)',
          }}>
            {success ? (
              <div style={{ textAlign: 'center', padding: '20px 0' }}>
                <div style={{ fontSize: 48, marginBottom: 16 }}>📬</div>
                <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '1.8rem', color: K.ink, margin: '0 0 12px' }}>
                  ¡Listo, recibimos tu solicitud!
                </h2>
                <p style={{ color: K.muted, lineHeight: 1.6, margin: '0 auto 12px', maxWidth: 520 }}>
                  Revisamos cada solicitud una por una y te respondemos por correo en máximo 2 días hábiles.
                </p>
                <p style={{ color: K.muted, lineHeight: 1.6, margin: '0 auto', maxWidth: 520, fontSize: '.92rem' }}>
                  Cuando la aprobemos te llega tu código y tu enlace a <strong style={{ color: K.ink }}>{email}</strong>,
                  y con ese mismo correo entras a tu panel. Hasta entonces tu enlace no está activo.
                </p>
              </div>
            ) : (
              <>
                <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '1.8rem', color: K.ink, margin: '0 0 8px', textAlign: 'center' }}>
                  Aplica como afiliado
                </h2>
                <p style={{ color: K.muted, fontSize: '.96rem', textAlign: 'center', marginBottom: 32 }}>
                  Cuéntanos de tu red y de tu experiencia. Te respondemos en máximo 2 días hábiles.
                </p>

                <form onSubmit={handleSubmit}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                    <div>
                      <label style={labelStyle}>Nombre</label>
                      <input required value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Tu nombre" style={inputStyle} />
                    </div>
                    <div>
                      <label style={labelStyle}>Apellido</label>
                      <input required value={apellido} onChange={e => setApellido(e.target.value)} placeholder="Tu apellido" style={inputStyle} />
                    </div>
                    <div>
                      <label style={labelStyle}>Email</label>
                      <input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="tu@correo.com" style={inputStyle} />
                    </div>
                    <div>
                      <label style={labelStyle}>WhatsApp</label>
                      <input value={telefono} onChange={e => setTelefono(e.target.value)} placeholder="+57 310…" style={inputStyle} />
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label style={labelStyle}>¿En qué sector te mueves?</label>
                      <select required value={barrioId} onChange={e => setBarrioId(e.target.value)} style={{ ...inputStyle, cursor: 'pointer' }}>
                        <option value="">Selecciona tu sector…</option>
                        <option value="varios">Varios sectores / toda la ciudad</option>
                        {BARRIOS.filter(b => b.barrio_id !== null).map(b => (
                          <option data-i18n-skip key={b.slug} value={b.barrio_id!}>{b.nombre}</option>
                        ))}
                      </select>
                      <p style={{ fontSize: '.78rem', color: K.muted, margin: '6px 0 0' }}>
                        Elige el barrio donde más conoces a la gente. Si trabajas en varios, escoge «Varios sectores».
                      </p>
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label style={labelStyle}>¿Cómo vas a llegar a los negocios?</label>
                      <select required value={canal} onChange={e => setCanal(e.target.value)} style={{ ...inputStyle, cursor: 'pointer' }}>
                        <option value="">Selecciona…</option>
                        {CANALES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                      </select>
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label style={labelStyle}>Enlaces a tus redes o perfiles</label>
                      <input
                        required minLength={3} maxLength={500} value={redes} onChange={e => setRedes(e.target.value)}
                        placeholder="Instagram, TikTok, LinkedIn, página web… (pega los enlaces)"
                        style={inputStyle}
                      />
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label style={labelStyle}>¿Por qué quieres ser afiliado?</label>
                      <textarea
                        required minLength={10} maxLength={1000} value={motivacion} onChange={e => setMotivacion(e.target.value)}
                        placeholder="Cuéntanos a quién conoces (negocios, vecinos, clientes…) y qué te motiva."
                        rows={3} style={{ ...inputStyle, resize: 'vertical' }}
                      />
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label style={labelStyle}>Experiencia en ventas o con negocios (opcional)</label>
                      <textarea
                        maxLength={1000} value={experiencia} onChange={e => setExperiencia(e.target.value)}
                        placeholder="Ventas, marketing, seguros, contabilidad, cámara de comercio, lo que tengas. Si quieres, pega tu LinkedIn."
                        rows={3} style={{ ...inputStyle, resize: 'vertical' }}
                      />
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label style={labelStyle}>Código que te gustaría (tu nombre o marca)</label>
                      <input
                        required minLength={3} maxLength={30} value={codigoDeseado}
                        onChange={e => setCodigoDeseado(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                        placeholder="ej: vera-zuluaga"
                        style={inputStyle}
                      />
                      <p style={{ fontSize: '.78rem', color: K.muted, margin: '6px 0 0' }}>
                        Tu enlace será{' '}
                        <strong style={{ color: K.ink }}>
                          {(origin || 'https://medellinsocial.com').replace(/^https?:\/\//, '').replace(/^www\./, '')}/{codigoDeseado || 'tu-codigo'}
                        </strong>
                        . Letras, números y guiones. Si sigue libre cuando aprobemos tu solicitud, será tu código.
                      </p>
                    </div>
                    <div style={{ gridColumn: '1 / -1', textAlign: 'center', marginTop: 8 }}>
                      <div style={{ marginBottom: 12, gridColumn: '1 / -1' }}><HabeasCheckbox checked={habeas} onChange={setHabeas} /></div>
                      <div style={{ marginBottom: 12, gridColumn: '1 / -1' }}><TerminosProgramaCheckbox programa="afiliado" checked={terminos} onChange={setTerminos} /></div>
                      {error && <p style={{ color: K.coral, fontSize: '.88rem', marginBottom: 12 }}>{error}</p>}
                      <button
                        type="submit" disabled={loading || !habeas || !terminos}
                        style={{
                          background: loading ? K.muted : K.teal, color: '#fff',
                          border: 'none', fontWeight: 800, padding: '18px 48px',
                          borderRadius: 10, cursor: loading ? 'not-allowed' : 'pointer',
                          fontSize: '1.05rem', fontFamily: 'inherit',
                          boxShadow: loading ? 'none' : '0 8px 24px rgba(29,158,117,.28)',
                        }}
                      >
                        {loading ? 'Enviando…' : 'Enviar solicitud'}
                      </button>
                      <p style={{ fontSize: '.78rem', color: K.muted, margin: '12px 0 0' }}>
                        Revisamos cada aplicación personalmente. No quedas activo hasta que la aprobemos.
                      </p>
                    </div>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      </section>

    </ComunidadLayout>
  )
}
