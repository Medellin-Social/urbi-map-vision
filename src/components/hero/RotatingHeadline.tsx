import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'

export type HeadlineVariant = 'fade-slide' | 'typewriter' | 'flip'

interface Props {
  messages: string[]
  variant: HeadlineVariant
  /** ms que cada mensaje queda completo en pantalla */
  hold?: number
  className?: string
  style?: React.CSSProperties
}

/**
 * Titular que rota en loop. Reserva el alto del mensaje más largo (grid apilado)
 * para que el layout no salte. Con prefers-reduced-motion: cambio por crossfade
 * simple y más lento, sin movimiento ni tipeo.
 * `messages` llega ya traducido (useT); data-i18n-skip evita que el traductor DOM lo pise.
 */
export function RotatingHeadline({ messages, variant, hold = 3200, className, style }: Props) {
  const reduce = useReducedMotion()
  const [i, setI] = useState(0)
  const [typed, setTyped] = useState(0)
  const msg = messages[i % messages.length]

  // Avance del loop
  useEffect(() => {
    if (messages.length < 2) return
    if (variant === 'typewriter' && !reduce) return // lo avanza el efecto de tipeo
    const id = setTimeout(() => setI((n) => (n + 1) % messages.length), reduce ? hold + 1200 : hold)
    return () => clearTimeout(id)
  }, [i, messages.length, variant, hold, reduce])

  // Typewriter: escribe, espera, borra, siguiente
  useEffect(() => {
    if (variant !== 'typewriter' || reduce) return
    if (typed < msg.length) {
      const id = setTimeout(() => setTyped((n) => n + 1), 38)
      return () => clearTimeout(id)
    }
    const id = setTimeout(() => { setTyped(0); setI((n) => (n + 1) % messages.length) }, hold)
    return () => clearTimeout(id)
  }, [variant, reduce, typed, msg, messages.length, hold])

  useEffect(() => { setTyped(0) }, [variant])

  const sizer = useMemo(
    () => messages.map((m, k) => <span key={k} style={{ gridArea: '1 / 1', visibility: 'hidden' }} aria-hidden>{m}</span>),
    [messages],
  )

  let visual: React.ReactNode
  if (reduce) {
    visual = (
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={i} style={{ gridArea: '1 / 1' }}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.4 }}>
          {msg}
        </motion.span>
      </AnimatePresence>
    )
  } else if (variant === 'typewriter') {
    visual = (
      <span style={{ gridArea: '1 / 1' }}>
        {msg.slice(0, typed)}
        <span className="rh-caret" aria-hidden />
        <style>{`.rh-caret{display:inline-block;width:.06em;height:.85em;margin-left:.06em;background:currentColor;vertical-align:-.05em;animation:rh-blink 1s steps(1) infinite}@keyframes rh-blink{50%{opacity:0}}`}</style>
      </span>
    )
  } else if (variant === 'flip') {
    visual = (
      <span style={{ gridArea: '1 / 1', perspective: 800 }}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.span key={i} style={{ display: 'inline-block', transformOrigin: '50% 50%', backfaceVisibility: 'hidden' }}
            initial={{ rotateX: -90, opacity: 0 }} animate={{ rotateX: 0, opacity: 1 }} exit={{ rotateX: 90, opacity: 0 }}
            transition={{ duration: 0.45, ease: [0.4, 0, 0.2, 1] }}>
            {msg}
          </motion.span>
        </AnimatePresence>
      </span>
    )
  } else {
    visual = (
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={i} style={{ gridArea: '1 / 1' }}
          initial={{ opacity: 0, y: 24, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          exit={{ opacity: 0, y: -24, filter: 'blur(6px)' }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}>
          {msg}
        </motion.span>
      </AnimatePresence>
    )
  }

  return (
    <span data-i18n-skip className={className} style={{ display: 'grid', ...style }}>
      <span className="sr-only" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{messages[0]}</span>
      <span aria-hidden style={{ display: 'grid' }}>{sizer}{visual}</span>
    </span>
  )
}
