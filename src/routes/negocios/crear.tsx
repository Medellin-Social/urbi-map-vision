import { seo } from '@/lib/seo'
import { createFileRoute } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { BuyLink, precioPlan } from '@/components/ventas/ProductCta'
import { useState } from 'react'
import { API_ENDPOINTS } from '@/config/api'
import { apiFetch, getToken } from '@/lib/apiClient'
import { ComunidadLayout } from '@/components/comunidad/ComunidadLayout'
import { ReferralCodeField } from '@/components/ReferralCodeField'
import { FotoUpload } from '@/components/FotoUpload'
import { ComunaBarrioSelect } from '@/components/ComunaBarrioSelect'
import { SERVICIOS_PROPIETARIO, categoriaNegocioLabel } from '@/lib/categorias_comunidad'
import { esDeConsumo, GRUPOS } from '@/lib/descubre'
import { K as TOKENS } from '@/design/tokens'

export const Route = createFileRoute('/negocios/crear')({
  component: CrearNegocioPage,
  head: () => seo({ title: 'Registra tu negocio · Medellín Social', description: 'Aparece ante propietarios y agentes de tu zona que necesitan arreglos, mudanzas o cerrajería. Es gratis: lo revisamos y aparece en el mapa.', path: '/negocios/crear' }),
})

const K = TOKENS

