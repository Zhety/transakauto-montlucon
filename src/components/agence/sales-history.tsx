'use client'

import { useSearchParams } from 'next/navigation'
import { useCallback, useMemo, useState } from 'react'
import { type AgencySale, type AgencySaleDocument, type AgencyUser, addMonths, buyerName, currentMonthKey, dossierComplete, formatEuros, monthKey, monthLabel, sumSales, seesTeam } from '@/lib/agency'
import { createBrowserSupabase } from '@/lib/supabase'
import { DocumentPreview } from './documents'
import { ReviewModal } from './review-modal'
import { SaleModal } from './sale-modal'
import { SalesTable } from './sales-table'
import { ErrorBanner, MonthPicker, cardCls, describeError, ghostBtn, primaryBtn } from './ui'
import { monthOptions, useDocuments } from './use-documents'

const select = 'rounded-full border border-line bg-white px-3.5 py-1.5 text-sm font-medium text-ink shadow-sm focus:border-ink focus:outline-none'

/** Minuscules sans accents, pour la recherche. */
const fold = (value: string | null | undefined) => (value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/**
 * Onglet « Ventes » : les ventes d'un mois (le mois en cours par défaut, on
 * navigue de mois en mois), la recherche sur tout l'historique, le filtre par
 * commercial pour l'admin, les pièces de chaque dossier accessibles d'un clic,
 * l'ajout et la modification des ventes. Un mois à la fois : la page reste
 * légère même avec des centaines de ventes.
 */
export function SalesHistory({ initialSales, initialDocuments, user, users }: { initialSales: AgencySale[]; initialDocuments: AgencySaleDocument[]; user: AgencyUser; users: AgencyUser[] }) {
  const admin = user.role === 'admin'
  // Référent : toutes les ventes et le filtre par commercial, sans les coûts ni le net agence ; il ne modifie que les siennes.
  const team = seesTeam(user)
  const params = useSearchParams()
  // Depuis une fiche véhicule : le formulaire s'ouvre avec le numéro VO et la désignation.
  const prefillRef = params.get('vo')?.toUpperCase() ?? ''
  const prefill = /^VO\d{4,12}$/.test(prefillRef) ? { source_ref: prefillRef, vehicle: params.get('vehicule') ?? '' } : undefined
  const [sales, setSales] = useState(initialSales)
  const [modal, setModal] = useState<'closed' | 'new' | AgencySale>(prefill ? 'new' : 'closed')
  const [reviewing, setReviewing] = useState<AgencySale | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState(params.get('q') ?? '')
  const [month, setMonth] = useState(currentMonthKey)
  const [sellerId, setSellerId] = useState('')
  const [incompleteOnly, setIncompleteOnly] = useState(false)
  const [draftsOnly, setDraftsOnly] = useState(false)
  const docs = useDocuments(initialDocuments)

  const byId = useMemo(() => new Map(users.map((item) => [item.id, item])), [users])
  const sellers = useMemo(() => users.filter((item) => item.active), [users])
  const months = useMemo(() => monthOptions(sales), [sales])
  const marked = useMemo(() => new Set(sales.map((sale) => monthKey(sale.sold_at))), [sales])

  const filtered = useMemo(() => {
    const needle = fold(query.trim())
    // Une recherche ou le filtre « Brouillons » portent sur tout l'historique ; sinon, le mois choisi.
    const allMonths = Boolean(needle) || draftsOnly
    return sales
      .filter((sale) => allMonths || monthKey(sale.sold_at) === month)
      .filter((sale) => !sellerId || sale.seller_id === sellerId || sale.split_with === sellerId)
      .filter((sale) => !incompleteOnly || !dossierComplete(sale, docs.bySale.get(sale.id)))
      .filter((sale) => !draftsOnly || sale.draft)
      .filter((sale) => !needle || fold(`${sale.vehicle} ${sale.plate ?? ''} ${sale.source_ref ?? ''} ${buyerName(sale) ?? ''} ${sale.vendor_name ?? ''}`).includes(needle))
      .sort((a, b) => b.sold_at.localeCompare(a.sold_at) || b.created_at.localeCompare(a.created_at))
  }, [sales, month, sellerId, incompleteOnly, draftsOnly, query, docs.bySale])
  const totals = useMemo(() => sumSales(filtered.filter((sale) => !sale.draft)), [filtered])
  const drafts = sales.filter((sale) => sale.draft).length
  const incomplete = useMemo(() => sales.filter((sale) => !sale.draft && !dossierComplete(sale, docs.bySale.get(sale.id))).length, [sales, docs.bySale])

  function upsert(sale: AgencySale) {
    setSales((list) => (list.some((item) => item.id === sale.id) ? list.map((item) => (item.id === sale.id ? sale : item)) : [sale, ...list]))
    setModal('closed')
    if (!query.trim() && !draftsOnly) setMonth(monthKey(sale.sold_at))
  }

  async function remove(sale: AgencySale) {
    if (!window.confirm(`Supprimer la vente « ${sale.vehicle} » ? Cette action est définitive.`)) return
    setError(null)
    const previous = sales
    setSales((list) => list.filter((item) => item.id !== sale.id))
    const { data, error: dbError } = await createBrowserSupabase().from('agency_sales').delete().eq('id', sale.id).select('id')
    if (dbError || !data?.length) {
      setSales(previous)
      setError(describeError(dbError ?? "la base n'a rien supprimé"))
    } else docs.dropSale(sale.id)
  }

  const closeModal = useCallback(() => setModal('closed'), [])
  const closePreview = useCallback(() => docs.setPreview(null), [docs])
  const editing = modal !== 'closed' && modal !== 'new' ? modal : null
  const previewSale = docs.preview ? sales.find((sale) => sale.id === docs.preview?.sale_id) : undefined
  const previewSubtitle = previewSale ? `${team ? `${byId.get(previewSale.seller_id)?.first_name ?? ''} · ` : ''}${previewSale.vehicle}` : undefined
  const plural = (count: number, word: string, suffix = 's') => `${count} ${word}${count > 1 ? suffix : ''}`

  return (
    <div className="space-y-5">
      <ErrorBanner message={error} onClose={() => setError(null)} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{team ? 'Ventes' : 'Mes ventes'} · {monthLabel(month)}</h1>
          <p className="text-sm text-muted">
            Agence de Montluçon · {plural(sales.length - drafts, 'vente')} depuis le début
            {drafts > 0 && ` · ${plural(drafts, 'brouillon')} à valider`}
            {incomplete > 0 && ` · ${plural(incomplete, 'dossier')} incomplet${incomplete > 1 ? 's' : ''}`}. Cliquez sur un feu pour ouvrir la pièce.
          </p>
        </div>
        <button type="button" onClick={() => setModal('new')} className={primaryBtn}>
          + Vente
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Véhicule, immatriculation, acheteur, vendeur…"
          aria-label="Rechercher"
          className="w-full min-w-0 rounded-full border border-line bg-white px-4 py-1.5 text-sm text-ink placeholder:text-muted/70 focus:border-ink focus:outline-none sm:w-80"
        />
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => setMonth((key) => addMonths(key, -1))} className={`${ghostBtn} px-3`} aria-label="Mois précédent">
            ‹
          </button>
          <MonthPicker value={month} options={months} marked={marked} onChange={setMonth} />
          <button type="button" onClick={() => setMonth((key) => addMonths(key, 1))} disabled={month >= currentMonthKey()} className={`${ghostBtn} px-3`} aria-label="Mois suivant">
            ›
          </button>
        </div>
        {team && (
          <select aria-label="Commercial" value={sellerId} onChange={(event) => setSellerId(event.target.value)} className={select}>
            <option value="">Tous les commerciaux</option>
            {users.map((member) => (
              <option key={member.id} value={member.id}>
                {member.first_name} {member.last_name ?? ''}
              </option>
            ))}
          </select>
        )}
        <label className="flex items-center gap-2 rounded-full border border-line bg-white px-3.5 py-1.5 text-sm text-graphite">
          <input type="checkbox" checked={incompleteOnly} onChange={(event) => setIncompleteOnly(event.target.checked)} />
          Dossiers incomplets
        </label>
        <label className="flex items-center gap-2 rounded-full border border-line bg-white px-3.5 py-1.5 text-sm text-graphite">
          <input type="checkbox" checked={draftsOnly} onChange={(event) => setDraftsOnly(event.target.checked)} />
          Brouillons
        </label>
        <span className="text-sm text-muted">
          {plural(filtered.length, 'ligne')} · {formatEuros(totals.totalTtc)} TTC hors brouillons{query.trim() || draftsOnly ? ' · tout l’historique' : ''}
        </span>
      </div>

      <section className={cardCls}>
        <SalesTable
          sales={filtered}
          mode={admin ? 'admin' : team ? 'referent' : 'commercial'}
          users={byId}
          userId={user.id}
          documents={docs.bySale}
          onEdit={(sale) => setModal(sale)}
          onRemove={(sale) => void remove(sale)}
          onReview={setReviewing}
          onInvoiced={admin ? (sale) => setSales((list) => list.map((item) => (item.id === sale.id ? sale : item))) : undefined}
          onPreview={docs.setPreview}
          emptyText={sales.length === 0 ? 'Aucune vente pour l’instant. Ajoutez la première avec « + Vente ».' : query.trim() || draftsOnly ? 'Aucune vente ne correspond à ces filtres.' : `Aucune vente en ${monthLabel(month).toLowerCase()}.`}
        />
      </section>

      {reviewing && (
        <ReviewModal
          sale={reviewing}
          onSaved={(sale) => {
            setSales((list) => list.map((item) => (item.id === sale.id ? sale : item)))
            setReviewing(null)
          }}
          onUpdated={(sale) => {
            setSales((list) => list.map((item) => (item.id === sale.id ? sale : item)))
            setReviewing(sale)
          }}
          onClose={() => setReviewing(null)}
        />
      )}
      {modal !== 'closed' && <SaleModal editing={editing} user={user} users={users} docs={docs} prefill={prefill} onSaved={upsert} onClose={closeModal} />}

      {docs.preview && (
        <DocumentPreview
          doc={docs.preview}
          subtitle={previewSubtitle}
          history={docs.previewHistory}
          current={docs.previewCurrent}
          uploaderName={(doc) => (doc.uploaded_by ? byId.get(doc.uploaded_by)?.first_name ?? '' : '')}
          onOpen={docs.setPreview}
          onClose={closePreview}
        />
      )}
    </div>
  )
}
