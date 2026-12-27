'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { PHONE_RE } from '@/lib/lead'
import { RDV, shortDayLabel, slotLabel, timeLabel, type RdvDay } from '@/lib/rdv'
import { SITE } from '@/lib/site'

/**
 * Prise de rendez-vous d'estimation sur la page d'accueil : le visiteur choisit
 * un jour et une heure parmi les créneaux libres de l'agence, clique sur
 * « Prendre RDV », laisse ses coordonnées, et le rendez-vous est enregistré.
 */
const field =
  'w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-[15px] text-ink outline-none transition-colors placeholder:text-muted/70 focus:border-ink'
const labelCls = 'mb-1.5 block text-sm font-medium text-graphite'

/** Une case d'heure : même gabarit pour les boutons, les cases vides et l'attente du chargement. */
const slotCell = 'rounded-lg border px-1 py-2 text-center text-sm font-medium tabular-nums'
const slotGrid = 'mt-2 grid grid-cols-4 gap-2 sm:grid-cols-5 lg:grid-cols-4'
/** Jours affichés à la fois : les flèches passent aux quatre suivants (pas de défilement latéral, identique sur tous les appareils). */
const DAYS_SHOWN = 4
const dayGrid = 'mt-2 grid grid-cols-4 gap-2'
const dayCell = 'rounded-xl border px-1 py-2 text-center'
const arrowBtn = 'flex size-8 items-center justify-center rounded-full border border-line pb-0.5 text-xl leading-none text-ink transition-colors enabled:cursor-pointer enabled:hover:border-ink disabled:text-line'
/** Nombre d'heures d'une journée entière : la place réservée pendant le chargement. */
const FULL_DAY = 18

const EMPTY = { vehicle: '', firstName: '', lastName: '', email: '', phone: '', consent: false, website: '' }

/** Paramètres de campagne, comme sur le formulaire d'estimation. */
function readUtm(): Record<string, string> {
  const params = new URLSearchParams(window.location.search)
  const utm: Record<string, string> = {}
  for (const [key, value] of params.entries()) {
    if (key.startsWith('utm_') || key === 'gclid' || key === 'fbclid') utm[key] = value.slice(0, 200)
  }
  return utm
}

