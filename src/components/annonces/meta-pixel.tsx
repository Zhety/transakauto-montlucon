'use client'

import Script from 'next/script'
import { useEffect, useState } from 'react'
import { CONSENT_STORAGE_KEY } from '@/lib/ads'

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void
  }
}

/** Identifiant du pixel Meta de l'agence. Vide : rien n'est chargé, pas de bandeau. */
export const META_PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID ?? ''

type Choice = 'granted' | 'denied'

function readChoice(): Choice | null {
  try {
    const stored = window.localStorage.getItem(CONSENT_STORAGE_KEY)
    return stored === 'granted' || stored === 'denied' ? stored : null
  } catch {
    return null
  }
}

/**
 * Pixel Meta des pages d'annonces, chargé uniquement après accord du visiteur
 * (même mémorisation que le bandeau du site principal). Il envoie PageView,
 * et les fiches envoient ViewContent avec la référence du véhicule, ce qui
 * relie le pixel au catalogue Meta (publicités dynamiques « véhicules »).
 */
export function MetaPixel() {
  const [choice, setChoice] = useState<Choice | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    setChoice(readChoice())
    setReady(true)
  }, [])

  if (!META_PIXEL_ID) return null

  function decide(next: Choice) {
    try {
      window.localStorage.setItem(CONSENT_STORAGE_KEY, next)
    } catch {
      /* navigation privée */
    }
    setChoice(next)
  }

  return (
    <>
      {choice === 'granted' && (
        <Script id="meta-pixel" strategy="afterInteractive">
          {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq('init', '${META_PIXEL_ID}');
fbq('track', 'PageView');
window.dispatchEvent(new Event('meta-pixel-ready'));`}
        </Script>
      )}

      {ready && choice === null && (
        <div
          role="dialog"
          aria-label="Gestion des cookies"
          className="fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-3xl rounded-2xl border border-line bg-card p-5 shadow-lg sm:inset-x-6 sm:p-6"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm leading-relaxed text-graphite">
              Nous utilisons des cookies de mesure publicitaire pour vous proposer les véhicules que vous avez consultés.
              Aucun cookie n&apos;est déposé sans votre accord.{' '}
              <a href="https://transakautomontlucon.com/confidentialite" className="font-medium text-ink underline underline-offset-4">
                En savoir plus
              </a>
            </p>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={() => decide('denied')}
                className="rounded-full border border-line px-5 py-2.5 text-sm font-medium text-graphite transition-colors hover:border-ink hover:text-ink"
              >
                Refuser
              </button>
              <button
                type="button"
                onClick={() => decide('granted')}
                className="rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-white transition-transform hover:-translate-y-px"
              >
                Accepter
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

/** Événement ViewContent d'une fiche véhicule (catalogue Meta : content_type « vehicle »). */
export function MetaViewContent({ vehicleId, price, title }: { vehicleId: string; price: number | null; title: string }) {
  useEffect(() => {
    if (!META_PIXEL_ID) return
    const payload = { content_type: 'vehicle', content_ids: [vehicleId], content_name: title, value: price ?? undefined, currency: 'EUR' }
    const fire = () => window.fbq?.('track', 'ViewContent', payload)
    if (window.fbq) fire()
    else window.addEventListener('meta-pixel-ready', fire, { once: true })
    return () => window.removeEventListener('meta-pixel-ready', fire)
  }, [vehicleId, price, title])
  return null
}
