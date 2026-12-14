import { useQuery } from '@tanstack/react-query'
import { API_BASE_URL } from '@/config/api'

// Artículos editoriales del blog de GHL ("Medellín Social"), servidos por /api/v1/blog.
// Solo llegan posts PUBLISHED; los programados aparecen solos cuando GHL los publica.
export interface BlogFeature {
  id: string
  slug: string
  title: string
  description: string
  image_url: string | null
  image_alt: string
  published_at: string | null
  tags: string[]
}

export interface BlogFeatureFull extends BlogFeature {
  html: string
}

export function useBlogFeatures(limit = 30, tag?: string) {
  return useQuery<BlogFeature[]>({
    queryKey: ['blog-features', limit, tag ?? null],
    queryFn: async () => {
      const sp = new URLSearchParams({ limit: String(limit) })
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
  return useQuery<BlogFeatureFull | null>({
    queryKey: ['blog-feature', slug],
    queryFn: async () => {
      const res = await fetch(`${API_BASE_URL}/blog/posts/${encodeURIComponent(slug)}`)
      if (res.status === 404) return null
      if (!res.ok) throw new Error(`blog ${res.status}`)
      return res.json()
    },
    staleTime: 10 * 60 * 1000,
  })
}