function CrearNegocioPage() {
  const loggedIn = !!getToken()
  const qc = useQueryClient()

  const [nombre, setNombre] = useState('')
  const [categoria, setCategoria] = useState('')
  const consumo = esDeConsumo(categoria) // sale en Descubre; los demás, en el directorio para propietarios
  const [servicioOtro, setServicioOtro] = useState('')
  const [barrioId, setBarrioId] = useState<number | null>(null)
  const [descripcion, setDescripcion] = useState('')
  const [direccion, setDireccion] = useState('')
  const [telefono, setTelefono] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [instagram, setInstagram] = useState('')
  const [website, setWebsite] = useState('')
  const [fotoUrl, setFotoUrl] = useState('')

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const [creado, setCreado] = useState<{ id: number; planes_aplicados?: string[]; pago_en_revision?: boolean } | null>(null)

  // El barrio REAL (no la comuna) se elige en <ComunaBarrioSelect>: de ahí sale el pin del mapa.

  const inputStyle: React.CSSProperties = {
    width: '100%', padding: '12px 14px', border: `1px solid ${K.line}`, borderRadius: 8,
    fontSize: '.96rem', fontFamily: 'inherit', background: '#fff', color: K.ink,
    outline: 'none', boxSizing: 'border-box',
  }
  const labelStyle: React.CSSProperties = {
    display: 'block', fontSize: '.75rem', fontWeight: 700, color: K.ink,
    marginBottom: 6, textTransform: 'uppercase', letterSpacing: '.4px',
  }
  const hint: React.CSSProperties = { fontSize: '.74rem', color: K.muted, margin: '5px 0 0' }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!telefono.trim() && !whatsapp.trim()) {
      setError('Deja al menos un teléfono o un WhatsApp: es como te van a contactar.')
      return
    }
    setLoading(true); setError('')
    try {
      const r = await apiFetch<{ id: number; planes_aplicados?: string[]; pago_en_revision?: boolean }>(API_ENDPOINTS.crearNegocio, {
        method: 'POST',
        body: JSON.stringify({
          nombre: nombre.trim(),
          categoria,
          servicio_otro: categoria === 'otro' ? servicioOtro.trim() : null,
          barrio_id: barrioId,
          descripcion: descripcion.trim() || null,
          direccion: direccion.trim() || null,
          telefono: telefono.trim() || null,
          whatsapp: whatsapp.trim() || null,
          instagram: instagram.trim() || null,
          website: website.trim() || null,
          foto_url: fotoUrl.trim() || null,
        }),
      })
      // El botón de pago manda ESTE negocio al checkout (tienda_id), sin esperar otra consulta.
      setCreado(r)
      void qc.invalidateQueries({ queryKey: ['mis-negocios'] })
      setSuccess(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No pudimos enviar tu registro. Intenta de nuevo.')
    } finally {
      setLoading(false)
    }
  }

  const card: React.CSSProperties = {
    background: '#fff', borderRadius: 16, padding: 'clamp(20px, 5vw, 40px) clamp(16px, 5vw, 36px)',
    border: `1px solid ${K.line}`, boxShadow: '0 8px 32px rgba(20,32,29,.07)',
  }

  return (
    <ComunidadLayout>
      <section style={{ padding: 'clamp(32px, 8vw, 56px) clamp(14px, 4vw, 26px) 72px', background: K.paper, minHeight: '70vh' }}>
        <div style={{ maxWidth: 720, margin: '0 auto' }}>
          <p style={{ color: K.teal, fontWeight: 700, fontSize: '.78rem', textTransform: 'uppercase', letterSpacing: '1.5px', margin: '0 0 8px' }}>
            Para negocios de Medellín
          </p>
          <h1 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(1.8rem,4vw,2.6rem)', color: K.ink, margin: '0 0 10px' }}>
            Registra tu negocio
          </h1>
          <p style={{ color: K.muted, fontSize: '1.02rem', margin: '0 0 28px', lineHeight: 1.5 }}>
            Restaurantes, cafés, bienestar y tiendas salen en Descubre, donde buscan visitantes y vecinos. Los servicios
            para el hogar salen en el directorio para propietarios y agentes. Es gratis: lo revisamos antes de publicarlo.
            {' '}<a href="/negocios/unirse#planes" style={{ color: K.coral, fontWeight: 700, textDecoration: 'none' }}>¿Quieres salir destacado? Ver planes →</a>
          </p>

          {!loggedIn ? (
            <div style={{ ...card, textAlign: 'center' }}>
              <div style={{ fontSize: 42, marginBottom: 14 }}>🔒</div>
              <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '1.4rem', color: K.ink, margin: '0 0 10px' }}>
                Inicia sesión para registrar tu negocio
              </h2>
              <p style={{ color: K.muted, marginBottom: 20 }}>Necesitas una cuenta para publicar y luego ver el estado de tu registro.</p>
              <a href="/register?redirect=/negocios/crear" style={{
                display: 'inline-block', background: K.coral, color: '#fff', fontWeight: 800,
                padding: '13px 32px', borderRadius: 10, textDecoration: 'none',
              }}>
                Crear mi cuenta gratis →
              </a>
              <p style={{ margin: '14px 0 0', fontSize: '.9rem' }}>
                <a href="/login?redirect=/negocios/crear" style={{ color: K.coral, fontWeight: 700, textDecoration: 'none' }}>Ya tengo cuenta: iniciar sesión</a>
              </p>
            </div>
          ) : success ? (
            <div style={{ ...card, textAlign: 'center' }}>
              <div style={{ fontSize: 48, marginBottom: 16 }}>🎉</div>
              <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '1.7rem', color: K.ink, margin: '0 0 12px' }}>
                ¡Recibimos tu negocio!
              </h2>
              <p style={{ color: K.muted, lineHeight: 1.6 }}>
                Queda pendiente de aprobación. Cuando lo aprobemos te avisamos por correo y aparece en {consumo ? 'Descubre' : 'el mapa de tu zona'}.
              </p>
              {creado?.planes_aplicados?.length ? (
                <p data-testid="pago-aplicado" style={{ color: K.ink, fontWeight: 700, margin: '20px 0 0', lineHeight: 1.5 }}>
                  Tu pago ya quedó aplicado a este negocio. No tienes que pagar de nuevo: el plan se muestra apenas lo aprobemos.
                </p>
              ) : creado?.pago_en_revision ? (
                <p data-testid="pago-en-revision" style={{ color: K.ink, fontWeight: 700, margin: '20px 0 0', lineHeight: 1.5 }}>
                  Recibimos tu pago. Lo estamos ligando a este negocio y te confirmamos por correo. No tienes que pagar de nuevo.
                </p>
              ) : (
                <>
              <p style={{ color: K.ink, fontWeight: 700, margin: '20px 0 12px' }}>¿Quieres salir primero en tu zona? Actívalo ahora:</p>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
                <BuyLink plan="business_pro" origen="crear-gracias" tiendaId={creado?.id} style={{ background: K.coral, color: '#fff', fontWeight: 800, padding: '12px 22px', borderRadius: 10, textDecoration: 'none' }}>
                  Destacar mi negocio · {precioPlan('business_pro')}/mes →
                </BuyLink>
                <BuyLink plan="deal" origen="crear-gracias" tiendaId={creado?.id} style={{ color: K.coral, fontWeight: 800, padding: '12px 22px', borderRadius: 10, textDecoration: 'none', boxShadow: `inset 0 0 0 2px ${K.coral}` }}>
                  Publicar una oferta · {precioPlan('deal')}/mes
                </BuyLink>
              </div>
              <a href="/negocios/unirse#planes" style={{ display: 'inline-block', marginTop: 14, color: K.muted, fontWeight: 600, fontSize: '.88rem' }}>
                Ver qué incluye cada plan
              </a>
                </>
              )}
            </div>
          ) : (
            <div style={card}>
              <form onSubmit={handleSubmit}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 16 }}>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label style={labelStyle}>Nombre del negocio *</label>
                    <input required minLength={2} maxLength={120} value={nombre} onChange={e => setNombre(e.target.value)} placeholder="ej. Plomería Don Jorge" style={inputStyle} />
                  </div>

                  <div>
                    <label style={labelStyle}>Categoría *</label>
                    <select required value={categoria} onChange={e => setCategoria(e.target.value)} style={{ ...inputStyle, cursor: 'pointer' }}>
                      <option value="">¿Qué ofreces?</option>
                      {GRUPOS.filter(g => g.id !== 'hogar').map(g => (
                        <optgroup key={g.id} label={g.es}>
                          {g.categorias.map(c => <option key={c} value={c}>{categoriaNegocioLabel(c, 'es')}</option>)}
                        </optgroup>
                      ))}
                      <optgroup label="Servicios del hogar">
                        {SERVICIOS_PROPIETARIO.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
                        <option value="otro">Otro servicio (especifica cuál)</option>
                      </optgroup>
                    </select>
                    {categoria && categoria !== 'otro' && !consumo && <p style={hint}>{SERVICIOS_PROPIETARIO.find(s => s.key === categoria)?.desc}</p>}
                  </div>
                  {categoria === 'otro' && (
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label style={labelStyle}>¿Qué servicio ofreces? *</label>
                      <input required minLength={2} maxLength={80} value={servicioOtro} onChange={e => setServicioOtro(e.target.value)}
                        placeholder="ej. Pintura de fachadas" style={inputStyle} />
                    </div>
                  )}
                  <ComunaBarrioSelect required value={barrioId} onChange={setBarrioId} labelStyle={labelStyle} inputStyle={inputStyle}
                    hint={<p style={hint}>Ahí sale tu pin en el mapa.</p>} />

                  <div style={{ gridColumn: '1 / -1' }}>
                    <label style={labelStyle}>Descripción: ¿qué haces?</label>
                    <textarea value={descripcion} onChange={e => setDescripcion(e.target.value)} rows={3} maxLength={2000}
                      placeholder="ej. Destapes, fugas y calentadores a gas. Atendemos urgencias el mismo día." style={{ ...inputStyle, resize: 'vertical' }} />
                  </div>

                  <div style={{ gridColumn: '1 / -1' }}>
                    <label style={labelStyle}>Dirección</label>
                    <input value={direccion} onChange={e => setDireccion(e.target.value)} maxLength={200} placeholder="Calle 10 # 40-20" style={inputStyle} />
                  </div>

                  <div>
                    <label style={labelStyle}>WhatsApp</label>
                    <input type="tel" value={whatsapp} onChange={e => setWhatsapp(e.target.value)} maxLength={30} placeholder="+57 310…" style={inputStyle} />
                    <p style={hint}>Es el botón principal de tu tarjeta.</p>
                  </div>
                  <div>
                    <label style={labelStyle}>Teléfono</label>
                    <input type="tel" value={telefono} onChange={e => setTelefono(e.target.value)} maxLength={30} placeholder="+57 604…" style={inputStyle} />
                    <p style={hint}>Al menos uno de los dos (WhatsApp o teléfono).</p>
                  </div>

                  <div>
                    <label style={labelStyle}>Instagram</label>
                    <input value={instagram} onChange={e => setInstagram(e.target.value)} maxLength={100} placeholder="@tunegocio" style={inputStyle} />
                  </div>
                  <div>
                    <label style={labelStyle}>Sitio web</label>
                    <input type="url" value={website} onChange={e => setWebsite(e.target.value)} placeholder="https://…" style={inputStyle} />
                  </div>

                  <div style={{ gridColumn: '1 / -1' }}>
                    <FotoUpload endpoint={API_ENDPOINTS.subirFotoNegocio} value={fotoUrl} onChange={setFotoUrl}
                      label="Foto de tu negocio" labelStyle={labelStyle} inputStyle={inputStyle} />
                  </div>

                  <div style={{ gridColumn: '1 / -1' }}>
                    <ReferralCodeField />
                  </div>

                  <div style={{ gridColumn: '1 / -1', textAlign: 'center', marginTop: 8 }}>
                    {error && <p role="alert" style={{ color: K.coral, fontSize: '.88rem', marginBottom: 12 }}>{error}</p>}
                    <button type="submit" disabled={loading} style={{
                      background: loading ? K.muted : K.coral, color: '#fff', border: 'none',
                      fontWeight: 800, padding: '16px 44px', borderRadius: 10,
                      cursor: loading ? 'not-allowed' : 'pointer', fontSize: '1.02rem', fontFamily: 'inherit',
                    }}>
                      {loading ? 'Enviando…' : 'Registrar negocio →'}
                    </button>
                    <p style={{ fontSize: '.78rem', color: K.muted, margin: '12px 0 0' }}>
                      Revisamos cada negocio antes de publicarlo.
                    </p>
                  </div>
                </div>
              </form>
            </div>
          )}
        </div>
      </section>
    </ComunidadLayout>
  )
}
