'use client'

import { useEffect, useState } from 'react'
import { type AgencySale, REVIEW_PARTIES, REVIEW_PARTY_LABEL, type ReviewParty, buyerName, reviewOf } from '@/lib/agency'
import { EMAIL_RE, type ReviewRequest, partyName } from '@/lib/review-request'
import { createBrowserSupabase } from '@/lib/supabase'
import { IconMail, Modal, describeError, fieldCls, ghostBtn, labelCls, primaryBtn } from './ui'

/** Étoiles d'un avis : pleines en ambre, vides en gris. */
export function Stars({ value, size = 'text-sm' }: { value: number; size?: string }) {
  return (
    <span className={`inline-flex ${size} leading-none`} aria-label={`${value} étoile${value > 1 ? 's' : ''} sur 5`} title={`${value}/5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} className={n <= value ? 'text-amber-500' : 'text-line'} aria-hidden="true">
          ★
        </span>
      ))}
    </span>
  )
}

/** Choix du nombre d'étoiles (1 à 5), 0 = pas d'avis. */
function StarPicker({ value, onChange, id }: { value: number; onChange: (stars: number) => void; id: string }) {
  return (
    <div className="flex items-center gap-1" role="radiogroup" aria-labelledby={id}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} étoile${n > 1 ? 's' : ''}`}
          onClick={() => onChange(value === n ? 0 : n)}
          className={`text-2xl leading-none transition-transform hover:scale-110 ${n <= value ? 'text-amber-500' : 'text-line hover:text-amber-300'}`}
        >
          ★
        </button>
      ))}
      <span className="ml-2 text-xs text-muted">{value ? `${value}/5` : 'Pas d’avis'}</span>
    </div>
  )
}

type Draft = Record<ReviewParty, { stars: number; text: string }>

const day = (iso: string) => new Date(iso).toLocaleDateString('fr-FR')

/**
 * Demande d'avis par e-mail à l'une des deux personnes de la vente : adresse,
 * bouton d'envoi, puis ce qu'elle a répondu sur notre page (note, et commentaire
 * resté chez nous quand la note est de 1 à 4).
 */
function ReviewRequestPanel({
  sale,
  party,
  requests,
  blocked,
  onSent,
}: {
  sale: AgencySale
  party: ReviewParty
  requests: ReviewRequest[]
  /** Vendeur : ce qui empêche l'envoi (ses deux documents ne passent pas le garde-fou). Vide : rien ne bloque. */
  blocked: string[]
  onSent: (sale: AgencySale, request: ReviewRequest) => void
}) {
  const [email, setEmail] = useState((party === 'vendor' ? sale.vendor_email : sale.buyer_email) ?? '')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const known = Boolean(partyName(sale, party))
  const last = requests[0] ?? null
  const answered = requests.filter((request) => request.stars)
  // Une seule demande par adresse : le bouton ne sert qu'à écrire à une autre adresse (adresse corrigée).
  const typed = email.trim().toLowerCase()
  const alreadySent = requests.some((request) => request.email.toLowerCase() === typed)

  async function send() {
    const to = email.trim()
    if (!EMAIL_RE.test(to)) return setError('Adresse e-mail invalide.')
    setSending(true)
    setError(null)
    try {
      const response = await fetch('/api/agence/avis', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ saleId: sale.id, party, email: to }) })
      const data = (await response.json().catch(() => null)) as { sale?: AgencySale; request?: ReviewRequest; error?: string } | null
      if (!response.ok || !data?.sale || !data.request) throw new Error(data?.error ?? 'Envoi impossible.')
      onSent(data.sale, data.request)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Envoi impossible.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="mb-4 rounded-xl bg-paper p-3">
      <label className={labelCls} htmlFor={`mail-${party}`}>
        Demander l&apos;avis par e-mail
      </label>
      {blocked.length ? (
        <div className="text-xs text-amber-800">
          <p>Pas de demande au vendeur tant que le certificat de cession et la carte grise barrée ne sont pas au vert :</p>
          <ul className="mt-1 list-disc pl-4">
            {blocked.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      ) : known ? (
        <>
          {party === 'vendor' && <p className="mb-2 text-xs text-muted">Le mail part avec le certificat de cession et la carte grise barrée en pièces jointes.</p>}
          <input id={`mail-${party}`} type="email" autoComplete="off" placeholder="adresse@exemple.fr" className={fieldCls} value={email} onChange={(event) => setEmail(event.target.value)} />
          <button type="button" onClick={() => void send()} disabled={sending || !email.trim() || alreadySent} className={`${primaryBtn} mt-2 w-full`}>
            {sending ? 'Envoi…' : last ? 'Envoyer à cette autre adresse' : 'Envoyer la demande d’avis'}
          </button>
          {alreadySent && <p className="mt-2 text-xs text-muted">{last?.bounced_at ? 'Corrigez l’adresse ci-dessus pour renvoyer la demande.' : 'Demande déjà envoyée à cette adresse : pas de second envoi.'}</p>}
        </>
      ) : (
        <p className="text-xs text-muted">{party === 'vendor' ? 'Renseignez d’abord le vendeur sur la vente.' : 'Renseignez d’abord l’acheteur sur la vente.'}</p>
      )}
      {error && <p className="mt-2 text-xs text-red-700">{error}</p>}
      {last?.bounced_at && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-red-700">
          <IconMail className="mt-px h-3.5 w-3.5 shrink-0" />
          <span>
            Mail du {day(last.created_at)} à {last.email} non remis : {last.bounce_reason ?? 'mail non remis'}.
          </span>
        </p>
      )}
      {last && !last.bounced_at && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-muted">
          <IconMail className="mt-px h-3.5 w-3.5 shrink-0 text-emerald-700" />
          <span>
            Mail envoyé le {day(last.created_at)} à {last.email}
            {last.documents?.length ? ` avec ${last.documents.length} pièce${last.documents.length > 1 ? 's' : ''} jointe${last.documents.length > 1 ? 's' : ''}` : ''}
            {requests.length > 1 ? ` (${requests.length} envois)` : ''}
            {answered.length === 0 ? ' · pas encore de réponse' : ''}
          </span>
        </p>
      )}
      {answered.map((request) => (
        <div key={request.id} className="mt-2 rounded-lg border border-line bg-white p-2.5 text-xs">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <Stars value={request.stars!} size="text-xs" />
            <span className="text-muted">
              {request.stars === 5 ? 'conduit(e) sur Google' : 'note restée chez nous'}
              {request.rated_at ? ` · ${day(request.rated_at)}` : ''}
            </span>
          </p>
          {request.comment && <p className="mt-1.5 whitespace-pre-wrap text-graphite">{request.comment}</p>}
        </div>
      ))}
    </div>
  )
}