export function RdvBooking() {
  const router = useRouter()
  const [days, setDays] = useState<RdvDay[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [day, setDay] = useState<string | null>(null)
  const [time, setTime] = useState<string | null>(null)
  /** Page de jours affichée (quatre jours par page). */
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState<string[]>([])
  const [submitting, setSubmitting] = useState(false)
  const firstField = useRef<HTMLInputElement>(null)

  /** Charge les créneaux libres et garde le jour choisi s'il existe encore. */
  function applyDays(next: RdvDay[]) {
    setDays(next)
    setDay((current) => (current && next.some((item) => item.day === current) ? current : (next[0]?.day ?? null)))
    setPage((current) => Math.min(current, Math.max(0, Math.ceil(next.length / DAYS_SHOWN) - 1)))
  }

  /** Flèches : affiche les quatre jours précédents ou suivants et sélectionne le premier. */
  function showPage(next: number) {
    const first = days?.[next * DAYS_SHOWN]
    if (!first) return
    setPage(next)
    setDay(first.day)
    setTime(null)
  }

  useEffect(() => {
    let cancelled = false
    fetch('/api/rdv', { cache: 'no-store' })
      .then((response) => response.json())
      .then((data: { ok: boolean; days?: RdvDay[] }) => {
        if (cancelled) return
        if (!data.ok || !data.days) return setLoadError(true)
        applyDays(data.days)
      })
      .catch(() => !cancelled && setLoadError(true))
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    firstField.current?.focus()
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [open])

  const slots = days?.find((item) => item.day === day)?.slots ?? []
  // Le bloc garde la même hauteur d'un jour à l'autre : la grille des heures est complétée par des cases vides
  // jusqu'au nombre d'heures du jour le plus rempli. Changer de jour ne déplace donc rien dans la page.
  const fullest = Math.max(0, ...(days ?? []).map((item) => item.slots.length))
  const pages = Math.ceil((days?.length ?? 0) / DAYS_SHOWN)
  const shownDays = (days ?? []).slice(page * DAYS_SHOWN, (page + 1) * DAYS_SHOWN)
  const chosen = day && time && slots.some((slot) => slot.time === time) ? { day, time } : null

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!chosen) return
    const found: string[] = []
    if (form.vehicle.trim().length < 2) found.push('Indiquez la voiture à estimer.')
    if (form.firstName.trim().length < 2) found.push('Indiquez votre prénom.')
    if (form.lastName.trim().length < 2) found.push('Indiquez votre nom.')
    if (!PHONE_RE.test(form.phone.trim())) found.push('Indiquez un numéro de téléphone français valide.')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) found.push('Indiquez un email valide.')
    if (!form.consent) found.push('Merci d’accepter d’être recontacté.')
    setErrors(found)
    if (found.length) return

    setSubmitting(true)
    const utm = readUtm()
    try {
      const response = await fetch('/api/rdv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...chosen, ...form, source: window.location.pathname + window.location.search, utm: Object.keys(utm).length ? utm : undefined }),
      })
      const data = (await response.json()) as { ok: boolean; errors?: string[]; days?: RdvDay[] }
      if (!response.ok || !data.ok) {
        // Créneau pris entre-temps : la liste est remise à jour et la fenêtre se referme sur le choix d'un autre horaire.
        if (response.status === 409 && data.days) {
          applyDays(data.days)
          setTime(null)
        }
        setErrors(data.errors?.length ? data.errors : [`La réservation a échoué. Appelez l'agence au ${SITE.phoneDisplay}.`])
        setSubmitting(false)
        return
      }

      // Relais vers /merci pour le suivi avancé des conversions, comme le formulaire d'estimation.
      try {
        window.sessionStorage.setItem('tam-lead', JSON.stringify({ email: form.email.trim().toLowerCase(), phone: form.phone.trim(), firstName: form.firstName.trim(), lastName: form.lastName.trim() }))
      } catch {
        /* navigation privée : on se passe du suivi avancé */
      }
      router.push(`/merci?type=rdv&jour=${chosen.day}&heure=${chosen.time}`)
    } catch {
      setErrors([`La réservation a échoué. Vérifiez votre connexion ou appelez l'agence au ${SITE.phoneDisplay}.`])
      setSubmitting(false)
    }
  }

  return (
    <div id="rdv" className="min-w-0 scroll-mt-24 rounded-3xl bg-white p-5 text-ink shadow-2xl sm:p-6">
      <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-accent-ink">Rendez-vous à l&apos;agence</p>
      <h2 className="mt-2 text-xl font-semibold leading-snug tracking-tight">Faites estimer votre voiture sur place</h2>
      <p className="mt-1.5 text-sm leading-relaxed text-graphite">
        Gratuit et sans engagement, {RDV.durationMin} minutes.
        <span className="block">
          {SITE.address.street}, {SITE.address.city}.
        </span>
      </p>

      {loadError ? (
        <p className="mt-5 rounded-xl bg-paper px-4 py-3 text-sm leading-relaxed text-graphite">
          Les créneaux ne s&apos;affichent pas pour le moment. Appelez l&apos;agence au{' '}
          <a href={`tel:${SITE.phone.replace(/\s/g, '')}`} className="font-semibold text-ink underline underline-offset-2">
            {SITE.phoneDisplay}
          </a>
          .
        </p>
      ) : !days ? (
        <div aria-busy="true" aria-label="Chargement des créneaux">
          <div className="mt-5 flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-graphite">1. Choisissez un jour</p>
            <div className="flex gap-1.5" aria-hidden>
              <span className={`${arrowBtn} text-line`}>‹</span>
              <span className={`${arrowBtn} text-line`}>›</span>
            </div>
          </div>
          <div className={dayGrid}>
            {Array.from({ length: DAYS_SHOWN }, (_, index) => (
              <span key={index} className={`${dayCell} animate-pulse border-transparent bg-paper text-transparent`}>
                <span className="block text-[11px] font-medium uppercase tracking-wide">lun</span>
                <span className="block whitespace-nowrap text-sm font-semibold">28 déc.</span>
              </span>
            ))}
          </div>
          <p className="mt-4 text-sm font-medium text-graphite">2. Choisissez une heure</p>
          <div className={slotGrid}>
            {Array.from({ length: FULL_DAY }, (_, index) => (
              <span key={index} className={`${slotCell} animate-pulse border-transparent bg-paper text-transparent`}>
                00h00
              </span>
            ))}
          </div>
          <span className="mt-5 block rounded-full bg-line px-6 py-3.5 text-center text-sm font-semibold uppercase tracking-wide text-muted">Prendre RDV</span>
          <p className="mt-2.5 text-center text-xs text-muted">Chargement des créneaux…</p>
        </div>
      ) : days.length === 0 ? (
        <p className="mt-5 rounded-xl bg-paper px-4 py-3 text-sm leading-relaxed text-graphite">
          Aucun créneau libre dans les prochains jours. Appelez l&apos;agence au{' '}
          <a href={`tel:${SITE.phone.replace(/\s/g, '')}`} className="font-semibold text-ink underline underline-offset-2">
            {SITE.phoneDisplay}
          </a>
          .
        </p>
      ) : (
        <>
          <div className="mt-5 flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-graphite">1. Choisissez un jour</p>
            <div className="flex gap-1.5">
              <button type="button" aria-label="Jours précédents" disabled={page === 0} onClick={() => showPage(page - 1)} className={arrowBtn}>
                ‹
              </button>
              <button type="button" aria-label="Jours suivants" disabled={page >= pages - 1} onClick={() => showPage(page + 1)} className={arrowBtn}>
                ›
              </button>
            </div>
          </div>
          <div role="group" aria-label="Jour du rendez-vous" className={dayGrid}>
            {shownDays.map((item) => {
              const label = shortDayLabel(item.day)
              const active = item.day === day
              return (
                <button
                  key={item.day}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setDay(item.day)
                    setTime(null)
                  }}
                  className={`${dayCell} cursor-pointer transition-colors ${active ? 'border-ink bg-ink text-white' : 'border-line bg-white text-ink hover:border-ink'}`}
                >
                  <span className={`block text-[11px] font-medium uppercase tracking-wide ${active ? 'text-white/70' : 'text-muted'}`}>{label.weekday}</span>
                  <span className="block whitespace-nowrap text-sm font-semibold">{label.date}</span>
                </button>
              )
            })}
          </div>

          <p className="mt-4 text-sm font-medium text-graphite">2. Choisissez une heure</p>
          <div role="group" aria-label="Heure du rendez-vous" className={slotGrid}>
            {slots.map((slot) => {
              const active = slot.time === time
              return (
                <button
                  key={slot.time}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTime(slot.time)}
                  className={`${slotCell} cursor-pointer transition-colors ${active ? 'border-accent bg-accent text-white' : 'border-line bg-white text-ink hover:border-ink'}`}
                >
                  {timeLabel(slot.time)}
                </button>
              )
            })}
            {Array.from({ length: fullest - slots.length }, (_, index) => (
              <span key={`vide-${index}`} aria-hidden className={`${slotCell} invisible`}>
                00h00
              </span>
            ))}
          </div>

          <button
            type="button"
            disabled={!chosen}
            onClick={() => {
              setErrors([])
              setOpen(true)
            }}
            className="mt-5 w-full rounded-full bg-accent px-6 py-3.5 text-sm font-semibold uppercase tracking-wide text-white transition-transform enabled:cursor-pointer enabled:hover:-translate-y-px disabled:bg-line disabled:text-muted"
          >
            Prendre RDV
          </button>
          <p className="mt-2.5 text-center text-xs text-muted">{chosen ? `Rendez-vous ${slotLabel(chosen.day, chosen.time)}` : 'Choisissez un jour et une heure.'}</p>
        </>
      )}

      {open && chosen && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-5"
          onClick={(event) => {
            if (event.target === event.currentTarget) setOpen(false)
          }}
        >
          <div role="dialog" aria-modal="true" aria-labelledby="rdv-titre" className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-6 text-ink shadow-2xl sm:rounded-3xl sm:p-7">
            <div className="flex items-start justify-between gap-4">
              <h2 id="rdv-titre" className="text-xl font-semibold">
                Confirmer le rendez-vous
              </h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Fermer" className="-mr-1 -mt-1 flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-xl text-graphite hover:bg-paper">
                ×
              </button>
            </div>

            <form onSubmit={submit} noValidate className="mt-2">
              <p className="rounded-xl bg-accent-soft px-4 py-3 text-sm font-medium leading-relaxed text-accent-ink">
                {slotLabel(chosen.day, chosen.time).replace(/^./, (letter) => letter.toUpperCase())}, à l&apos;agence, {SITE.address.street}, {SITE.address.city}.
              </p>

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
                <div className="sm:col-span-2">
                  <label className={labelCls} htmlFor="rdv-vehicule">Voiture à estimer *</label>
                  <input ref={firstField} id="rdv-vehicule" className={field} placeholder="Ex. : Peugeot 208 de 2019" value={form.vehicle} onChange={(event) => setForm({ ...form, vehicle: event.target.value })} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="rdv-prenom">Prénom *</label>
                  <input id="rdv-prenom" className={field} autoComplete="given-name" value={form.firstName} onChange={(event) => setForm({ ...form, firstName: event.target.value })} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="rdv-nom">Nom *</label>
                  <input id="rdv-nom" className={field} autoComplete="family-name" value={form.lastName} onChange={(event) => setForm({ ...form, lastName: event.target.value })} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="rdv-telephone">Téléphone *</label>
                  <input id="rdv-telephone" type="tel" inputMode="tel" className={field} autoComplete="tel" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="rdv-email">Email *</label>
                  <input id="rdv-email" type="email" inputMode="email" className={field} autoComplete="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
                </div>
              </div>

              {/* Champ leurre : invisible pour un visiteur, rempli par les robots. */}
              <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
                <label htmlFor="rdv-site">Site web</label>
                <input id="rdv-site" tabIndex={-1} autoComplete="off" value={form.website} onChange={(event) => setForm({ ...form, website: event.target.value })} />
              </div>

              <label className="mt-5 flex items-start gap-3 text-sm leading-relaxed text-graphite">
                <input type="checkbox" className="mt-1 size-4 shrink-0 cursor-pointer accent-accent" checked={form.consent} onChange={(event) => setForm({ ...form, consent: event.target.checked })} />
                <span>
                  J&apos;accepte que {SITE.name} utilise ces informations pour ce rendez-vous et me recontacte à son sujet.{' '}
                  <a href="/confidentialite" target="_blank" rel="noopener" className="underline underline-offset-2">
                    Confidentialité
                  </a>
                </span>
              </label>

              <button type="submit" disabled={submitting} className="mt-6 w-full cursor-pointer rounded-full bg-accent px-6 py-3.5 text-sm font-semibold uppercase tracking-wide text-white transition-transform hover:-translate-y-px disabled:cursor-wait disabled:opacity-60">
                {submitting ? 'Enregistrement…' : 'Confirmer mon rendez-vous'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
