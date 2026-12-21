import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect } from 'react'
import { ComunidadLayout } from '@/components/comunidad/ComunidadLayout'
import { BlogFeatureCard } from '@/components/comunidad/BlogFeatureCard'
import { BlogMeta } from '@/components/comunidad/BlogMeta'
import { useBlogFeature, useBlogFeatures } from '@/hooks/useBlogFeatures'
import { useIsMobile } from '@/hooks/use-mobile'
import { useLang, useT } from '@/lib/i18n'
import { seo } from '@/lib/seo'
import { K } from '@/design/tokens'

// Artículo editorial del blog de GHL (ver api/routers/blog_ghl.py). El HTML ya llega
// saneado por la API (allowlist) y en el idioma activo (gemelo ES/EN escrito); la misma URL
// sirve ambos idiomas, así que no pasa por la traducción automática del DOM.
export const Route = createFileRoute('/blog_/$slug')({
  component: BlogArticle,
  head: ({ params }) => seo({
    title: `${params.slug.replace(/^feature-/, '').replace(/-/g, ' ')} · Medellín Social`,
    description: 'Medellín, comuna por comuna · Medellín, one comuna at a time.',
    path: `/blog/${params.slug}`,
  }),
})

function BlogArticle() {
  const { slug } = Route.useParams()
  const t = useT()
  const { lang } = useLang()
  const isMobile = useIsMobile()
  const { data: post, isLoading, isError } = useBlogFeature(slug)
  const { data: more = [] } = useBlogFeatures(4)

  useEffect(() => {
    if (post?.title) document.title = `${post.title} · Medellín Social`
  }, [post?.title])

  const others = more.filter((p) => p.key !== post?.key && p.slug !== slug).slice(0, 3)

  return (
    <ComunidadLayout>
      <article style={{ maxWidth: 760, margin: '0 auto', padding: isMobile ? '28px 18px 48px' : '56px 26px 72px' }}>
        <Link to="/blog" style={{ color: K.tealDeep, fontWeight: 700, fontSize: '.85rem', textDecoration: 'none' }}>
          {t('← Volver al blog', '← Back to the blog')}
        </Link>

        {isLoading && <p style={{ color: K.muted, marginTop: 32 }}>{t('Cargando…', 'Loading…')}</p>}
        {!isLoading && (isError || !post) && (
          <div style={{ marginTop: 32 }}>
            <h1 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '2rem', color: K.ink, margin: '0 0 12px' }}>
              {t('Este artículo no está disponible', 'This article is not available')}
            </h1>
            <p style={{ color: K.muted }}>{t('Puede que aún no se haya publicado.', 'It may not be published yet.')}</p>
          </div>
        )}

        {post && (
          <div data-i18n-skip lang={post.lang}>
            <h1 style={{
              fontFamily: K.serif, fontWeight: 900, fontSize: 'clamp(2rem,5vw,3rem)', color: K.ink,
              lineHeight: 1.08, letterSpacing: '-.5px', margin: '20px 0 14px',
            }}>{post.title}</h1>
            {post.published_at && (
              <p style={{ color: K.muted, fontSize: '.85rem', margin: '0 0 14px' }}>
                {new Date(post.published_at).toLocaleDateString(post.lang === 'es' ? 'es-CO' : 'en-US', { day: 'numeric', month: 'long', year: 'numeric' })}
              </p>
            )}
            <div style={{ margin: '0 0 28px' }}><BlogMeta post={post} max={12} /></div>
            {post.lang !== lang && (
              <p style={{ background: K.surface, borderRadius: 10, padding: '10px 14px', fontSize: '.9rem', color: K.muted, margin: '0 0 24px', fontFamily: K.sans }}>
                {t('Este artículo todavía solo está disponible en inglés.', 'This article is only available in Spanish for now.')}
              </p>
            )}
            <div className="ms-article" dangerouslySetInnerHTML={{ __html: post.html }} />
          </div>
        )}
      </article>

      {others.length > 0 && (
        <section style={{ background: '#fff', borderTop: `1px solid ${K.line}`, padding: isMobile ? '32px 16px 48px' : '48px 26px 72px' }}>
          <div style={{ maxWidth: 1100, margin: '0 auto' }}>
            <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: '1.5rem', color: K.ink, margin: '0 0 20px' }}>
              {t('Sigue leyendo', 'Keep reading')}
            </h2>
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, minmax(0, 1fr))', gap: 18 }}>
              {others.map((p) => <BlogFeatureCard key={p.key} post={p} compact />)}
            </div>
          </div>
        </section>
      )}

      <style>{`
        .ms-article { font-family: ${K.serif}; color: ${K.ink}; font-size: 1.12rem; line-height: 1.7; }
        .ms-article p { margin: 0 0 1.15em; }
        .ms-article h2 { font-weight: 900; font-size: 1.6rem; line-height: 1.2; margin: 1.8em 0 .6em; }
        .ms-article h3 { font-weight: 800; font-size: 1.25rem; margin: 1.5em 0 .5em; }
        .ms-article a { color: ${K.tealDeep}; text-decoration: underline; text-underline-offset: 2px; }
        .ms-article figure { margin: 1.6em 0; }
        .ms-article img { width: 100%; height: auto; border-radius: 12px; display: block; }
        .ms-article ul, .ms-article ol { padding-left: 1.3em; margin: 0 0 1.15em; }
        .ms-article li { margin: .3em 0; }
        .ms-article blockquote { margin: 1.4em 0; padding: .2em 0 .2em 1em; border-left: 4px solid ${K.amarillo}; color: ${K.muted}; }
        .ms-article hr { border: 0; border-top: 1px solid ${K.line}; margin: 2em 0; }
      `}</style>
    </ComunidadLayout>
  )
}
