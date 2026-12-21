'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  type AgencySale,
  type AgencySaleDocument,
  type AgencyUser,
  type DocumentKind,
  DEFAULT_CASH_SENTINEL,
  DOCUMENT_KIND_LABEL,
  ctRequired,
  ctWaived,
  requiredKinds,
  agencyUserName,
  agentShare,
  computeSale,
  docsRequired,
  formatEuros,
  greenKinds,
  isCurrent,
  todayIso,
} from '@/lib/agency'
import { brandLabel, formatKm, humanTitle } from '@/lib/listings'
import { createBrowserSupabase } from '@/lib/supabase'
import { DossierSlots, type PendingDocument, deleteDocument, uploadDocument } from './documents'
import { Money, describeError, fieldCls, ghostBtn, labelCls, primaryBtn } from './ui'

type Draft = {
  seller_id: string
  sold_at: string
  source_ref: string
  vehicle: string
  plate: string
  first_registration: string
  no_ct: boolean
  no_ct_reason: string
  no_warranty: boolean
  road_fees_ttc: string
  intermediation_ttc: string
  warranty_extension: string
  warranty_cost: string
  cleaning_cost: string
  cash_sentinel_cost: string
  comment: string
  buyer_last_name: string
  buyer_first_name: string
  buyer_street: string
  buyer_postal_code: string
  buyer_city: string
  net_seller_price: string
  vendor_name: string
  vendor_street: string
  vendor_postal_code: string
  vendor_city: string
  docs_exempt: boolean
  split: boolean
  split_with: string
  eplaque: boolean
  eplaque_ref: string
  eplaque_done: boolean
}

/** Véhicule du stock proposé dans la liste des numéros VO. */
export type StockItem = { source_ref: string; title: string; status: string; brand: string | null; model: string | null; year: number | null; mileage: number | null; first_registration: string | null }

export type SalePrefill = { source_ref?: string; vehicle?: string }

function emptyDraft(sellerId: string, prefill?: SalePrefill): Draft {
  return {
    seller_id: sellerId,
    sold_at: todayIso(),
    source_ref: prefill?.source_ref ?? '',
    vehicle: prefill?.vehicle ?? '',
    plate: '',
    first_registration: '',
    no_ct: false,
    no_ct_reason: '',
    no_warranty: false,
    road_fees_ttc: '',
    intermediation_ttc: '',
    warranty_extension: '',
    warranty_cost: '',
    cleaning_cost: '',
    cash_sentinel_cost: String(DEFAULT_CASH_SENTINEL),
    comment: '',
    buyer_last_name: '',
    buyer_first_name: '',
    buyer_street: '',
    buyer_postal_code: '',
    buyer_city: '',
    net_seller_price: '',
    vendor_name: '',
    vendor_street: '',
    vendor_postal_code: '',
    vendor_city: '',
    docs_exempt: false,
    split: false,
    split_with: '',
    eplaque: false,
    eplaque_ref: '',
    eplaque_done: false,
  }
}

