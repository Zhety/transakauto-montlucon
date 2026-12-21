'use client'

import { useEffect, useRef, useState } from 'react'
import { isBuyerPhone, type BuyerRequestKind } from '@/lib/buyer-request'
import { SITE } from '@/lib/site'

/**
 * Les deux boutons de la fiche véhicule : « Réserver ce véhicule » et
 * « Plaquette PDF de ce véhicule ». Chacun ouvre le même court formulaire de
 * coordonnées ; l'agence reçoit la demande par e-mail et la traite à la main.
 */
const COPY: Record<BuyerRequestKind, { button: string; title: string; intro: (name: string) => string; submit: string; done: string }> = {
  reservation: {
    button: 'Réserver ce véhicule',
    title: 'Réserver ce véhicule',
    intro: (name) => `Laissez vos coordonnées : l'agence vous rappelle pour confirmer la réservation de la ${name}.`,
    submit: 'Envoyer ma demande de réservation',
    done: "Votre demande de réservation est bien partie. L'agence vous rappelle rapidement pour la confirmer.",
  },
  plaquette: {
    button: 'Plaquette PDF de ce véhicule',
    title: 'Recevoir la plaquette PDF',
    intro: (name) => `Laissez vos coordonnées : l'agence vous envoie la plaquette PDF de la ${name} par e-mail et par SMS.`,
    submit: 'Recevoir la plaquette PDF',
    done: "Votre demande est bien partie. L'agence vous envoie la plaquette PDF par e-mail et par SMS.",
  },
}

const field =
  'w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-[15px] text-ink outline-none transition-colors placeholder:text-muted/70 focus:border-ink'
const labelCls = 'mb-1.5 block text-sm font-medium text-graphite'

const EMPTY = { firstName: '', lastName: '', email: '', phone: '', consent: false, website: '' }

/** Paramètres de campagne, comme sur le formulaire d'estimation. */
function readUtm(): Record<string, string> {
  const params = new URLSearchParams(window.location.search)
  const utm: Record<string, string> = {}
  for (const [key, value] of params.entries()) {
    if (key.startsWith('utm_') || key === 'gclid' || key === 'fbclid') utm[key] = value.slice(0, 200)
  }
  return utm
}

