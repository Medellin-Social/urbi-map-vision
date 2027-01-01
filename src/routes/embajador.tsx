import { seo } from "@/lib/seo";
import { createFileRoute } from '@tanstack/react-router'
import { useState, useEffect } from 'react'
import { HabeasCheckbox, TerminosProgramaCheckbox } from '@/components/ConsentFields'
import { API_BASE_URL } from '@/config/api'
import { BARRIOS } from '@/components/comunidad/BarrioContext'
import { ComunidadLayout } from '@/components/comunidad/ComunidadLayout'
import { useIsMobile } from '@/hooks/use-mobile'
import { K as TOKENS } from "@/design/tokens";

export const Route = createFileRoute('/embajador')({
  component: EmbajadorPage,
  head: () => seo({ title: "Sé Embajador de Barrio · Medellín Social", description: "Sé la cara de tu barrio en Medellín Social. Presenta negocios y gana comisión cada mes durante 24 meses.", path: "/embajador" }),
})

const K = TOKENS;

const DUTIES = [
  { titulo: 'Publicar contenido cada semana', desc: 'Historias, eventos y novedades de tu barrio. Tienes una herramienta que te ayuda a redactar, pero la voz y el criterio local son tuyos.' },
  { titulo: 'Revisar el boletín de la semana', desc: 'Sale los viernes a las 9 AM con lo mejor del barrio: contenido, eventos y ofertas. Casi todo viene armado, tú lo revisas antes de enviarlo.' },
  { titulo: 'Presentar negocios a la plataforma', desc: 'Recibes a los nuevos Featured Businesses, revisas lo que van a publicar, lo apruebas y les envías sus reportes. Eres la persona de confianza para ellos.' },
  { titulo: 'Moverte en redes sociales', desc: 'Instagram y Facebook sobre todo. La programación se hace sola, tú escribes los textos y eliges de qué hablar.' },
  { titulo: 'Hacer crecer la comunidad', desc: 'Te ven en los eventos del barrio, en la cámara de comercio y en los grupos de Facebook. Es trabajo de calle, con herramientas digitales que te echan una mano.' },
  { titulo: 'Ser la cara de Medellín Social en tu barrio', desc: 'Tu cara, tu voz, tu barrio en el mapa. Pones en contacto a los Colaboradores entre sí y te vuelves la persona que tu comunidad necesitaba.' },
]

const TOOLS = [
  { nm: 'Motor de Contenido IA', ds: 'Llenas un formulario y te arma el artículo y el post para redes. Tú lo editas, lo apruebas y lo publicas.' },
  { nm: 'CRM de Embajadores', ds: 'Seguimiento de suscriptores, portal para negocios, planificador de redes y mensajes automáticos por correo y WhatsApp.' },
  { nm: 'Avatar IA en Vivo', ds: 'Un conserje digital que responde las preguntas de tus vecinos a cualquier hora.' },
  { nm: 'EVVNT y Google Places', ds: 'Los eventos del barrio y el directorio de negocios se llenan solos. Tú escoges qué destacar, no digitas datos.' },
  { nm: 'Boletín automático', ds: 'Se arma cada semana con lo nuevo del barrio. Tú lo apruebas y sale. Las tasas de apertura las ves en tu panel.' },
  { nm: 'App móvil del barrio', ds: 'Tus suscriptores participan desde el celular: notificaciones, contenido y ofertas.' },
  { nm: 'Apoyo en ventas', ds: 'El equipo y los afiliados se encargan de buscar negocios. Tú te concentras en el contenido y en la comunidad.' },
  { nm: 'Soporte técnico', ds: 'La configuración, las automatizaciones y las integraciones las manejamos nosotros.' },
]

