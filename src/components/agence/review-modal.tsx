'use client'

import { useState } from 'react'
import { type AgencySale, REVIEW_PARTIES, REVIEW_PARTY_LABEL, type ReviewParty, buyerName, reviewOf } from '@/lib/agency'
import { createBrowserSupabase } from '@/lib/supabase'
import { Modal, describeError, fieldCls, ghostBtn, labelCls, primaryBtn } from './ui'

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

/**
 * Avis Google d'une vente : celui du vendeur (propriétaire) et celui de
 * l'acheteur, saisis quand ils arrivent. Étoiles + commentaire recopié.
 */
export function ReviewModal({ sale, onSaved, onClose }: { sale: AgencySale; onSaved: (sale: AgencySale) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<Draft>(() => ({
    vendor: { stars: sale.vendor_review_stars ?? 0, text: sale.vendor_review_text ?? '' },
    buyer: { stars: sale.buyer_review_stars ?? 0, text: sale.buyer_review_text ?? '' },
  }))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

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
      <div className="mt-5 grid gap-6 md:grid-cols-2">
        {REVIEW_PARTIES.map((party) => (
          <fieldset key={party} className="rounded-2xl border border-line p-4">
            <legend className="px-1 text-sm font-semibold">
              {REVIEW_PARTY_LABEL[party]}
              {who[party] && <span className="ml-2 font-normal text-muted">{who[party]}</span>}
            </legend>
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
  const items = REVIEW_PARTIES.map((party) => ({ party, review: reviewOf(sale, party) }))
  const content = (
    <span className="inline-flex flex-col gap-0.5">
      {items.map(({ party, review }) => (
        <span key={party} className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs" title={review?.text ?? undefined}>
          <span className="w-3 text-muted">{party === 'vendor' ? 'V' : 'A'}</span>
          {review ? <Stars value={review.stars} size="text-xs" /> : <span className="text-muted">—</span>}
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
