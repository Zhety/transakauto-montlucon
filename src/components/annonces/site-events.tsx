'use client'

import { useEffect } from 'react'
import { classifySource, type SiteEventKind, type SiteSource } from '@/lib/site-events'

/**
 * Mesure anonyme de ce que fait le visiteur sur une fiche véhicule : fiche
 * ouverte, photos parcourues, clic « Appeler », clic « Écrire », passage vers
 * le site principal, temps passé. Envoi par sendBeacon à /api/annonces/evenement.
 *
 * Aucun cookie et aucun identifiant de personne. La provenance de la visite
 * (publicité Meta, Google, Facebook…) est déduite des paramètres d'URL et du
 * site référent sur la première page, puis conservée dans sessionStorage le
 * temps de l'onglet : une simple étiquette comme « pub_meta », rien qui
 * permette de reconnaître quelqu'un.
 */
const ENDPOINT = '/api/annonces/evenement'
const STORAGE_KEY = 'tsk_provenance'

function randomId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function provenance(): { source: SiteSource; campaign: string | null } {
  const params = new URLSearchParams(window.location.search)
  const utmSource = params.get('utm_source')
  const utmMedium = params.get('utm_medium')
  const campaign = params.get('utm_campaign')
  const fbclid = params.has('fbclid')
  const gclid = params.has('gclid') || params.has('gbraid') || params.has('wbraid')
  let referrerHost: string | null = null
  try {
    referrerHost = document.referrer ? new URL(document.referrer).hostname : null
  } catch {
    referrerHost = null
  }
  const internal = referrerHost === window.location.hostname
  const explicit = Boolean(utmSource || fbclid || gclid)
  let stored: { source: SiteSource; campaign: string | null } | null = null
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY)
    stored = raw ? (JSON.parse(raw) as { source: SiteSource; campaign: string | null }) : null
  } catch {
    stored = null
  }
  // Navigation interne sans paramètre : on garde la provenance d'entrée.
  if (!explicit && (internal || !referrerHost) && stored) return stored
  const result = { source: classifySource({ utmSource, utmMedium, fbclid, gclid, referrerHost: internal ? null : referrerHost }), campaign: campaign?.slice(0, 80) ?? null }
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(result))
  } catch {
    // Stockage indisponible : la provenance vaut pour cette page seulement.
  }
  return result
}

export function SiteEvents({ sourceRef }: { sourceRef: string }) {
  useEffect(() => {
    if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') return
    const viewId = randomId()
    const { source, campaign } = provenance()
    const device: 'mobile' | 'ordinateur' = window.matchMedia('(pointer: coarse)').matches ? 'mobile' : 'ordinateur'
    const sent = new Set<SiteEventKind>()
    const startedAt = Date.now()

    const send = (kind: SiteEventKind, seconds?: number) => {
      if (kind !== 'duree' && sent.has(kind)) return
      sent.add(kind)
      const body = JSON.stringify({ kind, viewId, sourceRef, source, campaign, device, seconds: seconds ?? null })
      try {
        navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'text/plain' }))
      } catch {
        // Mesure silencieuse.
      }
    }

    send('fiche')

    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null
      if (!target) return
      const anchor = target.closest('a[href]') as HTMLAnchorElement | null
      if (anchor) {
        const href = anchor.getAttribute('href') ?? ''
        if (href.startsWith('tel:')) return send('tel')
        if (href.startsWith('mailto:')) return send('mail')
        try {
          const url = new URL(anchor.href, window.location.href)
          if (url.hostname !== window.location.hostname && /transakautomontlucon\.com$/.test(url.hostname)) return send('site')
        } catch {
          // Lien non analysable : ignoré.
        }
      }
      if (target.closest('[data-track="photos"]')) send('photos')
    }

    let durationSent = false
    const onLeave = (event: Event) => {
      if (durationSent || (event.type === 'visibilitychange' && document.visibilityState !== 'hidden')) return
      durationSent = true
      send('duree', Math.round((Date.now() - startedAt) / 1000))
    }

    document.addEventListener('click', onClick, { capture: true })
    document.addEventListener('visibilitychange', onLeave)
    window.addEventListener('pagehide', onLeave)
    return () => {
      document.removeEventListener('click', onClick, { capture: true })
      document.removeEventListener('visibilitychange', onLeave)
      window.removeEventListener('pagehide', onLeave)
    }
  }, [sourceRef])
  return null
}
