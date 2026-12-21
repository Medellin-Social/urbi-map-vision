import { useQuery } from '@tanstack/react-query'
import { API_BASE_URL } from '@/config/api'
import { useLang } from '@/lib/i18n'

// Artículos editoriales del blog de GHL ("Medellín Social"), servidos por /api/v1/blog.
// Solo llegan posts PUBLISHED; los programados aparecen solos cuando GHL los publica.
// Bilingüe: la API devuelve la versión del idioma activo (o la otra si aún no existe);
// `key` es el slug canónico (sin "-es") y es la URL en ambos idiomas.
export interface BlogFeature {
  id: string
  key: string
  lang: 'es' | 'en'
  slug: string
  title: string
  description: string
  image_url: string | null
  image_alt: string
  published_at: string | null
  tags: string[]
  /** Autor (autor del post en GHL o tag `author-<nombre>`); null = redacción de Medellín Social. */
  author?: string | null
  /** Comuna del artículo (tag `comuna-<n>-<slug>`). */
  comuna?: { numero: number; tag: string } | null
  /** Tags visibles: barrios y temas (sin los de sistema). */
  topics?: string[]
}

export interface BlogFeatureFull extends BlogFeature {
  html: string
  languages: string[]
}

export function useBlogFeatures(limit = 30, tag?: string) {
  const { lang } = useLang()
  return useQuery<BlogFeature[]>({
    queryKey: ['blog-features', limit, tag ?? null, lang],
    queryFn: async () => {
      const sp = new URLSearchParams({ limit: String(limit), lang })
      if (tag) sp.set('tag', tag)
      const res = await fetch(`${API_BASE_URL}/blog/posts?${sp}`)
      // Error = throw: React Query conserva los datos que ya tenía y reintenta.
      if (!res.ok) throw new Error(`blog ${res.status}`)
      const data = await res.json()
      return data.posts ?? []
    },
    staleTime: 10 * 60 * 1000,
  })
}

export function useBlogFeature(slug: string) {
  const { lang } = useLang()
  return useQuery<BlogFeatureFull | null>({
    queryKey: ['blog-feature', slug, lang],
    queryFn: async () => {
      const res = await fetch(`${API_BASE_URL}/blog/posts/${encodeURIComponent(slug)}?lang=${lang}`)
      if (res.status === 404) return null
      if (!res.ok) throw new Error(`blog ${res.status}`)
      return res.json()
    },
    staleTime: 10 * 60 * 1000,
  })
}
