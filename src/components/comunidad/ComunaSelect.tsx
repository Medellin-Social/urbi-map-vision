import { useRouter } from '@tanstack/react-router'
import { useRef } from 'react'
import { useBarrio } from './BarrioContext'
import { K as TOKENS } from '@/design/tokens'

const K = TOKENS

// Selector comuna/municipio por sección. Reemplaza al <select> que vivía en el
// navbar: cada sección (eventos, negocios) lo monta en su barra de filtros.
// Navega a /<seccion>/<slug> sin recargar — misma mecánica que el click en el mapa
// de negocios, así los dos controles de esa página se comportan igual. La sección
// sale del primer segmento de la URL.
export function ComunaSelect({ section, onAbrir }: {
  section?: string
  /** Se llama una vez cuando el usuario va a elegir (pointerdown/foco): la página
   *  precarga ahí los datos de las otras zonas → el cambio se siente instantáneo. */
  onAbrir?: () => void
}) {
  const { barrio, barrios } = useBarrio()
  const abiertoRef = useRef(false)
  const abrir = () => { if (!abiertoRef.current) { abiertoRef.current = true; onAbrir?.() } }
  const byName     = (a: typeof barrios[number], b: typeof barrios[number]) => a.nombre.localeCompare(b.nombre, 'es')
  // Ocultos (Caldas, Copacabana) no se ofrecen — salvo que sea la zona actual (URL vieja).
  const visibles   = barrios.filter(b => !b.oculto || b.slug === barrio.slug)
  const medellin   = visibles.filter(b => b.grupo === 'Medellín').sort(byName)
  // 'todos' (Valle de Aburrá, opción agregada) va primero; el resto alfabético.
  const valleAbura = visibles.filter(b => b.grupo === 'Valle de Aburrá')
    .sort((a, b) => (a.slug === 'todos' ? -1 : b.slug === 'todos' ? 1 : byName(a, b)))

  const router = useRouter()
  function onChange(slug: string) {
    const seg = section ?? window.location.pathname.split('/').filter(Boolean)[0] ?? 'eventos'
    // Navegación dentro de la app (sin recargar): la página sigue montada, solo cambia
    // la zona. Se conservan los filtros de la URL (?cat=…&wa=1) al cambiar de zona.
    router.history.push(`/${seg}/${slug}${window.location.search}`)
  }

  // Caret ▾ teal como background (appearance:none borra el nativo). Sin él el
  // select se leía como texto estático, no como filtro.
  const caret = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 10 10'%3E%3Cpath d='M2 3.5 5 6.5 8 3.5' stroke='%23085041' stroke-width='1.6' fill='none' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")`

  return (
    <select
      data-tour="barrio-select"
      aria-label="Comuna o municipio"
      value={barrio.slug}
      onPointerDown={abrir}
      onFocus={abrir}
      onChange={e => onChange(e.target.value)}
      style={{
        border: `1.5px solid ${K.teal}`, background: `${K.tealLight} ${caret} no-repeat right 11px center`,
        color: K.tealDeep,
        fontWeight: 700, fontSize: 13, padding: '8px 30px 8px 13px', borderRadius: 10,
        cursor: 'pointer', fontFamily: 'inherit', maxWidth: 220,
        WebkitAppearance: 'none', appearance: 'none',
      }}
    >
      <optgroup label="── Medellín ──">
        {medellin.map(b => (
          <option key={b.slug} value={b.slug} data-i18n-skip>📍 {b.nombre}</option>
        ))}
      </optgroup>
      <optgroup label="── Valle de Aburrá ──">
        {valleAbura.map(b => (
          <option key={b.slug} value={b.slug} data-i18n-skip>📍 {b.nombre}</option>
        ))}
      </optgroup>
    </select>
  )
}
