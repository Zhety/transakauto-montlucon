'use client'

import { usePathname } from 'next/navigation'
import { type ReactNode, useEffect, useState } from 'react'

/**
 * Retour visuel au toucher d'une carte d'annonce (styles `.tap-card` dans
 * globals.css). Appui : la carte s'enfonce. Clic : elle ressort un peu plus
 * grande avec un liseré magenta, la photo zoome lentement, un trait de
 * progression court en haut de la carte et le téléphone vibre très
 * brièvement, jusqu'à l'affichage de la fiche. Sur téléphone, rien ne
 * bougeait entre le clic et la page suivante.
 */
export function TapCard({ className, children }: { className: string; children: ReactNode }) {
  const [pressed, setPressed] = useState(false)
  const [pending, setPending] = useState(false)
  const pathname = usePathname()

  // Retour arrière (bfcache ou navigation client) : la carte redevient normale.
  useEffect(() => {
    setPending(false)
    const reset = () => setPending(false)
    window.addEventListener('pageshow', reset)
    return () => window.removeEventListener('pageshow', reset)
  }, [pathname])

  return (
    <article
      className={`tap-card ${className}`}
      data-pressed={pressed && !pending ? 'true' : undefined}
      data-pending={pending ? 'true' : undefined}
      onPointerDown={(event) => {
        if (event.button === 0) setPressed(true)
      }}
      onPointerUp={() => setPressed(false)}
      onPointerCancel={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
      onClickCapture={(event) => {
        // Clic simple sur le lien de la carte : on signale que la fiche arrive.
        if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
        setPending(true)
        try {
          navigator.vibrate?.(8)
        } catch {
          /* non supporté */
        }
      }}
    >
      {children}
      <span className="tap-progress" aria-hidden />
    </article>
  )
}