const PERKS = [
  { ico: '$', titulo: 'Comisión por resultados. Ejemplo: ~US$9.7K el año 1', desc: '50% del primer mes y 10% cada mes después (24 meses, luego 7.5%) por los clientes que inscribas tú directamente. 5% del resto de negocios de tu barrio (24 meses, luego 2.5%). Nunca se suman en la misma cuenta. Es un ejemplo, no una promesa: lo que ganes depende de tu constancia y de tu zona.' },
  { ico: '★', titulo: 'Reconocimiento en tu comunidad', desc: 'Te vuelves la voz conocida de tu barrio. Los negocios, los líderes cívicos y los vecinos te conocen por tu nombre.' },
  { ico: '📚', titulo: 'Capacitación de verdad', desc: 'Aprendes a usar IA, posicionamiento en Google, redes sociales y CRM. Son habilidades que se quedan contigo.' },
  { ico: '🤝', titulo: 'Una red que te sirve', desc: 'Trato directo con negocios Featured, cámaras de comercio, organizaciones y líderes del barrio. Son contactos que pagan por años.' },
  { ico: '📈', titulo: 'Espacio para crecer', desc: 'Los mejores embajadores pasan a ser Líderes Comunitarios y se encargan de varios barrios.' },
  { ico: '🏡', titulo: 'Flexibilidad', desc: 'Casi todo es remoto, con presencia en los eventos del barrio. Lo único fijo es el boletín del viernes y las publicaciones en redes.' },
]

const WHO = [
  { titulo: 'Vives aquí', desc: 'O tienes vínculos fuertes con el barrio. Conoces las calles, los negocios y las historias. Entras a la panadería y alguien te saluda.' },
  { titulo: 'Escribes con claridad', desc: 'La herramienta te adelanta el borrador. Tú le pones la voz del barrio, el criterio y el cariño.' },
  { titulo: 'Te gusta la gente', desc: 'Este trabajo es de hablar mucho: con dueños de negocios, líderes del barrio y organizadores de eventos. Si prefieres trabajar solo todo el día, probablemente no es para ti.' },
  { titulo: 'Eres cumplido', desc: 'El boletín sale todos los viernes y el contenido se revisa a tiempo. No necesitas ser rápido, necesitas ser constante.' },
  { titulo: 'Le crees al proyecto', desc: 'No es un pasatiempo. Ves a Medellín Social como la plaza digital de tu barrio y quieres liderarla.' },
  { titulo: 'Plus: experiencia en el tema', desc: 'Nos sirve mucho si trabajaste en cámara de comercio, medios locales, inmobiliarias, fundaciones o juntas de acción comunal.' },
]

const WEEK = [
  { day: 'LUN', titulo: 'Planear la semana', desc: 'Revisas lo que mandan los negocios, planeas los artículos y miras los eventos que llegaron.' },
  { day: 'MAR', titulo: 'Contenido y negocios', desc: 'Escribes y apruebas los artículos, recibes a los negocios nuevos y llamas a uno o dos para hacerles seguimiento.' },
  { day: 'MIÉ', titulo: 'Redes y comunidad', desc: 'Escribes los textos de las redes de la semana, respondes a la gente y, si toca, vas a un evento o a una reunión de la cámara.' },
  { day: 'JUE', titulo: 'Armar el boletín', desc: 'Escoges las mejores historias, ofertas y eventos, y apruebas el envío del viernes.' },
  { day: 'VIE', titulo: 'Sale el boletín a las 9 AM', desc: 'Sale el boletín, le echas una última mirada y la tarde queda tranquila. Buen fin de semana.' },
]

const KPIS = [
  { l: 'Crecimiento de suscriptores', v: '+5 a 10% al mes' },
  { l: 'Apertura del boletín', v: 'meta: 35% o más' },
  { l: 'Contenido publicado', v: '3 a 5 piezas por semana' },
  { l: 'Negocios que se quedan', v: '90% o más al año' },
  { l: 'Actividad de los negocios', v: '1 pieza o más al mes' },
]

