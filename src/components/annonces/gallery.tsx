'use client'

import { useCallback, useEffect, useState } from 'react'

/**
 * Galerie de la fiche : grande photo, vignettes, visionneuse plein écran
 * (flèches, clavier, fermeture par Échap). Les photos sont celles du réseau.
 * Dimensions déclarées (pas de saut de mise en page), première photo
 * prioritaire (LCP), légendes nommant le véhicule et la ville (images Google).
 */
export function Gallery({ photos, name }: { photos: string[]; name: string }) {
  const [current, setCurrent] = useState(0)
  const [open, setOpen] = useState(false)
  const count = photos.length
  const alt = (index: number) => `${name} d'occasion à Montluçon – photo ${index + 1}`

  const go = useCallback(
    (delta: number) => {
      if (!count) return
      setCurrent((index) => (index + delta + count) % count)
    },
    [count],
  )

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
      else if (event.key === 'ArrowRight') go(1)
      else if (event.key === 'ArrowLeft') go(-1)
    }
    window.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [open, go])

  if (!count) {
    return (
      <div className="flex aspect-[4/3] items-center justify-center rounded-2xl bg-ink-soft text-sm text-white/60">
        Photos à venir — contactez l&apos;agence
      </div>
    )
  }

  return (
    <figure data-track="photos" className="m-0">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group relative block w-full cursor-pointer overflow-hidden rounded-2xl bg-ink-soft"
        aria-label="Agrandir la photo"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={photos[current]}
          alt={alt(current)}
          width={1600}
          height={1200}
          loading="eager"
          fetchPriority={current === 0 ? 'high' : 'auto'}
          decoding="async"
          className="aspect-[4/3] w-full object-cover"
        />
        <span className="absolute bottom-3 right-3 rounded-full bg-black/60 px-3 py-1 text-xs font-medium text-white">
          {current + 1} / {count}
        </span>
      </button>
      <figcaption className="sr-only">{alt(current)}</figcaption>

      {count > 1 && (
        <ul className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6">
          {photos.map((photo, index) => (
            <li key={photo}>
              <button
                type="button"
                onClick={() => setCurrent(index)}
                className={`block w-full cursor-pointer overflow-hidden rounded-lg border-2 ${index === current ? 'border-accent' : 'border-transparent'}`}
                aria-label={`Photo ${index + 1}`}
                aria-current={index === current}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo} alt={alt(index)} width={400} height={300} loading="lazy" decoding="async" className="aspect-[4/3] w-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <div
          role="dialog"
          aria-modal
          aria-label="Photos du véhicule"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/95"
          onClick={() => setOpen(false)}
        >
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="absolute right-4 top-4 cursor-pointer rounded-full bg-white/10 px-3 py-1.5 text-sm text-white hover:bg-white/20"
          >
            Fermer ✕
          </button>
          {count > 1 && (
            <>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  go(-1)
                }}
                className="absolute left-3 top-1/2 -translate-y-1/2 cursor-pointer rounded-full bg-white/10 p-3 text-2xl text-white hover:bg-white/20"
                aria-label="Photo précédente"
              >
                ‹
              </button>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  go(1)
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer rounded-full bg-white/10 p-3 text-2xl text-white hover:bg-white/20"
                aria-label="Photo suivante"
              >
                ›
              </button>
            </>
          )}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photos[current]}
            alt={alt(current)}
            className="max-h-[90vh] max-w-[95vw] rounded-lg object-contain shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          />
          <span className="absolute bottom-4 left-1/2 -translate-x-1/2 text-sm text-white/70">
            {current + 1} / {count}
          </span>
        </div>
      )}
    </figure>
  )
}
