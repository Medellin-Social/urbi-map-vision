import { K as TOKENS } from "@/design/tokens";
import type { CSSProperties } from "react";
import { Wordmark } from "@/components/Wordmark";
import { useRouterState } from "@tanstack/react-router";
import { BuyLink, precioPlan } from "@/components/ventas/ProductCta";
import { CERT_PAGO } from "@/components/agentes/RealtorUpsell";
import { PRECIOS_USD, usd } from "@/lib/agentProgram";
import { useRolCuenta } from "@/hooks/useRolCuenta";
import { ctasAgente } from "@/lib/rolCuenta";
const K = TOKENS;

export function ComunidadFooter({ lang }: { lang: 'es' | 'en' }) {
  const t = (es: string, en: string) => lang === 'es' ? es : en
  // Cada cuenta ve solo lo suyo: sin «Suscríbete» si ya tiene cuenta, sin «Soy agente» si ya es agente.
  const rol = useRolCuenta()

  const secciones = [
    [t('Descubre Medellín', 'Discover Medellín'), '/descubre'],
    [t('Eventos', 'Events'), '/eventos/todos'],
    [t('Negocios', 'Businesses'), '/local-business/el-poblado'],
    ['Real Estate', '/map'],
    ['Blog', '/blog'],
  ]

  const participa: [string, string][] = [
    ...(rol.verSuscripcion ? [[t('Suscribirte gratis', 'Subscribe free'), '/suscribirse'] as [string, string]] : []),
    [t('¿Qué puedes hacer aquí?', 'What can you do here?'), '/para'],
    [t('Planes y precios', 'Plans & pricing'), '/planes'],
    [t('Lista tu negocio', 'List your business'), '/negocios/unirse'],
    [t('Ingresa tu evento', 'Submit your event'), '/eventos/crear'],
    [t('Vende o arrienda tu propiedad', 'List your property'), '/vender'],
    [t('Sé Embajador del Barrio', 'Become an Ambassador'), '/embajador'],
    [t('Programa de Afiliados', 'Affiliate Program'), '/afiliado'],
    ...(rol.verRegistroAgente ? [[t('Soy agente inmobiliario', "I'm a real estate agent"), '/agentes/programa'] as [string, string]] : []),
    ...(rol.esAgente ? [[t('Mi programa de agente', 'My agent program'), '/agentes/mi-programa'] as [string, string]] : []),
    [t('Guía de estados de agentes', 'Agent status guide'), '/agentes/estados'],
  ]
  const ctas = ctasAgente(rol, t)

  // Franja de venta en todo el sitio. No se repite donde ya hay un flujo de compra o un formulario.
  const ruta = useRouterState({ select: (s) => s.location.pathname })
  const sinFranja = /^\/(planes|para|negocios|login|register|suscribirse|admin|realtor)(\/|$)|^\/agentes\/(registro|certificacion|mi-programa)/.test(ruta)
  const mes = t('/mes', '/mo')
  const chip: CSSProperties = {
    display: 'inline-block', borderRadius: 999, padding: '9px 16px', fontWeight: 800, fontSize: '.86rem',
    textDecoration: 'none', whiteSpace: 'nowrap',
  }
  const chipLleno: CSSProperties = { ...chip, background: K.amarillo, color: K.ink }
  const chipLinea: CSSProperties = { ...chip, color: '#fff', boxShadow: 'inset 0 0 0 1.5px rgba(255,255,255,.6)' }
  const ojo: CSSProperties = { fontSize: '.72rem', fontWeight: 800, letterSpacing: '1.4px', textTransform: 'uppercase', color: K.amarillo, marginBottom: 8 }

  return (
    <>
    {!sinFranja && (
      <aside data-testid="franja-ventas" aria-label={t('Planes para negocios y agentes', 'Plans for businesses and agents')}
        style={{ background: '#111418', color: '#fff', padding: '26px 26px', borderBottom: '1px solid rgba(255,255,255,.12)' }}>
        <div className="franja-ventas" style={{ maxWidth: 1200, margin: '0 auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 24 }}>
          <div>
            <div style={ojo}>{t('Para negocios locales', 'For local businesses')}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <BuyLink plan="deal" origen="pie" style={chipLleno}>{t(`Publicar una oferta · ${precioPlan('deal')}${mes}`, `Publish a deal · ${precioPlan('deal')}${mes}`)} →</BuyLink>
              <BuyLink plan="business_pro" origen="pie" style={chipLinea}>{t(`Destacar mi negocio · ${precioPlan('business_pro')}${mes}`, `Feature my business · ${precioPlan('business_pro')}${mes}`)}</BuyLink>
            </div>
          </div>
          {rol.verRegistroAgente && (
            <div>
              <div style={ojo}>{t('Para agentes inmobiliarios', 'For real estate agents')}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <a href={CERT_PAGO} data-testid="pie-certificarme" style={chipLleno}>{t(`Certificarme · ${usd(PRECIOS_USD.cert_cuota)} + ${usd(PRECIOS_USD.cert_mensual)}${mes}`, `Get certified · ${usd(PRECIOS_USD.cert_cuota)} + ${usd(PRECIOS_USD.cert_mensual)}${mes}`)} →</a>
                <a href="/planes/featured-realtor#zona" style={chipLinea}>{t('Ser el agente preferente de mi zona', 'Be my area’s preferred agent')}</a>
              </div>
            </div>
          )}
          {/* Agente: solo lo que aún no tiene (o su solicitud, si todavía no está activo). */}
          {rol.esAgente && ctas.length > 0 && (
            <div>
              <div style={ojo}>{t('Para agentes inmobiliarios', 'For real estate agents')}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                {ctas.map((c, k) => (
                  <a key={c.id} href={c.href} data-testid={c.id === 'certificado' ? 'pie-certificarme' : `pie-${c.id}`} style={k === 0 ? chipLleno : chipLinea}>{c.texto}</a>
                ))}
              </div>
            </div>
          )}
        </div>
      </aside>
    )}
    <footer style={{ background: K.ink, color: '#C9D9CE', padding: '0 26px 30px' }}>
      {/* Franja tricolor a todo el ancho, igual que bajo el navbar */}
      <div aria-hidden="true" style={{ display: 'flex', height: 3, margin: '0 -26px 46px' }}>
        <i style={{ flex: 2, background: K.amarillo }} />
        <i style={{ flex: 1, background: K.azul }} />
        <i style={{ flex: 1, background: K.rojo }} />
      </div>
      <div className="footer-grid" style={{
        display: 'grid',
        gridTemplateColumns: '1.4fr 1fr 1fr 1fr',
        gap: 34, maxWidth: 1200, margin: '0 auto',
      }}>
        <div className="footer-brand">
          <div style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '1.8rem', color: '#fff', letterSpacing: -1 }}>
            <Wordmark paper={K.ink} oscuro />
          </div>
          <p style={{ marginTop: 12, fontSize: '.9rem', lineHeight: 1.55, maxWidth: 300 }}>
            {t(
              'Tu ciudad, tu barrio, tu historia — la plaza digital de Medellín.',
              'Your city, your barrio, your story — the digital town square for Medellín.',
            )}
          </p>
        </div>
        <div>
          <h5 style={{ color: '#fff', fontSize: '.78rem', textTransform: 'uppercase', letterSpacing: '1.8px', marginBottom: 14, margin: '0 0 14px' }}>
            {t('Secciones', 'Sections')}
          </h5>
          {secciones.map(([label, href]) => (
            <a key={label} href={href} className="footer-link" style={{ display: 'block', padding: '5px 0', fontSize: '.9rem', color: '#C9D9CE', textDecoration: 'none' }}>
              {label}
            </a>
          ))}
        </div>
        <div>
          <h5 style={{ color: '#fff', fontSize: '.78rem', textTransform: 'uppercase', letterSpacing: '1.8px', margin: '0 0 14px' }}>
            Barrios
          </h5>
          {['El Poblado', 'Laureles', 'Envigado', 'Sabaneta'].map(b => (
            <a key={b} href={`/eventos/${b.toLowerCase().replace(' ', '-')}`} className="footer-link" style={{ display: 'block', padding: '5px 0', fontSize: '.9rem', color: '#C9D9CE', textDecoration: 'none' }}>
              {b}
            </a>
          ))}
        </div>
        <div>
          <h5 style={{ color: '#fff', fontSize: '.78rem', textTransform: 'uppercase', letterSpacing: '1.8px', margin: '0 0 14px' }}>
            {t('Participa', 'Get Involved')}
          </h5>
          {participa.map(([label, href]) => (
            <a key={label} href={href} className="footer-link" style={{ display: 'block', padding: '5px 0', fontSize: '.9rem', color: '#C9D9CE', textDecoration: 'none' }}>
              {label}
            </a>
          ))}
        </div>
      </div>
      <div style={{
        maxWidth: 1200, margin: '30px auto 0', paddingTop: 20,
        borderTop: '1px solid rgba(255,255,255,.12)',
        fontSize: '.8rem', display: 'flex', justifyContent: 'space-between',
        flexWrap: 'wrap', gap: 10, opacity: .8,
      }}>
        <span>© 2026 Medellín Social · {t('una plataforma comunitaria', 'a community platform')}</span>
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
          <a href="/terminos" className="footer-link" style={{ color: '#C9D9CE', textDecoration: 'none' }}>{t('Términos', 'Terms')}</a>
          <a href="/politica-privacidad" className="footer-link" style={{ color: '#C9D9CE', textDecoration: 'none' }}>{t('Privacidad', 'Privacy')}</a>
          <a href="/politica-cookies" className="footer-link" style={{ color: '#C9D9CE', textDecoration: 'none' }}>Cookies</a>
          <span>medellin.social</span>
        </span>
      </div>
    </footer>
    </>
  )
}
