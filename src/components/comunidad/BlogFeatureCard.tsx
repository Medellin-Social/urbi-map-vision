import { Link } from '@tanstack/react-router'
import { K } from '@/design/tokens'
import type { BlogFeature } from '@/hooks/useBlogFeatures'
import { BlogMeta } from './BlogMeta'

// Tarjeta de un artículo editorial del blog. El texto ya llega en el idioma activo desde la
// API (versión ES/EN escrita, no traducción automática): se excluye de la traducción del DOM.
export function BlogFeatureCard({ post, compact = false }: { post: BlogFeature; compact?: boolean }) {
  return (
    <Link to="/blog/$slug" params={{ slug: post.key }} data-i18n-skip lang={post.lang} style={{
      display: 'block', background: K.paper, borderRadius: 14, overflow: 'hidden', textDecoration: 'none',
      border: `1px solid ${K.line}`, boxShadow: '0 4px 16px rgba(20,32,29,.06)',
    }}>
      {post.image_url && (
        <img src={post.image_url} alt={post.image_alt} loading="lazy"
          style={{ width: '100%', aspectRatio: '3 / 2', objectFit: 'cover', display: 'block' }} />
      )}
      <div style={{ padding: compact ? '14px 16px' : '18px 20px' }}>
        <h3 style={{
          fontFamily: K.serif, fontWeight: 800, fontSize: compact ? '1rem' : '1.15rem', color: K.ink,
          margin: '0 0 8px', lineHeight: 1.25,
        }}>{post.title}</h3>
        {!compact && post.description && (
          <p style={{
            fontSize: '.9rem', color: K.muted, lineHeight: 1.5, margin: 0,
            display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden',
          }}>{post.description}</p>
        )}
        <div style={{ marginTop: compact ? 4 : 14 }}>
          <BlogMeta post={post} links={false} max={compact ? 2 : 4} />
        </div>
      </div>
    </Link>
  )
}
