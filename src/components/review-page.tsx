'use client'

import { useEffect, useState } from 'react'
import { STAR_LEGENDS } from '@/lib/review-request'

type Step = 'choose' | 'comment' | 'google' | 'thanks'

/**
 * Carte de la page d'avis : cinq étoiles, puis soit le départ vers la fiche
 * Google (5 étoiles), soit un commentaire qui reste à l'agence (1 à 4).
 */
export function ReviewPage({ id, agency, google, initialStars, closed }: { id: string; agency: string; google: string | null; initialStars: number; closed: boolean }) {
  const [stars, setStars] = useState(closed ? initialStars : 0)
  const [hover, setHover] = useState(0)
  const [step, setStep] = useState<Step>(closed ? 'thanks' : 'choose')
  const [comment, setComment] = useState('')
  const [link, setLink] = useState(google)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // À 5 étoiles : un court remerciement, puis la fiche Google de l'agence.
  useEffect(() => {
    if (step !== 'google' || !link) return
    const timer = window.setTimeout(() => {
      window.location.href = link
    }, 700)
    return () => window.clearTimeout(timer)
  }, [step, link])

  async function send(body: { stars: number; comment?: string }): Promise<{ ok?: boolean; google?: string | null; closed?: boolean } | null> {
    setBusy(true)
    setError(null)
    try {
      const response = await fetch('/api/avis', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, ...body }) })
      const data = (await response.json().catch(() => null)) as { ok?: boolean; google?: string | null; closed?: boolean } | null
      if (!response.ok || !data?.ok) throw new Error('refus')
      return data
    } catch {
      setError('Votre note n’a pas pu être enregistrée. Vérifiez votre connexion puis réessayez.')
      return null
    } finally {
      setBusy(false)
    }
  }

  async function choose(value: number) {
    if (busy) return
    setStars(value)
    const data = await send({ stars: value })
    if (!data) return
    if (data.closed) return setStep('thanks')
    if (value === 5) {
      if (data.google) setLink(data.google)
      return setStep(data.google || link ? 'google' : 'thanks')
    }
    setStep('comment')
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy) return
    const text = comment.trim()
    if (!text) return setError('Écrivez quelques mots avant d’envoyer.')
    const data = await send({ stars, comment: text })
    if (data) setStep('thanks')
  }

  const shown = hover || stars

  if (step === 'thanks') {
    return (
      <div className="px-6 py-10 text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-accent-soft text-2xl text-accent-ink">✓</div>
        <h1 className="mt-5 text-2xl font-semibold tracking-tight">Merci pour votre retour.</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-graphite">Votre message a bien été transmis à l&apos;agence. Il nous aide à faire mieux.</p>
      </div>
    )
  }

  if (step === 'google') {
    return (
      <div className="px-6 py-10 text-center">
        <p className="text-4xl leading-none tracking-[0.12em] text-amber-400" aria-hidden="true">
          ★★★★★
        </p>
        <h1 className="mt-5 text-2xl font-semibold tracking-tight">Merci beaucoup !</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-graphite">Nous vous emmenons sur Google pour publier votre avis…</p>
        {link && (
          <a href={link} className="mt-6 inline-flex items-center justify-center rounded-full bg-accent px-6 py-3 text-sm font-semibold text-white transition-transform hover:-translate-y-px">
            Publier mon avis sur Google
          </a>
        )}
      </div>
    )
  }

  return (
    <div className="px-6 py-8 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">Votre avis sur {agency}</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-graphite">Comment s&apos;est passée votre expérience avec nous ? Choisissez une note.</p>

      <div className="mt-6 flex justify-center gap-1.5" role="radiogroup" aria-label="Votre note" onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={stars === n}
            aria-label={`${n} étoile${n > 1 ? 's' : ''} : ${STAR_LEGENDS[n]}`}
            disabled={busy}
            onMouseEnter={() => setHover(n)}
            onFocus={() => setHover(n)}
            onBlur={() => setHover(0)}
            onClick={() => void choose(n)}
            className={`text-5xl leading-none transition-transform hover:scale-110 disabled:cursor-wait ${n <= shown ? 'text-amber-400' : 'text-line'}`}
          >
            ★
          </button>
        ))}
      </div>
      <p className="mt-3 h-5 text-sm font-medium text-graphite" aria-live="polite">
        {shown ? STAR_LEGENDS[shown] : ''}
      </p>

      {step === 'comment' && (
        <form onSubmit={(event) => void submit(event)} className="mt-5 text-left">
          <label htmlFor="avis-commentaire" className="block text-sm font-medium text-graphite">
            Dites-nous ce qui aurait pu être mieux
          </label>
          <p className="mt-1 text-xs text-muted">Votre message est lu par le responsable de l&apos;agence et n&apos;est pas publié.</p>
          <textarea
            id="avis-commentaire"
            rows={5}
            maxLength={2000}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            className="mt-3 w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-[15px] text-ink outline-none transition-colors placeholder:text-muted/70 focus:border-ink"
            placeholder="Votre message…"
          />
          <button type="submit" disabled={busy} className="mt-4 w-full rounded-full bg-accent px-5 py-3 text-sm font-semibold text-white transition-transform hover:-translate-y-px disabled:cursor-not-allowed disabled:opacity-60">
            {busy ? 'Envoi…' : 'Envoyer mon message'}
          </button>
        </form>
      )}

      {error && <p className="mt-4 text-sm text-red-700">{error}</p>}
    </div>
  )
}