function EmbajadorPage() {
  const isMobile = useIsMobile()
  const [nombre, setNombre] = useState('')
  const [apellido, setApellido] = useState('')
  const [email, setEmail] = useState('')
  const [telefono, setTelefono] = useState('')
  const [barrioId, setBarrioId] = useState<number | null>(null)
  const [codigoDeseado, setCodigoDeseado] = useState('')
  const [experiencia, setExperiencia] = useState('')
  const [motivacion, setMotivacion] = useState('')
  const [loading, setLoading] = useState(false)
  const [success, setSuccess] = useState(false)
  const [redes, setRedes] = useState('')
  const [error, setError] = useState('')
  const [habeas, setHabeas] = useState(false)
  const [terminos, setTerminos] = useState(false)
  // window.* NO en render (rompe hidratación): se setea tras montar.
  const [origin, setOrigin] = useState('')
  const [ocupados, setOcupados] = useState<number[]>([])
  useEffect(() => {
    setOrigin(window.location.origin)
    // barrios ya tomados (first-come) → se marcan en el selector
    fetch(`${API_BASE_URL}/embajadores/barrios-ocupados`)
      .then(r => r.ok ? r.json() : { barrio_ids: [] })
      .then(d => setOcupados(d.barrio_ids || []))
      .catch(() => {})
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!barrioId) { setError('Elige tu barrio.'); return }
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`${API_BASE_URL}/embajadores/aplicar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          habeas_data: habeas,
          acepta_terminos: terminos,
          nombre: `${nombre} ${apellido}`.trim(),
          email,
          telefono,
          barrio_id: barrioId,
          codigo: codigoDeseado.trim().toLowerCase(),
          redes,
          experiencia,
          motivacion,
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

  const subNav = (
    <div style={{ background: K.paper, borderBottom: `1px solid ${K.line}`, padding: '0 26px' }}>
      <div style={{ maxWidth: 1200, margin: '0 auto', display: 'flex', gap: 24, alignItems: 'center', height: 44 }}>
        <a href="#que-haras" style={{ color: K.muted, fontSize: '.85rem', textDecoration: 'none', fontWeight: 500 }}>Qué harás</a>
        <a href="#que-obtienes" style={{ color: K.muted, fontSize: '.85rem', textDecoration: 'none', fontWeight: 500 }}>Qué obtienes</a>
        <a href="#herramientas" style={{ color: K.muted, fontSize: '.85rem', textDecoration: 'none', fontWeight: 500 }}>Herramientas</a>
        <a href="#aplicar" style={{
          marginLeft: 'auto', background: K.coral, color: '#fff', fontWeight: 700,
          padding: '6px 16px', borderRadius: 8, fontSize: '.85rem', textDecoration: 'none',
        }}>Quiero aplicar</a>
      </div>
    </div>
  )

  return (
    <ComunidadLayout subNav={subNav}>

      {/* HERO */}
      <section style={{
        background: `radial-gradient(circle at 15% 20%, rgba(29,158,117,.10), transparent 55%),
          radial-gradient(circle at 85% 80%, rgba(255,201,40,.08), transparent 55%),
          linear-gradient(180deg, #fff 0%, ${K.paper} 100%)`,
        padding: '72px 26px 56px', borderBottom: `1px solid ${K.line}`,
      }}>
        <div style={{ maxWidth: 1200, margin: '0 auto', display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1.2fr 1fr', gap: isMobile ? 32 : 56, alignItems: 'center' }}>
          <div>
            <span style={{
              display: 'inline-block', background: `rgba(29,158,117,.12)`, color: K.tealDeep,
              padding: '6px 14px', borderRadius: 999, fontWeight: 700, fontSize: '.75rem',
              letterSpacing: '.6px', textTransform: 'uppercase', marginBottom: 18,
            }}>
              Estamos buscando embajadores. Ejemplo: ~US$9.7K el año 1
            </span>
            <h1 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(2.2rem,5vw,3.4rem)', color: K.ink, margin: '0 0 18px', lineHeight: 1.05, letterSpacing: '-1px' }}>
              Sé la <span style={{ color: K.teal }}>voz</span> de tu barrio<br />
              y construye una cartera que te paga por años.
            </h1>
            <p style={{ fontSize: '1.05rem', color: K.muted, margin: '0 0 30px', lineHeight: 1.6, maxWidth: 560 }}>
              Los embajadores de Medellín Social son la cara y la voz de su barrio. Tú inscribes negocios, cuidas la relación con ellos, mandas el boletín de cada semana y haces que la página sea el lugar donde tus vecinos se enteran de todo.
            </p>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 18 }}>
              <a href="#aplicar" style={{
                background: K.coral, color: '#fff', fontWeight: 700, fontSize: '1rem',
                padding: '15px 28px', borderRadius: 10, textDecoration: 'none',
                boxShadow: '0 8px 24px rgba(216,90,48,.28)',
              }}>
                Quiero aplicar
              </a>
              <a href="#que-haras" style={{
                background: '#fff', color: K.ink, fontWeight: 700, fontSize: '1rem',
                padding: '15px 28px', borderRadius: 10, textDecoration: 'none',
                border: `2px solid ${K.ink}`,
              }}>
                Ver el rol
              </a>
            </div>
            <p style={{ fontSize: '.85rem', color: K.muted, margin: 0 }}>
              <strong style={{ color: K.ink }}>Pago 100% por comisión.</strong> 50% del primer mes y 10% cada mes por 24 meses con tus clientes directos, luego 7.5%. 5% de los demás negocios de tu barrio, luego 2.5%. Nunca los dos en la misma cuenta.
            </p>
          </div>

          {/* Earnings profile card */}
          <div style={{
            background: '#fff', borderRadius: 16, padding: 28,
            border: `1px solid ${K.line}`, boxShadow: '0 8px 30px rgba(20,32,29,.08)',
          }}>
            <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 16, paddingBottom: 16, borderBottom: `1px solid ${K.line}` }}>
              <div style={{
                width: 72, height: 72, borderRadius: '50%',
                background: `linear-gradient(135deg, ${K.teal}, ${K.tealDeep})`,
                color: '#fff', fontWeight: 900, fontSize: '1.6rem',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>$</div>
              <div>
                <div style={{ fontFamily: K.serif, fontWeight: 900, color: K.ink, fontSize: '1.05rem' }}>
                  Lo que podrías ganar en el año 1
                </div>
                <div style={{ fontSize: '.78rem', color: K.muted, marginTop: 2 }}>
                  Con 2 negocios tuyos y 1 de otra persona por semana
                </div>
                <span style={{
                  display: 'inline-block', background: K.teal, color: '#fff',
                  fontSize: '.65rem', fontWeight: 800, padding: '3px 8px',
                  borderRadius: 4, letterSpacing: '.5px', marginTop: 6,
                }}>EJEMPLO</span>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: 16 }}>
              {[
                { n: '~$1.4M', l: 'Mes 1' },
                { n: '~$3.2M', l: 'Mes 6' },
                { n: '~$5.2M', l: 'Mes 12' },
              ].map(s => (
                <div key={s.l} style={{ background: K.surface, padding: '10px', borderRadius: 8, textAlign: 'center' }}>
                  <span style={{ display: 'block', fontWeight: 800, color: K.teal, fontSize: '1.1rem' }}>{s.n}</span>
                  <span style={{ fontSize: '.7rem', color: K.muted, textTransform: 'uppercase', letterSpacing: '.4px' }}>{s.l} COP</span>
                </div>
              ))}
            </div>
            {[
              { t: '💰 Ejemplo del año 1: ~US$9.7K (~$40M COP)', m: 'Solo comisión, sin sueldo fijo. Supone un plan de $317K COP al mes y que nadie cancela. Es una cifra de ejemplo, no está garantizada.' },
              { t: '📈 Mes 24: ~$9.3M COP al mes', m: 'Cerca de 200 clientes directos × 10%. Desde el mes 25 cada cliente baja a 7.5% (y en tu barrio de 5% a 2.5%), pero el total sigue creciendo si sigues sumando.' },
              { t: '🎯 Más constancia, más ingresos', m: 'El ejemplo es con 2 negocios por semana. Lo tuyo depende de tu zona y de qué tan constante seas.' },
            ].map(row => (
              <div key={row.t} style={{ padding: '11px 14px', background: K.surface, borderRadius: 8, marginBottom: 8 }}>
                <div style={{ fontWeight: 700, color: K.ink, fontSize: '.88rem' }}>{row.t}</div>
                <div style={{ color: K.muted, fontSize: '.75rem', marginTop: 3 }}>{row.m}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* QUÉ HARÁS */}
      <section id="que-haras" style={{ padding: '72px 26px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(1.6rem,3.4vw,2.2rem)', color: K.ink, margin: '0 0 14px' }}>
            Lo que harás en el día a día
          </h2>
          <p style={{ color: K.muted, fontSize: '1.05rem', maxWidth: 700, margin: '0 0 40px' }}>
            El embajador es la persona que convierte una página web en una comunidad de verdad. Eres el editor, el que conecta a la gente y la cara de Medellín Social en tu barrio.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 20 }}>
            {DUTIES.map(d => (
              <div key={d.titulo} style={{
                background: '#fff', borderLeft: `4px solid ${K.teal}`, borderRadius: 12,
                padding: '26px 22px', boxShadow: '0 4px 16px rgba(20,32,29,.06)',
              }}>
                <h3 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '1.05rem', color: K.ink, margin: '0 0 10px' }}>
                  {d.titulo}
                </h3>
                <p style={{ fontSize: '.88rem', color: K.muted, lineHeight: 1.5, margin: 0 }}>{d.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* HERRAMIENTAS — dark band */}
      <section id="herramientas" style={{ padding: '72px 26px', background: '#fff', borderTop: `1px solid ${K.line}`, borderBottom: `1px solid ${K.line}` }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <div style={{
            background: `linear-gradient(135deg, ${K.ink} 0%, #2A302C 100%)`,
            borderRadius: 16, padding: '48px 40px',
          }}>
            <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(1.6rem,3.4vw,2.2rem)', color: '#fff', margin: '0 0 14px' }}>
              Con qué herramientas vas a trabajar
            </h2>
            <p style={{ color: 'rgba(255,255,255,.8)', fontSize: '1.05rem', maxWidth: 600, margin: '0 0 36px' }}>
              No te dejamos con la página en blanco. Te damos las herramientas y el respaldo del equipo para que te dediques a tu barrio.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
              {TOOLS.map(tool => (
                <div key={tool.nm} style={{
                  background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.12)',
                  borderRadius: 10, padding: '18px 16px',
                }}>
                  <div style={{ color: '#fff', fontWeight: 700, fontSize: '.92rem', marginBottom: 6 }}>{tool.nm}</div>
                  <div style={{ color: 'rgba(255,255,255,.7)', fontSize: '.82rem', lineHeight: 1.4 }}>{tool.ds}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* QUÉ OBTIENES */}
      <section id="que-obtienes" style={{ padding: '72px 26px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(1.6rem,3.4vw,2.2rem)', color: K.ink, margin: '0 0 14px' }}>
            Lo que obtienes
          </h2>
          <p style={{ color: K.muted, fontSize: '1.05rem', maxWidth: 600, margin: '0 0 40px' }}>
            Un trabajo que sí paga y que puede crecer. No es llenar contenido sin parar.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 20 }}>
            {PERKS.map(p => (
              <div key={p.titulo} style={{ background: '#fff', border: `1px solid ${K.line}`, borderRadius: 12, padding: '26px 22px' }}>
                <div style={{
                  width: 44, height: 44, borderRadius: 10, marginBottom: 16,
                  background: `linear-gradient(135deg, ${K.amarillo}, #e8a800)`,
                  color: K.ink, display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontWeight: 800, fontSize: '1.2rem',
                }}>
                  {p.ico}
                </div>
                <h3 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '1rem', color: K.ink, margin: '0 0 10px' }}>
                  {p.titulo}
                </h3>
                <p style={{ fontSize: '.88rem', color: K.muted, lineHeight: 1.5, margin: 0 }}>{p.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* A QUIÉN BUSCAMOS */}
      <section style={{ padding: '72px 26px', background: '#fff', borderTop: `1px solid ${K.line}`, borderBottom: `1px solid ${K.line}` }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(1.6rem,3.4vw,2.2rem)', color: K.ink, margin: '0 0 14px' }}>
            A quién buscamos
          </h2>
          <p style={{ color: K.muted, fontSize: '1.05rem', maxWidth: 640, margin: '0 0 40px' }}>
            No necesitas ser periodista ni tener estudios en marketing. Necesitas conocer tu comunidad, escribir claro y que te guste hablar con la gente.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 20 }}>
            {WHO.map(w => (
              <div key={w.titulo} style={{
                background: K.surface, borderRadius: 12, padding: '24px 20px',
                borderTop: `4px solid ${K.teal}`,
              }}>
                <h4 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '1rem', color: K.ink, margin: '0 0 8px' }}>{w.titulo}</h4>
                <p style={{ fontSize: '.88rem', color: K.muted, lineHeight: 1.5, margin: 0 }}>{w.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SEMANA TÍPICA */}
      <section style={{ padding: '72px 26px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(1.6rem,3.4vw,2.2rem)', color: K.ink, margin: '0 0 14px' }}>
            Cómo se ve una semana típica
          </h2>
          <p style={{ color: K.muted, fontSize: '1.05rem', maxWidth: 600, margin: '0 0 36px' }}>
            Así se ve una semana de verdad. Son más o menos 15 a 25 horas por semana cuando la comunidad ya está armada.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14 }}>
            {WEEK.map(w => (
              <div key={w.day} style={{ background: '#fff', borderRadius: 10, padding: '20px 18px', border: `1px solid ${K.line}` }}>
                <div style={{ fontSize: '.72rem', fontWeight: 800, color: K.teal, letterSpacing: '1px', textTransform: 'uppercase', marginBottom: 8 }}>
                  {w.day}
                </div>
                <h4 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '.96rem', color: K.ink, margin: '0 0 8px' }}>{w.titulo}</h4>
                <p style={{ fontSize: '.82rem', color: K.muted, lineHeight: 1.4, margin: 0 }}>{w.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* KPIs */}
      <section style={{ padding: '0 26px 72px' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(1.5rem,3vw,2rem)', color: K.ink, margin: '0 0 28px' }}>
            Cómo medimos cómo te va
          </h2>
          <div style={{
            background: K.surface, borderRadius: 12, padding: '28px 24px',
            display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 20,
          }}>
            {KPIS.map(k => (
              <div key={k.l} style={{ textAlign: 'center' }}>
                <div style={{ fontSize: '.72rem', color: K.muted, textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: 6 }}>
                  {k.l}
                </div>
                <div style={{ fontSize: '1.1rem', fontWeight: 800, color: K.ink }}>{k.v}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FORMULARIO */}
      <section id="aplicar" style={{ padding: '0 26px 80px' }}>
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
                  Revisamos cada solicitud personalmente y te respondemos por correo en máximo 2 días hábiles.
                </p>
                <p style={{ color: K.muted, lineHeight: 1.6, margin: '0 auto', maxWidth: 520, fontSize: '.92rem' }}>
                  Cuando la aprobemos te llega tu código a <strong style={{ color: K.ink }}>{email}</strong>, quedas como embajador
                  de tu barrio y entras a tu panel con ese mismo correo. Mientras tanto, el barrio no queda reservado.
                </p>
              </div>
            ) : (
              <>
                <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '1.8rem', color: K.ink, margin: '0 0 8px', textAlign: 'center' }}>
                  Aplica como Embajador de Barrio
                </h2>
                <p style={{ color: K.muted, fontSize: '.96rem', textAlign: 'center', marginBottom: 32 }}>
                  Un embajador por barrio. Revisamos cada solicitud antes de activarla: no quedas activo hasta que la aprobemos.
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
                      <label style={labelStyle}>Barrio que quieres representar</label>
                      <select required value={barrioId ?? ''} onChange={e => setBarrioId(e.target.value ? Number(e.target.value) : null)} style={{ ...inputStyle, cursor: 'pointer' }}>
                        <option value="">Selecciona tu barrio…</option>
                        {BARRIOS.filter(b => b.barrio_id !== null).map(b => {
                          const taken = ocupados.includes(b.barrio_id!)
                          return (
                            <option data-i18n-skip key={b.slug} value={b.barrio_id!} disabled={taken}>
                              {b.nombre}{taken ? ' (ocupado)' : ''}
                            </option>
                          )
                        })}
                      </select>
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label style={labelStyle}>Enlaces a tus redes o perfiles</label>
                      <input
                        required minLength={3} maxLength={500} value={redes} onChange={e => setRedes(e.target.value)}
                        placeholder="Instagram, TikTok, LinkedIn, grupo de WhatsApp del barrio… (pega los enlaces)"
                        style={inputStyle}
                      />
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label style={labelStyle}>Código que te gustaría (tu nombre o tu barrio)</label>
                      <input
                        required minLength={3} maxLength={30} value={codigoDeseado}
                        onChange={e => setCodigoDeseado(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                        placeholder="ej: laura-poblado"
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
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label style={labelStyle}>¿Por qué quieres ser el embajador de este barrio?</label>
                      <textarea
                        required minLength={10} maxLength={1000} value={motivacion} onChange={e => setMotivacion(e.target.value)}
                        placeholder="¿Qué tiene de especial tu barrio? ¿Quién vive allí? ¿Con qué historia local arrancarías el primer día?"
                        rows={3} style={{ ...inputStyle, resize: 'vertical' }}
                      />
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label style={labelStyle}>Experiencia relevante (opcional)</label>
                      <textarea
                        maxLength={1000} value={experiencia} onChange={e => setExperiencia(e.target.value)}
                        placeholder="Escritura, medios, marketing, inmobiliaria, organizaciones del barrio, ventas, cámara de comercio, lo que creas que sirve. Puedes pegar tu LinkedIn."
                        rows={3} style={{ ...inputStyle, resize: 'vertical' }}
                      />
                    </div>
                    <div style={{ gridColumn: '1 / -1', textAlign: 'center', marginTop: 8 }}>
                      <div style={{ marginBottom: 12, gridColumn: '1 / -1' }}><HabeasCheckbox checked={habeas} onChange={setHabeas} /></div>
                      <div style={{ marginBottom: 12, gridColumn: '1 / -1' }}><TerminosProgramaCheckbox programa="embajador" checked={terminos} onChange={setTerminos} /></div>
                      {error && <p style={{ color: K.coral, fontSize: '.88rem', marginBottom: 12 }}>{error}</p>}
                      <button
                        type="submit" disabled={loading || !habeas || !terminos}
                        style={{
                          background: loading ? K.muted : K.coral, color: '#fff',
                          border: 'none', fontWeight: 800, padding: '18px 48px',
                          borderRadius: 10, cursor: loading ? 'not-allowed' : 'pointer',
                          fontSize: '1.05rem', fontFamily: 'inherit',
                          boxShadow: loading ? 'none' : '0 8px 24px rgba(216,90,48,.28)',
                        }}
                      >
                        {loading ? 'Enviando…' : 'Enviar solicitud'}
                      </button>
                      <p style={{ fontSize: '.78rem', color: K.muted, margin: '12px 0 0' }}>
                        Revisamos cada solicitud personalmente. Sabrás de nosotros en 2 días hábiles.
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
