'use client'

import { useMemo, useState } from 'react'
import {
  type AgencySale,
  type AgencyUser,
  DEFAULT_CASH_SENTINEL,
  agencyUserName,
  computeSale,
  todayIso,
} from '@/lib/agency'
import { createBrowserSupabase } from '@/lib/supabase'
import { Money, cardCls, describeError, fieldCls, ghostBtn, labelCls, primaryBtn } from './ui'

type Draft = {
  seller_id: string
  sold_at: string
  vehicle: string
  plate: string
  road_fees_ttc: string
  intermediation_ttc: string
  warranty_extension: string
  warranty_cost: string
  cleaning_cost: string
  cash_sentinel_cost: string
  comment: string
}

function emptyDraft(sellerId: string): Draft {
  return {
    seller_id: sellerId,
    sold_at: todayIso(),
    vehicle: '',
    plate: '',
    road_fees_ttc: '',
    intermediation_ttc: '',
    warranty_extension: '',
    warranty_cost: '',
    cleaning_cost: '',
    cash_sentinel_cost: String(DEFAULT_CASH_SENTINEL),
    comment: '',
  }
}

function fromSale(sale: AgencySale): Draft {
  const s = (value: number) => (value === 0 ? '' : String(value))
  return {
    seller_id: sale.seller_id,
    sold_at: sale.sold_at,
    vehicle: sale.vehicle,
    plate: sale.plate ?? '',
    road_fees_ttc: s(sale.road_fees_ttc),
    intermediation_ttc: s(sale.intermediation_ttc),
    warranty_extension: s(sale.warranty_extension),
    warranty_cost: s(sale.warranty_cost),
    cleaning_cost: s(sale.cleaning_cost),
    cash_sentinel_cost: String(sale.cash_sentinel_cost),
    comment: sale.comment ?? '',
  }
}