/**
 * Avis Google d'une vente : celui du vendeur (propriétaire) et celui de
 * l'acheteur, saisis quand ils arrivent. Étoiles + commentaire recopié.
 */
export function ReviewModal({
  sale,
  onSaved,
  onUpdated,
  onClose,
}: {
  sale: AgencySale
  onSaved: (sale: AgencySale) => void
  /** Vente modifiée sans fermer la fenêtre (demande d'avis envoyée). */
  onUpdated?: (sale: AgencySale) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState<Draft>(() => ({
    vendor: { stars: sale.vendor_review_stars ?? 0, text: sale.vendor_review_text ?? '' },
    buyer: { stars: sale.buyer_review_stars ?? 0, text: sale.buyer_review_text ?? '' },
  }))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Demandes d'avis par e-mail : affichées seulement quand la fonction est réglée (lien Google + envoi de mails).
  const [asking, setAsking] = useState<{ enabled: boolean; requests: ReviewRequest[]; vendorBlocked: string[] }>({ enabled: false, requests: [], vendorBlocked: [] })

  useEffect(() => {
    let alive = true
    fetch(`/api/agence/avis?sale=${sale.id}`, { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { enabled?: boolean; requests?: ReviewRequest[]; vendorBlocked?: string[] } | null) => {
        if (alive && data) setAsking({ enabled: Boolean(data.enabled), requests: data.requests ?? [], vendorBlocked: data.vendorBlocked ?? [] })
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [sale.id])

  async function save() {
    setSaving(true)
    setError(null)
    const now = new Date().toISOString()
    const field = (party: ReviewParty) => {
      const current = reviewOf(sale, party)
      const next = draft[party]
      const stars = next.stars || null
      return {
        [`${party}_review_stars`]: stars,
        [`${party}_review_text`]: stars ? next.text.trim() || null : null,
        [`${party}_review_at`]: stars ? current?.at ?? now : null,
      }
    }
    const { data, error: dbError } = await createBrowserSupabase()
      .from('agency_sales')
      .update({ ...field('vendor'), ...field('buyer') })
      .eq('id', sale.id)
      .select('*')
      .single()
    setSaving(false)
    if (dbError || !data) return setError(describeError(dbError ?? "la base n'a rien enregistré"))
    onSaved(data as AgencySale)
  }

  const who: Record<ReviewParty, string | null> = { vendor: sale.vendor_name, buyer: buyerName(sale) }

  return (
    <Modal title="Avis Google" subtitle={`${sale.vehicle}${sale.plate ? ` · ${sale.plate}` : ''}`} onClose={onClose} width="max-w-3xl">
      <p className="text-sm text-muted">Recopiez l&apos;avis laissé sur la fiche Google de l&apos;agence : le nombre d&apos;étoiles et le commentaire. Deux avis possibles par vente, l&apos;objectif est d&apos;en obtenir la moitié.</p>
      {asking.enabled && <p className="mt-2 text-sm text-muted">La demande par e-mail conduit sur une page de notre site : à 5 étoiles la personne arrive sur notre fiche Google, de 1 à 4 son commentaire reste ici.</p>}
      <div className="mt-5 grid gap-6 md:grid-cols-2">
        {REVIEW_PARTIES.map((party) => (
          <fieldset key={party} className="rounded-2xl border border-line p-4">
            <legend className="px-1 text-sm font-semibold">
              {REVIEW_PARTY_LABEL[party]}
              {who[party] && <span className="ml-2 font-normal text-muted">{who[party]}</span>}
            </legend>
            {(asking.enabled || asking.requests.some((request) => request.party === party)) && (
              <ReviewRequestPanel
                sale={sale}
                party={party}
                requests={asking.requests.filter((request) => request.party === party)}
                blocked={party === 'vendor' ? asking.vendorBlocked : []}
                onSent={(updated, request) => {
                  setAsking((state) => ({ ...state, requests: [request, ...state.requests] }))
                  onUpdated?.(updated)
                }}
              />
            )}
            <p id={`stars-${party}`} className={labelCls}>
              Étoiles
            </p>
            <StarPicker id={`stars-${party}`} value={draft[party].stars} onChange={(stars) => setDraft((d) => ({ ...d, [party]: { ...d[party], stars } }))} />
            <label className={`${labelCls} mt-4`} htmlFor={`text-${party}`}>
              Commentaire
            </label>
            <textarea
              id={`text-${party}`}
              rows={5}
              value={draft[party].text}
              onChange={(event) => setDraft((d) => ({ ...d, [party]: { ...d[party], text: event.target.value } }))}
              placeholder="Copiez le texte de l’avis…"
              className={fieldCls}
              disabled={draft[party].stars === 0}
            />
            {reviewOf(sale, party)?.at && <p className="mt-1 text-xs text-muted">Saisi le {new Date(reviewOf(sale, party)!.at!).toLocaleDateString('fr-FR')}</p>}
          </fieldset>
        ))}
      </div>
      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className={ghostBtn}>
          Annuler
        </button>
        <button type="button" onClick={() => void save()} disabled={saving} className={primaryBtn}>
          {saving ? 'Enregistrement…' : 'Enregistrer les avis'}
        </button>
      </div>
    </Modal>
  )
}

/** Cellule compacte : « V ★★★★☆ · A ★★★★★ », ou ce qu'il manque. */
export function ReviewCell({ sale, onClick }: { sale: AgencySale; onClick?: () => void }) {
  const items = REVIEW_PARTIES.map((party) => ({
    party,
    review: reviewOf(sale, party),
    asked: party === 'vendor' ? sale.vendor_review_asked_at : sale.buyer_review_asked_at,
    bounced: party === 'vendor' ? sale.vendor_review_bounced_at : sale.buyer_review_bounced_at,
    feedback: party === 'vendor' ? sale.vendor_feedback_stars : sale.buyer_feedback_stars,
  }))
  const content = (
    <span className="inline-flex flex-col gap-0.5">
      {items.map(({ party, review, asked, bounced, feedback }) => (
        <span key={party} className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs" title={review?.text ?? undefined}>
          <span className="w-3 text-muted">{party === 'vendor' ? 'V' : 'A'}</span>
          {asked && (
            <span className={bounced ? 'text-red-700' : 'text-emerald-700'} title={bounced ? `Mail du ${new Date(asked).toLocaleDateString('fr-FR')} non remis : adresse à corriger` : `Mail de demande d’avis envoyé le ${new Date(asked).toLocaleDateString('fr-FR')}`}>
              <IconMail className="h-3.5 w-3.5" />
              <span className="sr-only">{bounced ? 'Mail non remis' : 'Mail envoyé'}</span>
            </span>
          )}
          {review ? (
            <Stars value={review.stars} size="text-xs" />
          ) : feedback ? (
            <span className={feedback === 5 ? 'text-emerald-700' : 'text-amber-700'} title={feedback === 5 ? 'A choisi 5 étoiles sur notre page : conduit(e) sur Google' : 'Note donnée sur notre page, restée chez nous'}>
              {feedback === 5 ? '5/5 → Google' : `${feedback}/5 chez nous`}
            </span>
          ) : asked && bounced ? (
            <span className="text-red-700" title="Le mail de demande d’avis est revenu : corrigez l’adresse dans la fenêtre « Avis Google »">
              adresse à corriger
            </span>
          ) : asked ? (
            <span className="text-muted" title="Demande d’avis envoyée par e-mail, pas encore de réponse">
              demandé le {new Date(asked).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })}
            </span>
          ) : (
            <span className="text-muted">—</span>
          )}
        </span>
      ))}
    </span>
  )
  if (!onClick) return content
  return (
    <button type="button" onClick={onClick} className="rounded-md px-1 py-0.5 text-left hover:bg-paper" title="Saisir ou modifier les avis Google">
      {content}
    </button>
  )
}
