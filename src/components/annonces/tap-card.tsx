'use client'

import { usePathname } from 'next/navigation'
import { type ReactNode, useEffect, useState } from 'react'

/**
 * Retour visuel au toucher d'une carte d'annonce : légère réduction tant que
 * le doigt est posé, puis la carte reste « enfoncée » avec un voile et un
 * petit rond qui tourne jusqu'à l'affichage de la fiche. Sur téléphone, rien
 * ne bougeait entre le clic et la page suivante : on ne savait pas si le clic
 * avait pris.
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
      style={{ WebkitTapHighlightColor: 'transparent' }}
      className={`${className} transition-[transform,box-shadow] duration-150 ease-out ${pressed || pending ? 'scale-[0.96] shadow-none' : ''}`}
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
      }}
    >
      {children}
      <div
        aria-hidden
        className={`pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-white/55 transition-opacity duration-200 ${pending ? 'opacity-100' : 'opacity-0'}`}
      >
        <span className="h-9 w-9 animate-spin rounded-full border-[3px] border-ink/15 border-t-accent" />
      </div>
    </article>
  )
}