/** « 1 250,50 » ou « 1250.5 » → 1250.5 ; vide → 0. */
function amount(value: string): number {
  const parsed = Number(value.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
}

/**
 * Saisie ou modification d'une vente. Les montants calculés s'affichent au fil
 * de la frappe : le commercial voit sa commission avant d'enregistrer.
 */
export function SaleForm({
  sellers,
  sellerId,
  showAgency,
  initial,
  onSaved,
  onCancel,
}: {
  /** Liste des commerciaux : affichée seulement s'il y a un choix (admin). */
  sellers: AgencyUser[]
  /** Commercial par défaut (la personne connectée). */
  sellerId: string
  /** Afficher la part agence (admins). */
  showAgency: boolean
  initial?: AgencySale | null
  onSaved: (sale: AgencySale) => void
  onCancel?: () => void
}) {
  const [draft, setDraft] = useState<Draft>(() => (initial ? fromSale(initial) : emptyDraft(sellerId)))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const set = (key: keyof Draft) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setDraft((current) => ({ ...current, [key]: event.target.value }))

  const payload = useMemo(
    () => ({
      seller_id: draft.seller_id,
      sold_at: draft.sold_at,
      vehicle: draft.vehicle.trim(),
      plate: draft.plate.trim().toUpperCase() || null,
      road_fees_ttc: amount(draft.road_fees_ttc),
      intermediation_ttc: amount(draft.intermediation_ttc),
      warranty_extension: amount(draft.warranty_extension),
      warranty_cost: amount(draft.warranty_cost),
      cleaning_cost: amount(draft.cleaning_cost),
      cash_sentinel_cost: amount(draft.cash_sentinel_cost),
      comment: draft.comment.trim() || null,
    }),
    [draft],
  )

  const figures = useMemo(() => computeSale(payload), [payload])
  const pickSeller = sellers.length > 1

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!payload.vehicle) {
      setError('Indiquez la marque et le modèle du véhicule.')
      return
    }
    if (!payload.sold_at) {
      setError('Indiquez la date de la vente.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const supabase = createBrowserSupabase()
      const query = initial
        ? supabase.from('agency_sales').update(payload).eq('id', initial.id)
        : supabase.from('agency_sales').insert(payload)
      // `select` : une écriture refusée par RLS répond « ok » sans ligne.
      const { data, error: dbError } = await query.select('*').single()
      if (dbError) throw dbError
      if (!data) throw new Error('la base n\'a rien enregistré')
      onSaved(data as AgencySale)
      if (!initial) setDraft(emptyDraft(draft.seller_id))
    } catch (cause) {
      console.error('[agence] vente refusée', { payload, cause })
      setError(describeError(cause))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className={cardCls}>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-lg font-semibold tracking-tight">{initial ? 'Modifier la vente' : 'Ajouter une vente'}</h2>
        {onCancel && (
          <button type="button" onClick={onCancel} className="text-sm text-muted underline-offset-2 hover:underline">
            Annuler
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}

      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {pickSeller && (
          <div>
            <label className={labelCls} htmlFor="seller">
              Commercial
            </label>
            <select id="seller" className={fieldCls} value={draft.seller_id} onChange={set('seller_id')}>
              {sellers.map((seller) => (
                <option key={seller.id} value={seller.id}>
                  {agencyUserName(seller)}
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className={labelCls} htmlFor="sold_at">
            Date de vente
          </label>
          <input id="sold_at" type="date" required className={fieldCls} value={draft.sold_at} onChange={set('sold_at')} />
        </div>
        <div className={pickSeller ? '' : 'sm:col-span-1 lg:col-span-2'}>
          <label className={labelCls} htmlFor="vehicle">
            Marque et modèle
          </label>
          <input
            id="vehicle"
            required
            placeholder="Peugeot 3008 1.5 BlueHDi"
            className={fieldCls}
            value={draft.vehicle}
            onChange={set('vehicle')}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="plate">
            Immatriculation
          </label>
          <input id="plate" placeholder="AB-123-CD" className={`${fieldCls} uppercase`} value={draft.plate} onChange={set('plate')} />
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <fieldset>
          <legend className="text-sm font-semibold">Facturé au client (TTC)</legend>
          <div className="mt-3 grid gap-4 sm:grid-cols-3">
            <AmountField id="road_fees_ttc" label="Mise à la route TTC" value={draft.road_fees_ttc} onChange={set('road_fees_ttc')} />
            <AmountField
              id="intermediation_ttc"
              label="Intermédiation TTC"
              value={draft.intermediation_ttc}
              onChange={set('intermediation_ttc')}
            />
            <AmountField
              id="warranty_extension"
              label="Extension de garantie"
              value={draft.warranty_extension}
              onChange={set('warranty_extension')}
            />
          </div>
        </fieldset>

        <fieldset>
          <legend className="text-sm font-semibold">Coûts (HT)</legend>
          <div className="mt-3 grid gap-4 sm:grid-cols-3">
            <AmountField id="warranty_cost" label="Garantie (achat)" value={draft.warranty_cost} onChange={set('warranty_cost')} />
            <AmountField id="cleaning_cost" label="Prépa esthétique" value={draft.cleaning_cost} onChange={set('cleaning_cost')} />
            <AmountField
              id="cash_sentinel_cost"
              label="Cash Sentinel"
              value={draft.cash_sentinel_cost}
              onChange={set('cash_sentinel_cost')}
            />
          </div>
        </fieldset>
      </div>

      <div className="mt-5">
        <label className={labelCls} htmlFor="comment">
          Commentaire <span className="font-normal text-muted">(facultatif)</span>
        </label>
        <input id="comment" className={fieldCls} value={draft.comment} onChange={set('comment')} placeholder="Client, particularité…" />
      </div>

      {/* Aperçu en direct */}
      <div className="mt-6 grid gap-3 rounded-xl bg-paper px-4 py-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <Preview label="Total TTC" value={figures.totalTtc} />
        <Preview label="CA HT" value={figures.revenueHt} hint="inter. HT + MAR HT + marge garantie" />
        <Preview label="Marge garantie" value={figures.warrantyMargin} hint={figures.tca > 0 ? `TCA ${figures.tca.toFixed(2)} €` : undefined} />
        <Preview label="Commission agent" value={figures.agentCommission} strong />
        {showAgency && (
          <>
            <Preview label="Commission agence" value={figures.agencyCommission} />
            <Preview label="Nettoyage" value={-figures.cleaning} />
            <Preview label="Net agence" value={figures.agencyNet} strong />
          </>
        )}
      </div>

      <div className="mt-5 flex justify-end">
        <button type="submit" disabled={saving} className={primaryBtn}>
          {saving ? 'Enregistrement…' : initial ? 'Enregistrer' : 'Ajouter la vente'}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className={`${ghostBtn} ml-2`}>
            Annuler
          </button>
        )}
      </div>
    </form>
  )
}

function AmountField({
  id,
  label,
  value,
  onChange,
}: {
  id: string
  label: string
  value: string
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void
}) {
  return (
    <div>
      <label className={labelCls} htmlFor={id}>
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          placeholder="0"
          className={`${fieldCls} pr-8 text-right tabular-nums`}
          value={value}
          onChange={onChange}
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">€</span>
      </div>
    </div>
  )
}

function Preview({ label, value, hint, strong }: { label: string; value: number; hint?: string; strong?: boolean }) {
  return (
    <div>
      <p className="text-xs text-muted">{label}</p>
      <p className={strong ? 'text-base font-semibold text-accent-ink' : ''}>
        <Money value={value} cents />
      </p>
      {hint && <p className="text-[11px] text-muted">{hint}</p>}
    </div>
  )
}