function fromSale(sale: AgencySale): Draft {
  const s = (value: number) => (value === 0 ? '' : String(value))
  return {
    seller_id: sale.seller_id,
    sold_at: sale.sold_at,
    source_ref: sale.source_ref ?? '',
    vehicle: sale.vehicle,
    plate: sale.plate ?? '',
    first_registration: sale.first_registration ?? '',
    no_ct: sale.no_ct,
    no_ct_reason: sale.no_ct_reason ?? '',
    no_warranty: sale.no_warranty,
    road_fees_ttc: s(sale.road_fees_ttc),
    intermediation_ttc: s(sale.intermediation_ttc),
    warranty_extension: s(sale.warranty_extension),
    warranty_cost: s(sale.warranty_cost),
    cleaning_cost: s(sale.cleaning_cost),
    cash_sentinel_cost: String(sale.cash_sentinel_cost),
    comment: sale.comment ?? '',
    buyer_last_name: sale.buyer_last_name ?? '',
    buyer_first_name: sale.buyer_first_name ?? '',
    buyer_street: sale.buyer_street ?? '',
    buyer_postal_code: sale.buyer_postal_code ?? '',
    buyer_city: sale.buyer_city ?? '',
    net_seller_price: sale.net_seller_price === null ? '' : String(sale.net_seller_price),
    vendor_name: sale.vendor_name ?? '',
    vendor_street: sale.vendor_street ?? '',
    vendor_postal_code: sale.vendor_postal_code ?? '',
    vendor_city: sale.vendor_city ?? '',
    docs_exempt: sale.docs_exempt,
    split: Boolean(sale.split_with),
    split_with: sale.split_with ?? '',
    eplaque: sale.eplaque,
    eplaque_ref: sale.eplaque_ref ?? '',
    eplaque_done: Boolean(sale.eplaque_done_at),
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
  team = [],
  sellerId,
  showAgency,
  initial,
  prefill,
  documents = [],
  onSaved,
  onDocumentAdded,
  onDocumentRemoved,
  onPreview,
  onCancel,
}: {
  /** Liste des commerciaux : affichée seulement s'il y a un choix (admin). */
  sellers: AgencyUser[]
  /** Toute l'équipe, pour choisir avec qui la vente est scindée. */
  team?: AgencyUser[]
  /** Commercial par défaut (la personne connectée). */
  sellerId: string
  /** Afficher la part agence (admins). */
  showAgency: boolean
  initial?: AgencySale | null
  /** Nouvelle vente ouverte depuis une fiche véhicule : numéro VO et désignation déjà remplis. */
  prefill?: SalePrefill
  /** Pièces déjà déposées sur la vente modifiée. */
  documents?: AgencySaleDocument[]
  onSaved: (sale: AgencySale) => void
  onDocumentAdded?: (doc: AgencySaleDocument) => void
  onDocumentRemoved?: (doc: AgencySaleDocument) => void
  onPreview?: (doc: AgencySaleDocument) => void
  onCancel?: () => void
}) {
  const [draft, setDraft] = useState<Draft>(() => (initial ? fromSale(initial) : emptyDraft(sellerId, prefill)))
  const [stock, setStock] = useState<StockItem[]>([])

  // Numéros VO du stock (et des véhicules retirés récemment) pour relier la vente à la fiche.
  useEffect(() => {
    fetch('/api/agence/vehicules', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((json: { stock?: StockItem[] } | null) => setStock(json?.stock ?? []))
      .catch(() => undefined)
  }, [])

  // Sélection marque → modèle → véhicule parmi le stock du site annonces.
  const [stockBrand, setStockBrand] = useState('')
  const [stockModel, setStockModel] = useState('')
  useEffect(() => {
    // Vente existante ou formulaire pré-rempli : retrouver marque et modèle du VO.
    const item = stock.find((entry) => entry.source_ref === draft.source_ref)
    if (item) {
      setStockBrand(item.brand ?? '')
      setStockModel(item.model ?? '')
    }
    // Seulement quand le stock arrive : le VO courant ne doit pas repiloter les listes à chaque frappe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stock])
  const stockBrands = useMemo(() => {
    const map = new Map<string, string>()
    for (const item of stock) if (item.brand) map.set(item.brand, brandLabel(item.brand))
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], 'fr'))
  }, [stock])
  const stockModels = useMemo(() => {
    const map = new Map<string, string>()
    for (const item of stock) if (item.brand === stockBrand && item.model) map.set(item.model, humanTitle(item.model))
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], 'fr'))
  }, [stock, stockBrand])
  const stockVehicles = useMemo(() => stock.filter((item) => item.brand === stockBrand && item.model === stockModel), [stock, stockBrand, stockModel])

  function chooseStockBrand(value: string) {
    setStockBrand(value)
    setStockModel('')
    setDraft((current) => ({ ...current, source_ref: '' }))
  }
  function chooseStockModel(value: string) {
    setStockModel(value)
    setDraft((current) => ({ ...current, source_ref: '' }))
  }
  function chooseStockVehicle(ref: string) {
    const item = stock.find((entry) => entry.source_ref === ref)
    setDraft((current) => ({
      ...current,
      source_ref: item ? item.source_ref : '',
      vehicle: item ? item.title : current.vehicle,
      // Date de mise en circulation de la fiche (année seule : 1er janvier, à corriger si besoin) : décide si le CT est exigé.
      first_registration: item ? (item.first_registration ?? (item.year ? `${item.year}-01-01` : current.first_registration)) : current.first_registration,
    }))
  }

  const [pending, setPending] = useState<PendingDocument[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)

  /** Vente existante : la pièce part tout de suite. Nouvelle vente : elle attend l'enregistrement. */
  async function addFiles(kind: DocumentKind, files: File[]) {
    if (!initial) {
      // Un seul lot par type obligatoire (il remplace le précédent) ; les autres pièces s'additionnent.
      return setPending((list) => (kind === 'autre' ? [...list, { kind, files }] : [...list.filter((item) => item.kind !== kind), { kind, files }]))
    }
    setUploading(true)
    setError(null)
    try {
      const { document, replaced } = await uploadDocument(initial.id, kind, files)
      // Les anciennes versions restent en historique : on les met à jour plutôt que de les retirer.
      for (const old of replaced) onDocumentAdded?.(old)
      onDocumentAdded?.(document)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Dépôt impossible.')
    } finally {
      setUploading(false)
    }
  }

  function removePending(kind: DocumentKind, index?: number) {
    setPending((list) => {
      if (kind !== 'autre') return list.filter((item) => item.kind !== kind)
      let seen = -1
      return list.filter((item) => (item.kind === 'autre' ? ++seen !== index : true))
    })
  }

  async function removeDocument(doc: AgencySaleDocument) {
    if (!window.confirm(`Retirer la pièce « ${doc.filename} » ?`)) return
    try {
      const archived = await deleteDocument(doc.id)
      if (archived) onDocumentAdded?.(archived)
      else onDocumentRemoved?.(doc)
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
      source_ref: draft.source_ref.trim().toUpperCase() || null,
      vehicle: draft.vehicle.trim(),
      plate: draft.plate.trim().toUpperCase() || null,
      first_registration: draft.first_registration || null,
      no_ct: draft.no_ct,
      no_ct_reason: draft.no_ct ? draft.no_ct_reason.trim() || null : null,
      no_warranty: draft.no_warranty,
      road_fees_ttc: amount(draft.road_fees_ttc),
      intermediation_ttc: amount(draft.intermediation_ttc),
      warranty_extension: amount(draft.warranty_extension),
      warranty_cost: amount(draft.warranty_cost),
      cleaning_cost: amount(draft.cleaning_cost),
      cash_sentinel_cost: amount(draft.cash_sentinel_cost),
      comment: draft.comment.trim() || null,
      buyer_last_name: draft.buyer_last_name.trim() || null,
      buyer_first_name: draft.buyer_first_name.trim() || null,
      buyer_street: draft.buyer_street.trim() || null,
      buyer_postal_code: draft.buyer_postal_code.replace(/\s+/g, '') || null,
      buyer_city: draft.buyer_city.trim() || null,
      net_seller_price: draft.net_seller_price.trim() ? amount(draft.net_seller_price) : null,
      vendor_name: draft.vendor_name.trim() || null,
      vendor_street: draft.vendor_street.trim() || null,
      vendor_postal_code: draft.vendor_postal_code.replace(/\s+/g, '') || null,
      vendor_city: draft.vendor_city.trim() || null,
      // Seul un admin peut exempter une vente de son dossier (la base le vérifie aussi).
      ...(showAgency ? { docs_exempt: draft.docs_exempt } : {}),
      split_with: draft.split && draft.split_with && draft.split_with !== draft.seller_id ? draft.split_with : null,
      eplaque: draft.eplaque,
      eplaque_ref: draft.eplaque ? draft.eplaque_ref.trim() || null : null,
      // Date de clôture : celle déjà enregistrée si rien ne change, maintenant si on coche, rien si on décoche.
      eplaque_done_at: draft.eplaque && draft.eplaque_done ? initial?.eplaque_done_at ?? new Date().toISOString() : null,
    }),
    [draft, showAgency, initial],
  )

  // Commission et marge visibles seulement quand toutes les pièces exigées sont au vert
  // (conformes selon l’agent ou contrôlées par un admin). Sept pièces, moins le contrôle technique pour un véhicule de moins de 4 ans, moins le contrat de garantie pour une vente sans garantie.
  const presentKinds = new Set<DocumentKind>([...documents.filter(isCurrent).map((doc) => doc.kind), ...pending.map((item) => item.kind)])
  const required = docsRequired({ sold_at: payload.sold_at || todayIso(), docs_exempt: showAgency ? draft.docs_exempt : (initial?.docs_exempt ?? false) })
  const kinds = requiredKinds(payload)
  const waived = ctWaived(payload)
  const missing = required ? kinds.filter((kind) => !presentKinds.has(kind) && !(kind === 'controle_technique' && waived)) : []
  const green = new Set<DocumentKind>(greenKinds(payload, documents))
  const notGreen = required ? kinds.filter((kind) => !green.has(kind)) : []
  const marginVisible = notGreen.length === 0

  const figures = useMemo(() => computeSale(payload), [payload])
  const pickSeller = sellers.length > 1
  const partners = team.filter((member) => member.active && member.id !== draft.seller_id)

  /** `asDraft` : brouillon, enregistré sans contrôle des champs (le commercial complète plus tard, photos depuis le téléphone). */
  async function submit(event: React.SyntheticEvent, asDraft = false) {
    event.preventDefault()
    if (asDraft) return save(true)
    if (!payload.vehicle) {
      setError('Indiquez la marque et le modèle du véhicule.')
      return
    }
    if (!payload.sold_at) {
      setError('Indiquez la date de la vente.')
      return
    }
    // Vendeur, acheteur et net vendeur obligatoires ; les ventes saisies avant
    // l'ajout de ces champs restent modifiables sans eux.
    const partiesWereKnown = Boolean(initial && (initial.buyer_last_name || initial.buyer_first_name || initial.buyer_street))
    if (!initial || partiesWereKnown) {
      if (!payload.buyer_last_name || !payload.buyer_first_name) {
        setError("Indiquez le nom et le prénom de l'acheteur.")
        return
      }
      if (!payload.buyer_street || !payload.buyer_postal_code || !payload.buyer_city) {
        setError("Indiquez l'adresse de l'acheteur : numéro et rue, code postal, ville.")
        return
      }
      if (!/^[0-9]{5}$/.test(payload.buyer_postal_code)) {
        setError('Le code postal doit comporter 5 chiffres.')
        return
      }
      if (!payload.vendor_name) {
        setError('Indiquez le nom du vendeur (le propriétaire du véhicule).')
        return
      }
      if (!payload.vendor_street || !payload.vendor_postal_code || !payload.vendor_city) {
        setError("Indiquez l'adresse du vendeur : numéro et rue, code postal, ville.")
        return
      }
      if (!/^[0-9]{5}$/.test(payload.vendor_postal_code)) {
        setError('Le code postal du vendeur doit comporter 5 chiffres.')
        return
      }
      if (payload.net_seller_price === null) {
        setError('Indiquez le net vendeur (le prix inscrit sur l’attestation de vente).')
        return
      }
    }
    if (draft.split && !payload.split_with) {
      setError('Choisissez le commercial avec qui la vente est scindée.')
      return
    }
    if (draft.no_ct && !payload.no_ct_reason) {
      setError('Vente sans contrôle technique : indiquez la justification (pourquoi le véhicule est vendu sans CT).')
      return
    }
    if (draft.no_warranty && payload.warranty_extension > 0) {
      setError('Vente sans garantie : une extension de garantie est pourtant saisie. Décochez la case ou videz le montant.')
      return
    }
    return save(false)
  }

  async function save(asDraft: boolean) {
    const body = { ...payload, draft: asDraft, vehicle: payload.vehicle || 'Véhicule à préciser', sold_at: payload.sold_at || todayIso() }
    setSaving(true)
    setError(null)
    try {
      const supabase = createBrowserSupabase()
      const query = initial
        ? supabase.from('agency_sales').update(body).eq('id', initial.id)
        : supabase.from('agency_sales').insert(body)
      // `select` : une écriture refusée par RLS répond « ok » sans ligne.
      const { data, error: dbError } = await query.select('*').single()
      if (dbError) throw dbError
      if (!data) throw new Error('la base n\'a rien enregistré')
      const saved = data as AgencySale
      // Les pièces choisies avant l'enregistrement partent maintenant.
      const failed: string[] = []
      if (pending.length) {
        setUploading(true)
        for (const item of pending) {
          try {
            const { document, replaced } = await uploadDocument(saved.id, item.kind, item.files)
            for (const old of replaced) onDocumentAdded?.(old)
            onDocumentAdded?.(document)
          } catch {
            failed.push(DOCUMENT_KIND_LABEL[item.kind])
          }
        }
        setUploading(false)
        setPending([])
      }
      if (failed.length) window.alert(`${asDraft ? 'Brouillon' : 'Vente'} enregistré${asDraft ? '' : 'e'}, mais ${failed.length} pièce(s) n'ont pas pu être déposées : ${failed.join(', ')}. Rouvrez la vente pour réessayer.`)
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
        <div className="sm:col-span-2 lg:col-span-4">
          <p className={labelCls}>Véhicule du stock</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <select aria-label="Marque" className={fieldCls} value={stockBrand} onChange={(event) => chooseStockBrand(event.target.value)}>
              <option value="">Marque…</option>
              {stockBrands.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <select aria-label="Modèle" className={fieldCls} value={stockModel} onChange={(event) => chooseStockModel(event.target.value)} disabled={!stockBrand}>
              <option value="">Modèle…</option>
              {stockModels.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <select aria-label="Véhicule" className={fieldCls} value={draft.source_ref} onChange={(event) => chooseStockVehicle(event.target.value)} disabled={!stockModel}>
              <option value="">Véhicule…</option>
              {stockVehicles.map((item) => (
                <option key={item.source_ref} value={item.source_ref}>
                  {[item.year, item.mileage != null ? formatKm(item.mileage) : null, item.source_ref, item.status !== 'active' ? 'retiré' : null].filter(Boolean).join(' · ')}
                </option>
              ))}
            </select>
          </div>
          <p className="mt-1 text-xs text-muted">
            {draft.source_ref ? (
              <>
                Rattachée au <span className="font-mono">{draft.source_ref}</span>
                {' · '}
                <button type="button" onClick={() => chooseStockVehicle('')} className="text-accent-ink hover:underline">
                  détacher
                </button>
              </>
            ) : (
              'Choisir le véhicule remplit la désignation et relie la vente à sa fiche (historique, plaquette). Véhicule absent du site : saisir la désignation à la main.'
            )}
          </p>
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
        <div>
          <label className={labelCls} htmlFor="first_registration">
            1<sup>re</sup> mise en circulation
          </label>
          <input id="first_registration" type="date" className={fieldCls} value={draft.first_registration} onChange={set('first_registration')} max={payload.sold_at || undefined} />
          <p className="mt-1 text-xs text-muted">
            {draft.first_registration
              ? ctRequired(payload)
                ? 'Véhicule de 4 ans ou plus : contrôle technique exigé.'
                : 'Moins de 4 ans à la vente : pas de contrôle technique à fournir.'
              : 'Sans date, le contrôle technique est exigé.'}
          </p>
        </div>
      </div>

      <fieldset className="mt-6">
        <legend className="text-sm font-semibold">Vendeur et prix du véhicule</legend>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <label className={labelCls} htmlFor="vendor_name">
              Vendeur <span className="font-normal text-muted">(propriétaire du véhicule)</span>
            </label>
            <input id="vendor_name" autoComplete="off" placeholder="Nom et prénom" className={fieldCls} value={draft.vendor_name} onChange={set('vendor_name')} />
          </div>
          <AmountField id="net_seller_price" label="Net vendeur (prix de l’attestation de vente)" value={draft.net_seller_price} onChange={set('net_seller_price')} />
          <div className="sm:col-span-2">
            <label className={labelCls} htmlFor="vendor_street">
              Numéro et rue
            </label>
            <input id="vendor_street" autoComplete="off" placeholder="8 avenue Marx Dormoy" className={fieldCls} value={draft.vendor_street} onChange={set('vendor_street')} />
          </div>
          <div>
            <label className={labelCls} htmlFor="vendor_postal_code">
              Code postal
            </label>
            <input
              id="vendor_postal_code"
              autoComplete="off"
              inputMode="numeric"
              maxLength={5}
              placeholder="03100"
              className={`${fieldCls} tabular-nums`}
              value={draft.vendor_postal_code}
              onChange={set('vendor_postal_code')}
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="vendor_city">
              Ville
            </label>
            <input id="vendor_city" autoComplete="off" placeholder="Montluçon" className={fieldCls} value={draft.vendor_city} onChange={set('vendor_city')} />
          </div>
        </div>
      </fieldset>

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
            <label className={labelCls} htmlFor="buyer_street">
              Numéro et rue
            </label>
            <input id="buyer_street" autoComplete="off" placeholder="12 rue de la République" className={fieldCls} value={draft.buyer_street} onChange={set('buyer_street')} />
          </div>
          <div>
            <label className={labelCls} htmlFor="buyer_postal_code">
              Code postal
            </label>
            <input
              id="buyer_postal_code"
              autoComplete="off"
              inputMode="numeric"
              maxLength={5}
              placeholder="03100"
              className={`${fieldCls} tabular-nums`}
              value={draft.buyer_postal_code}
              onChange={set('buyer_postal_code')}
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="buyer_city">
              Ville
            </label>
            <input id="buyer_city" autoComplete="off" placeholder="Montluçon" className={fieldCls} value={draft.buyer_city} onChange={set('buyer_city')} />
          </div>
        </div>
      </fieldset>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <fieldset>
          <legend className="text-sm font-semibold">Facturé au client (TTC)</legend>
          <div className="mt-3 grid gap-4 sm:grid-cols-3">
            <AmountField id="road_fees_ttc" label="Mise à la route (acompte) TTC" value={draft.road_fees_ttc} onChange={set('road_fees_ttc')} />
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

      {/* Vente scindée : entrée du mandat par l'un, sortie par l'autre, commission partagée. */}
      <div className="mt-5 rounded-xl border border-line bg-paper/60 px-4 py-3">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={draft.split} onChange={(event) => setDraft((current) => ({ ...current, split: event.target.checked }))} />
          Vente scindée <span className="font-normal text-muted">(commission partagée en deux avec un autre commercial)</span>
        </label>
        {draft.split && (
          <div className="mt-3 sm:max-w-xs">
            <label className={labelCls} htmlFor="split_with">
              Avec
            </label>
            <select id="split_with" className={fieldCls} value={draft.split_with} onChange={set('split_with')}>
              <option value="">Choisir un commercial…</option>
              {partners.map((member) => (
                <option key={member.id} value={member.id}>
                  {agencyUserName(member)}
                </option>
              ))}
            </select>
            {partners.length === 0 && <p className="mt-1 text-xs text-muted">Aucun autre commercial actif dans l&apos;équipe.</p>}
          </div>
        )}
      </div>

      {/* Carte grise via Eplaque : numéro de dossier pour le suivi, clôture quand la carte grise est reçue. */}
      <div className="mt-5 rounded-xl border border-line bg-paper/60 px-4 py-3">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={draft.eplaque} onChange={(event) => setDraft((current) => ({ ...current, eplaque: event.target.checked }))} />
          Carte grise via Eplaque <span className="font-normal text-muted">(le numéro de dossier peut être ajouté plus tard)</span>
        </label>
        {draft.eplaque && (
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelCls} htmlFor="eplaque_ref">
                N° de dossier Eplaque
              </label>
              <input id="eplaque_ref" autoComplete="off" className={`${fieldCls} tabular-nums`} value={draft.eplaque_ref} onChange={set('eplaque_ref')} placeholder="Numéro du dossier" />
            </div>
            <label className="flex items-center gap-2 self-end pb-2.5 text-sm text-graphite">
              <input type="checkbox" checked={draft.eplaque_done} onChange={(event) => setDraft((current) => ({ ...current, eplaque_done: event.target.checked }))} />
              Dossier terminé (carte grise reçue)
            </label>
          </div>
        )}
      </div>

      <div className="mt-5">
        <label className={labelCls} htmlFor="comment">
          Commentaire <span className="font-normal text-muted">(facultatif)</span>
        </label>
        <input id="comment" className={fieldCls} value={draft.comment} onChange={set('comment')} placeholder="Particularité, reprise…" />
      </div>

      <div className="mt-5">
        {showAgency && (
          <label className="mb-2 flex items-center gap-2 text-sm text-graphite">
            <input type="checkbox" checked={draft.docs_exempt} onChange={(event) => setDraft((current) => ({ ...current, docs_exempt: event.target.checked }))} />
            Vente de l&apos;historique : aucun dossier de pièces exigé, commission visible, pas de contrôle
          </label>
        )}
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className={labelCls}>Dossier de vente</p>
          <p className="text-xs text-muted">
            {required
              ? missing.length
                ? `${kinds.length - missing.length}/${kinds.length} pièces · PDF ou photo (plusieurs photos = un PDF), converties en PDF et vérifiées par l'agent`
                : notGreen.length
                  ? `${kinds.length - notGreen.length}/${kinds.length} pièces au vert · l'agent vérifie les autres`
                  : `Dossier validé : ${kinds.length} pièces au vert`
              : 'Pièces facultatives (vente de l\'historique)'}
          </p>
        </div>
        <div className="mt-2">
          {required && kinds.includes('controle_technique') && (
            <div className={`mb-2 rounded-xl border px-3 py-2.5 text-sm ${draft.no_ct ? 'border-emerald-200 bg-emerald-50/40' : 'border-line bg-paper/60'}`}>
              <label className="flex items-center gap-2 text-graphite">
                <input type="checkbox" checked={draft.no_ct} onChange={(event) => setDraft((current) => ({ ...current, no_ct: event.target.checked }))} />
                Vente sans contrôle technique
              </label>
              {draft.no_ct && (
                <div className="mt-2">
                  <label className={labelCls} htmlFor="no_ct_reason">
                    Justification du commercial <span className="font-normal text-muted">(obligatoire)</span>
                  </label>
                  <input
                    id="no_ct_reason"
                    className={fieldCls}
                    value={draft.no_ct_reason}
                    onChange={set('no_ct_reason')}
                    placeholder="Pourquoi le véhicule est vendu sans CT : vente à un professionnel, véhicule de collection…"
                  />
                  <p className="mt-1 text-xs text-muted">
                    {payload.no_ct_reason ? 'La pièce « contrôle technique » passe au vert ; les administrateurs lisent la justification dans les contrôles.' : 'Sans justification, le contrôle technique reste exigé.'}
                  </p>
                </div>
              )}
            </div>
          )}
          {required && (
            <label className={`mb-2 flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm text-graphite ${draft.no_warranty ? 'border-emerald-200 bg-emerald-50/40' : 'border-line bg-paper/60'}`}>
              <input type="checkbox" checked={draft.no_warranty} onChange={(event) => setDraft((current) => ({ ...current, no_warranty: event.target.checked }))} />
              Vente sans garantie
              <span className="font-normal text-muted">{draft.no_warranty ? '· le contrat de garantie n\'est pas demandé' : '· le contrat de garantie ne sera pas demandé'}</span>
            </label>
          )}
          <DossierSlots
            kinds={kinds}
            documents={documents}
            pending={pending}
            waived={waived && payload.no_ct_reason ? { controle_technique: payload.no_ct_reason } : undefined}
            busy={uploading}
            onFiles={(kind, files) => void addFiles(kind, files)}
            onRemove={initial ? (doc) => void removeDocument(doc) : undefined}
            onRemovePending={removePending}
            onPreview={(doc) => onPreview?.(doc)}
          />
        </div>
        {uploading && <p className="mt-1.5 text-xs text-muted">Conversion et envoi en cours…</p>}
      </div>

      {/* Aperçu en direct */}
      <div className="mt-6 grid gap-3 rounded-xl bg-paper px-4 py-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <Preview label="Total TTC" value={figures.totalTtc} />
        <Preview label="CA HT" value={figures.revenueHt} hint="inter. HT + MAR HT + marge garantie" />
        {marginVisible ? (
          <>
            <Preview label="Marge garantie" value={figures.warrantyMargin} hint={figures.tca > 0 ? `TCA ${figures.tca.toFixed(2)} €` : undefined} />
            <Preview label={payload.split_with ? 'Commission agent (½ chacun)' : 'Commission agent'} value={agentShare(payload, figures)} strong hint={payload.split_with ? `${formatEuros(figures.agentCommission)} au total` : undefined} />
          </>
        ) : (
          <div className="sm:col-span-2">
            <p className="text-xs uppercase tracking-wide text-muted">Commission</p>
            <p className="mt-0.5 text-sm text-graphite">
              Visible quand les {kinds.length} pièces sont au vert
              {missing.length > 0 && ` · manquantes : ${missing.map((kind) => DOCUMENT_KIND_LABEL[kind].toLowerCase()).join(', ')}`}
              {notGreen.length > missing.length && ` · en vérification ou à contrôler : ${notGreen.filter((kind) => !missing.includes(kind)).map((kind) => DOCUMENT_KIND_LABEL[kind].toLowerCase()).join(', ')}`}.
            </p>
          </div>
        )}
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
        {(!initial || initial.draft) && (
          <button type="button" onClick={(event) => void submit(event, true)} disabled={saving || uploading} className={ghostBtn} title="Enregistrer sans contrôle des champs ; à compléter et valider plus tard">
            {initial ? 'Enregistrer le brouillon' : 'Enregistrer en brouillon'}
          </button>
        )}
        <button type="submit" disabled={saving || uploading} className={primaryBtn}>
          {saving ? 'Enregistrement…' : initial ? (initial.draft ? 'Valider la vente' : 'Enregistrer') : 'Ajouter la vente'}
        </button>
      </div>
      {(!initial || initial.draft) && (
        <p className="mt-2 text-right text-xs text-muted">
          Un brouillon ne compte dans aucun chiffre. Reprenez-le depuis « Ventes », sur l&apos;ordinateur ou le téléphone, pour ajouter les photos des pièces puis valider.
        </p>
      )}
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
