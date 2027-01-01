import { useId, useMemo, useState, type CSSProperties } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '@/lib/apiClient'
import { useT } from '@/lib/i18n'
import { API_ENDPOINTS } from '@/config/api'

// Elegir el barrio en dos pasos (pedido de Ken, igual que en la barra del mapa): primero la comuna
// (o el municipio) y, solo cuando ya hay una, aparece la lista de sus barrios. Lo usan los
// formularios de crear evento y crear negocio.

// Municipios donde hoy se muestra contenido (el endpoint de barrios también trae Panamá).
const VALLE = new Set(['MEDELLIN', 'BELLO', 'ENVIGADO', 'ITAGUI', 'SABANETA', 'LA ESTRELLA', 'CALDAS', 'COPACABANA', 'GIRARDOTA', 'BARBOSA'])
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim()
const titulo = (s: string) => s.toLowerCase().replace(/(^|\s)\p{L}/gu, c => c.toUpperCase())

interface BarrioForm { id: number; nombre: string; municipio: string; comuna: string }
interface Zona { key: string; nombre: string; esMedellin: boolean; barrios: BarrioForm[] }

export function ComunaBarrioSelect({ value, onChange, required = false, labelStyle, inputStyle, hint }: {
  value: number | null
  onChange: (barrioId: number | null) => void
  required?: boolean
  labelStyle: CSSProperties
  inputStyle: CSSProperties
  /** Texto de ayuda bajo la lista de barrios. */
  hint?: React.ReactNode
}) {
  const { data: barriosRaw, isLoading } = useQuery<BarrioForm[]>({
    queryKey: ['barrios-form'],
    queryFn: () => apiFetch<BarrioForm[]>(API_ENDPOINTS.listingsPropiosBarriosForm, { skipAuth: true }),
    staleTime: 60 * 60 * 1000,
  })

  const zonas = useMemo<Zona[]>(() => {
    const m = new Map<string, Zona>()
    for (const b of barriosRaw ?? []) {
      if (!VALLE.has(norm(b.municipio))) continue
      const esMedellin = norm(b.municipio) === 'MEDELLIN'
      const key = esMedellin ? `c:${b.comuna}` : `m:${b.municipio}`
      let z = m.get(key)
      if (!z) { z = { key, nombre: titulo(esMedellin ? b.comuna : b.municipio), esMedellin, barrios: [] }; m.set(key, z) }
      z.barrios.push(b)
    }
    return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  }, [barriosRaw])

  // Comuna elegida. Si ya hay un barrio (p. ej. el formulario lo traía), arranca en su comuna.
  const t = useT()
  const id = useId()
  const [zonaKey, setZonaKey] = useState<string>('')
  const zonaDelValor = value != null ? zonas.find(z => z.barrios.some(b => b.id === value))?.key ?? '' : ''
  const activa = zonaKey || zonaDelValor
  const zona = zonas.find(z => z.key === activa) ?? null
  const selStyle: CSSProperties = { ...inputStyle, cursor: 'pointer' }

  return (
    <>
      <div>
        <label htmlFor={`${id}c`} style={labelStyle}>{t('Comuna o municipio', 'Comuna or municipality')}{required ? ' *' : ''}</label>
        <select
          id={`${id}c`}
          required={required}
          value={activa}
          disabled={isLoading}
          onChange={e => { setZonaKey(e.target.value); onChange(null) }}
          style={selStyle}
          data-testid="zona-comuna"
        >
          <option value="">{isLoading ? t('Cargando…', 'Loading…') : t('Selecciona la comuna…', 'Choose the comuna…')}</option>
          <optgroup label={t('Comunas de Medellín', 'Medellín comunas')}>
            {zonas.filter(z => z.esMedellin).map(z => <option data-i18n-skip key={z.key} value={z.key}>{z.nombre}</option>)}
          </optgroup>
          <optgroup label={t('Otros municipios', 'Other municipalities')}>
            {zonas.filter(z => !z.esMedellin).map(z => <option data-i18n-skip key={z.key} value={z.key}>{z.nombre}</option>)}
          </optgroup>
        </select>
      </div>
      {zona && (
        <div>
          <label htmlFor={`${id}b`} style={labelStyle}>{t('Barrio', 'Neighborhood')}{required ? ' *' : ''}</label>
          <select
            id={`${id}b`}
            required={required}
            value={value ?? ''}
            onChange={e => onChange(e.target.value ? Number(e.target.value) : null)}
            style={selStyle}
            data-testid="zona-barrio"
          >
            <option value="">{t('Selecciona el barrio…', 'Choose the neighborhood…')}</option>
            {zona.barrios.map(b => <option data-i18n-skip key={b.id} value={b.id}>{titulo(b.nombre)}</option>)}
          </select>
          {hint}
        </div>
      )}
    </>
  )
}
