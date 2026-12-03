'use client'

import { useMemo, useState } from 'react'
import {
  type AgencySale,
  type AgencySaleDocument,
  type AgencyUser,
  DEFAULT_CASH_SENTINEL,
  agencyUserName,
  computeSale,
  todayIso,
} from '@/lib/agency'
import { createBrowserSupabase } from '@/lib/supabase'
import { DocumentList, DropZone, deleteDocument, uploadDocument } from './documents'
import { Money, describeError, fieldCls, ghostBtn, labelCls, primaryBtn } from './ui'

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
  buyer_last_name: string
  buyer_first_name: string
  buyer_address: string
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
    buyer_last_name: '',
    buyer_first_name: '',
    buyer_address: '',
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
    buyer_last_name: sale.buyer_last_name ?? '',
    buyer_first_name: sale.buyer_first_name ?? '',
    buyer_address: sale.buyer_address ?? '',
  }
}

/** « 1 250,50 » ou « 1250.5 » → 1250.5 ; vide → 0. */
function amount(value: string): number {
  const parsed = Number(value.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
}

/**
 * Saisie ou modification d'une vente, dans une fenêtre. Les montants calculés
 * s'affichent au fil de la frappe : le commercial voit sa commission avant
 * d'enregistrer. Le justificatif (PDF) déposé part avec la vente ; l'agent du
 * Mac le lit ensuite et compare avec ce qui a été saisi.
 */
export function SaleForm({
  sellers,
  sellerId,
  showAgency,
  initial,
  documents = [],
  onSaved,
  onDocumentAdded,
  onDocumentRemoved,
  onPreview,
  onCancel,
}: {
  /** Liste des commerciaux : affichée seulement s'il y a un choix (admin). */
  sellers: AgencyUser[]
  /** Commercial par défaut (la personne connectée). */
  sellerId: string
  /** Afficher la part agence (admins). */
  showAgency: boolean
  initial?: AgencySale | null
  /** Pièces déjà déposées sur la vente modifiée. */
  documents?: AgencySaleDocument[]
  onSaved: (sale: AgencySale) => void
  onDocumentAdded?: (doc: AgencySaleDocument) => void
  onDocumentRemoved?: (doc: AgencySaleDocument) => void
  onPreview?: (doc: AgencySaleDocument) => void
  onCancel?: () => void
}) {
  const [draft, setDraft] = useState<Draft>(() => (initial ? fromSale(initial) : emptyDraft(sellerId)))
  const [pending, setPending] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)

  /** Vente existante : la pièce part tout de suite. Nouvelle vente : elle attend l'enregistrement. */
  async function addFiles(files: File[]) {
    if (!initial) return setPending((list) => [...list, ...files])
    setUploading(true)
    setError(null)
    try {
      for (const file of files) onDocumentAdded?.(await uploadDocument(initial.id, file))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Dépôt impossible.')
    } finally {
      setUploading(false)
    }
  }

  async function removeDocument(doc: AgencySaleDocument) {
    if (!window.confirm(`Retirer la pièce « ${doc.filename} » ?`)) return
    try {
      await deleteDocument(doc.id)
      onDocumentRemoved?.(doc)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Suppression impossible.')
    }
  }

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
      buyer_last_name: draft.buyer_last_name.trim() || null,
      buyer_first_name: draft.buyer_first_name.trim() || null,
      buyer_address: draft.buyer_address.trim().replace(/\s*\n\s*/g, ', ') || null,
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
    // Acheteur obligatoire ; les ventes saisies avant l'ajout du champ restent
    // modifiables sans lui.
    const buyerWasKnown = Boolean(initial && (initial.buyer_last_name || initial.buyer_first_name || initial.buyer_address))
    if ((!initial || buyerWasKnown) && (!payload.buyer_last_name || !payload.buyer_first_name || !payload.buyer_address)) {
      setError("Indiquez le nom, le prénom et l'adresse de l'acheteur.")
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
      const saved = data as AgencySale
      // Les pièces choisies avant l'enregistrement partent maintenant.
      const failed: string[] = []
      if (pending.length) {
        setUploading(true)
        for (const file of pending) {
          try {
            onDocumentAdded?.(await uploadDocument(saved.id, file))
          } catch {
            failed.push(file.name)
          }
        }
        setUploading(false)
        setPending([])
      }
      if (failed.length) window.alert(`Vente enregistrée, mais ${failed.length} pièce(s) n'ont pas pu être déposées : ${failed.join(', ')}. Rouvrez la vente pour réessayer.`)
      onSaved(saved)
      if (!initial) setDraft(emptyDraft(draft.seller_id))
    } catch (cause) {
      console.error('[agence] vente refusée', { payload, cause })
      setError(describeError(cause))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit}>
      {error && (
        <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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

      <fieldset className="mt-6">
        <legend className="text-sm font-semibold">Acheteur</legend>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <label className={labelCls} htmlFor="buyer_last_name">
              Nom
            </label>
            <input id="buyer_last_name" autoComplete="off" className={fieldCls} value={draft.buyer_last_name} onChange={set('buyer_last_name')} />
          </div>
          <div>
            <label className={labelCls} htmlFor="buyer_first_name">
              Prénom
            </label>
            <input id="buyer_first_name" autoComplete="off" className={fieldCls} value={draft.buyer_first_name} onChange={set('buyer_first_name')} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls} htmlFor="buyer_address">
              Adresse
            </label>
            <input
              id="buyer_address"
              autoComplete="off"
              placeholder="12 rue de la République, 03100 Montluçon"
              className={fieldCls}
              value={draft.buyer_address}
              onChange={set('buyer_address')}
            />
          </div>
        </div>
      </fieldset>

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
        <input id="comment" className={fieldCls} value={draft.comment} onChange={set('comment')} placeholder="Particularité, reprise…" />
      </div>

      <div className="mt-5">
        <p className={labelCls}>Justificatif</p>
        <DropZone onFiles={(files) => void addFiles(files)} disabled={uploading} compact={documents.length > 0 || pending.length > 0} />
        <DocumentList
          documents={documents}
          pending={pending}
          onRemove={initial ? (doc) => void removeDocument(doc) : undefined}
          onRemovePending={(index) => setPending((list) => list.filter((_, i) => i !== index))}
          onPreview={(doc) => onPreview?.(doc)}
        />
        {uploading && <p className="mt-1.5 text-xs text-muted">Envoi en cours…</p>}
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

      <div className="mt-6 flex justify-end gap-2">
        {onCancel && (
          <button type="button" onClick={onCancel} className={ghostBtn}>
            Annuler
          </button>
        )}
        <button type="submit" disabled={saving || uploading} className={primaryBtn}>
          {saving ? 'Enregistrement…' : initial ? 'Enregistrer' : 'Ajouter la vente'}
        </button>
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