export function ListingRequest({ sourceRef, name }: { sourceRef: string; name: string }) {
  const [kind, setKind] = useState<BuyerRequestKind | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState<string[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)
  const firstField = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!kind) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setKind(null)
    }
    window.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    firstField.current?.focus()
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [kind])

  function open(next: BuyerRequestKind) {
    setErrors([])
    setDone(false)
    setKind(next)
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!kind) return
    const found: string[] = []
    if (form.firstName.trim().length < 2) found.push('Indiquez votre prénom.')
    if (form.lastName.trim().length < 2) found.push('Indiquez votre nom.')
    if (!isBuyerPhone(form.phone)) found.push('Indiquez un numéro de téléphone valide.')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) found.push('Indiquez un email valide.')
    if (!form.consent) found.push('Merci d’accepter d’être recontacté.')
    setErrors(found)
    if (found.length) return

    setSubmitting(true)
    const utm = readUtm()
    try {
      const response = await fetch('/api/annonces/demande', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          sourceRef,
          firstName: form.firstName,
          lastName: form.lastName,
          email: form.email,
          phone: form.phone,
          consent: form.consent,
          website: form.website,
          source: window.location.pathname + window.location.search,
          utm: Object.keys(utm).length ? utm : undefined,
        }),
      })
      const data = (await response.json()) as { ok: boolean; errors?: string[] }
      if (!response.ok || !data.ok) {
        setErrors(data.errors?.length ? data.errors : [`L'envoi a échoué. Appelez l'agence au ${SITE.phoneDisplay}.`])
      } else {
        setDone(true)
        setForm(EMPTY)
      }
    } catch {
      setErrors([`L'envoi a échoué. Vérifiez votre connexion ou appelez l'agence au ${SITE.phoneDisplay}.`])
    }
    setSubmitting(false)
  }

  const copy = kind ? COPY[kind] : null

  return (
    <>
      <div className="mt-6 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => open('reservation')}
          className="cursor-pointer rounded-full bg-accent px-6 py-3 text-sm font-semibold uppercase tracking-wide text-white transition-transform hover:-translate-y-px"
        >
          {COPY.reservation.button}
        </button>
        <button
          type="button"
          onClick={() => open('plaquette')}
          className="cursor-pointer rounded-full border border-white/30 px-6 py-3 text-sm font-semibold uppercase tracking-wide text-white transition-transform hover:-translate-y-px hover:border-white"
        >
          {COPY.plaquette.button}
        </button>
      </div>
      <p className="mt-3 text-sm text-white/70">La plaquette PDF contient l&apos;historique d&apos;entretien du véhicule.</p>

      {kind && copy && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-5"
          onClick={(event) => {
            if (event.target === event.currentTarget) setKind(null)
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="demande-titre"
            className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-6 text-ink shadow-2xl sm:rounded-3xl sm:p-7"
          >
            <div className="flex items-start justify-between gap-4">
              <h2 id="demande-titre" className="text-xl font-semibold">
                {copy.title}
              </h2>
              <button
                type="button"
                onClick={() => setKind(null)}
                aria-label="Fermer"
                className="-mr-1 -mt-1 flex size-9 cursor-pointer shrink-0 items-center justify-center rounded-full text-xl text-graphite hover:bg-paper"
              >
                ×
              </button>
            </div>

            {done ? (
              <div className="mt-4">
                <p className="rounded-xl bg-accent-soft px-4 py-3 text-sm font-medium leading-relaxed text-accent-ink">{copy.done}</p>
                <p className="mt-4 text-sm text-graphite">
                  Une question d&apos;ici là ?{' '}
                  <a href={`tel:${SITE.phone.replace(/\s/g, '')}`} className="font-semibold text-ink underline underline-offset-2">
                    {SITE.phoneDisplay}
                  </a>
                </p>
                <button
                  type="button"
                  onClick={() => setKind(null)}
                  className="mt-6 w-full cursor-pointer rounded-full bg-ink px-6 py-3 text-sm font-semibold text-white"
                >
                  Fermer
                </button>
              </div>
            ) : (
              <form onSubmit={submit} noValidate className="mt-2">
                <p className="text-sm leading-relaxed text-graphite">{copy.intro(name)}</p>

                {errors.length > 0 && (
                  <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                    <ul className="space-y-1">
                      {errors.map((error) => (
                        <li key={error}>• {error}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className={labelCls} htmlFor="demande-prenom">Prénom *</label>
                    <input
                      id="demande-prenom"
                      ref={firstField}
                      autoComplete="given-name"
                      className={field}
                      value={form.firstName}
                      onChange={(event) => setForm({ ...form, firstName: event.target.value })}
                    />
                  </div>
                  <div>
                    <label className={labelCls} htmlFor="demande-nom">Nom *</label>
                    <input
                      id="demande-nom"
                      autoComplete="family-name"
                      className={field}
                      value={form.lastName}
                      onChange={(event) => setForm({ ...form, lastName: event.target.value })}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={labelCls} htmlFor="demande-telephone">Téléphone *</label>
                    <input
                      id="demande-telephone"
                      type="tel"
                      autoComplete="tel"
                      className={field}
                      placeholder="06 12 34 56 78"
                      value={form.phone}
                      onChange={(event) => setForm({ ...form, phone: event.target.value })}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={labelCls} htmlFor="demande-email">Email *</label>
                    <input
                      id="demande-email"
                      type="email"
                      autoComplete="email"
                      className={field}
                      placeholder="prenom@email.fr"
                      value={form.email}
                      onChange={(event) => setForm({ ...form, email: event.target.value })}
                    />
                  </div>

                  {/* Leurre anti-robot : masqué aux humains comme aux lecteurs d'écran. */}
                  <div aria-hidden className="hidden">
                    <label htmlFor="demande-site">Site web</label>
                    <input
                      id="demande-site"
                      tabIndex={-1}
                      autoComplete="off"
                      value={form.website}
                      onChange={(event) => setForm({ ...form, website: event.target.value })}
                    />
                  </div>

                  <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-paper px-4 py-3 text-sm text-graphite sm:col-span-2">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 shrink-0 accent-ink"
                      checked={form.consent}
                      onChange={(event) => setForm({ ...form, consent: event.target.checked })}
                    />
                    <span>
                      J&apos;accepte d&apos;être recontacté par {SITE.name} au sujet de ma demande. Mes données ne sont ni revendues ni utilisées
                      à d&apos;autres fins. *
                    </span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="mt-6 w-full cursor-pointer rounded-full bg-accent px-6 py-3 text-sm font-semibold text-white transition-transform hover:-translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting ? 'Envoi…' : copy.submit}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  )
}
