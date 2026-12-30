'use client'

import { usePathname } from 'next/navigation'
import { useEffect } from 'react'

/**
 * Mesure d'audience : signale chaque page affichée à /api/visite (site et
 * annonces, jamais l'espace agence ni le tableau des leads). Rien n'est écrit
 * dans le navigateur, aucun cookie. Le site d'origine et les paramètres de
 * campagne ne sont envoyés qu'avec la première page de la visite.
 */
let firstPageSent = false

export function VisitTracker() {
  const pathname = usePathname()

  useEffect(() => {
    if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') return
    // Le visiteur a demandé à ne pas être suivi : on ne mesure rien.
    if (navigator.doNotTrack === '1') return
    const host = window.location.hostname
    if (host.startsWith('agence.') || host.startsWith('leads.')) return
    const path = window.location.pathname
    // La page d'avis (/avis/<jeton>) n'est pas une page du site : pas de mesure.
    if (/^\/(agence|board|api|avis)(\/|$)/.test(path)) return

    const body: Record<string, unknown> = { path, w: window.innerWidth }
    if (!firstPageSent) {
      firstPageSent = true
      const params = new URLSearchParams(window.location.search)
      try {
        const referrer = document.referrer ? new URL(document.referrer).hostname : ''
        if (referrer && referrer !== host) body.ref = referrer
      } catch {
        // Référent illisible : visite comptée en accès direct.
      }
      body.us = params.get('utm_source')
      body.um = params.get('utm_medium')
      body.uc = params.get('utm_campaign')
      body.fb = params.has('fbclid')
      body.gc = params.has('gclid') || params.has('gbraid') || params.has('wbraid')
    }
    navigator.sendBeacon('/api/visite', JSON.stringify(body))
  }, [pathname])

  return null
}
