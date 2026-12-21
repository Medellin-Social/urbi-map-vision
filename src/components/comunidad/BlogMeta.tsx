import { Link } from '@tanstack/react-router'
import { K } from '@/design/tokens'
import { BARRIOS } from './BarrioContext'
import { BARRIO_SLUGS } from '@/lib/barrioSlugs'
import { useT } from '@/lib/i18n'
import type { BlogFeature } from '@/hooks/useBlogFeatures'

// Autor, comuna, barrios y temas de un artículo del blog (pedido de Ken, 15-dic-2026).
// Los datos salen de los tags del post en GHL (ver _clasificar en api/routers/blog_ghl.py).
// Cada etiqueta lleva a /blog?tag=<tag>, que lista los artículos con ese tag.

/** "parque-lleras" → "Parque Lleras" (los tags son slugs; el nombre real no viaja). */
export function etiquetaTag(tag: string): string {
  return tag.split('-').filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
}

export interface PartesArticulo {
  autor: string
  comuna: { nombre: string; tag: string } | null
  barrios: string[]
  temas: string[]
}

export function partesDelArticulo(post: Pick<BlogFeature, 'author' | 'comuna' | 'topics'>): PartesArticulo {
  const c = post.comuna ?? null
  const deLista = c ? BARRIOS.find((b) => b.grupo === 'Medellín' && b.cd_comuna === c.numero) : undefined
  const nombreComuna = c ? (deLista?.nombre ?? etiquetaTag(c.tag.replace(/^comuna-\d+-/, ''))) : ''
  const barrios: string[] = []
  const temas: string[] = []
  for (const t of post.topics ?? []) {
    const esBarrio = t in BARRIO_SLUGS || BARRIOS.some((b) => b.slug === t)
    ;(esBarrio ? barrios : temas).push(t)
  }
  return {
    autor: post.author || 'Medellín Social',
    comuna: c ? { nombre: nombreComuna, tag: c.tag } : null,
    barrios, temas,
  }
}

const chip = (bg: string, color: string) => ({
  display: 'inline-block', fontFamily: K.sans, fontSize: '.72rem', fontWeight: 700, lineHeight: 1,
  padding: '5px 9px', borderRadius: 999, background: bg, color, textDecoration: 'none', whiteSpace: 'nowrap' as const,
})

/** `links=false` dentro de una tarjeta que ya es un enlace (no se anidan <a>). */
export function BlogMeta({ post, links = true, max = 6 }: { post: BlogFeature; links?: boolean; max?: number }) {
  const t = useT()
  const p = partesDelArticulo(post)
  const items: { tag: string; label: string; bg: string; color: string }[] = []
  if (p.comuna) items.push({ tag: p.comuna.tag, label: `${t('Comuna', 'Comuna')} · ${p.comuna.nombre}`, bg: K.ink, color: '#fff' })
  for (const b of p.barrios) items.push({ tag: b, label: etiquetaTag(b), bg: '#E3F1EA', color: K.tealDeep })
  for (const s of p.temas) items.push({ tag: s, label: `#${etiquetaTag(s)}`, bg: K.surface, color: K.muted })
  return (
    <div data-i18n-skip style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span style={{ fontFamily: K.sans, fontSize: '.78rem', fontWeight: 700, color: K.tealDeep }}>
        {t('Por', 'By')} {p.autor}
      </span>
      {items.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {items.slice(0, max).map((it) => links
            ? <Link key={it.tag} to="/blog" search={{ tag: it.tag }} style={chip(it.bg, it.color)}>{it.label}</Link>
            : <span key={it.tag} style={chip(it.bg, it.color)}>{it.label}</span>)}
        </div>
      )}
    </div>
  )
}
