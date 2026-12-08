'use client'

import { useCallback, useMemo, useState } from 'react'
import { type AgencySale, type AgencySaleDocument, type AgencyUser, buyerName, dossierComplete, formatEuros, monthKey, monthLabel, sumSales } from '@/lib/agency'
import { createBrowserSupabase } from '@/lib/supabase'
import { DocumentPreview } from './documents'
import { SaleForm } from './sale-form'
import { SalesTable } from './sales-table'
import { ErrorBanner, Modal, cardCls, describeError, primaryBtn } from './ui'
import { useDocuments } from './use-documents'

const select = 'rounded-full border border-line bg-white px-3.5 py-1.5 text-sm font-medium text-ink shadow-sm focus:border-ink focus:outline-none'

/** Minuscules sans accents, pour la recherche. */
const fold = (value: string | null | undefined) => (value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/**
 * Onglet « Ventes » : tout l'historique, avec recherche, filtre par mois (et
 * par commercial pour l'admin), les pièces de chaque dossier accessibles d'un
 * clic, l'ajout et la modification des ventes.
 */
export function SalesHistory({ initialSales, initialDocuments, user, users }: { initialSales: AgencySale[]; initialDocuments: AgencySaleDocument[]; user: AgencyUser; users: AgencyUser[] }) {
  const admin = user.role === 'admin'
  const [sales, setSales] = useState(initialSales)
  const [modal, setModal] = useState<'closed' | 'new' | AgencySale>('closed')
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [month, setMonth] = useState('')
  const [sellerId, setSellerId] = useState('')
  const [incompleteOnly, setIncompleteOnly] = useState(false)
  const docs = useDocuments(initialDocuments)

  const byId = useMemo(() => new Map(users.map((item) => [item.id, item])), [users])
  const sellers = useMemo(() => users.filter((item) => item.active), [users])
  const months = useMemo(() => [...new Set(sales.map((sale) => monthKey(sale.sold_at)))].sort().reverse(), [sales])

  const filtered = useMemo(() => {
    const needle = fold(query.trim())
    return sales
      .filter((sale) => !month || monthKey(sale.sold_at) === month)
      .filter((sale) => !sellerId || sale.seller_id === sellerId || sale.split_with === sellerId)
      .filter((sale) => !incompleteOnly || !dossierComplete(sale, docs.bySale.get(sale.id)))
      .filter((sale) => !needle || fold(`${sale.vehicle} ${sale.plate ?? ''} ${buyerName(sale) ?? ''} ${sale.vendor_name ?? ''}`).includes(needle))
      .sort((a, b) => b.sold_at.localeCompare(a.sold_at) || b.created_at.localeCompare(a.created_at))
  }, [sales, month, sellerId, incompleteOnly, query, docs.bySale])
  const totals = useMemo(() => sumSales(filtered), [filtered])
  const incomplete = useMemo(() => sales.filter((sale) => !dossierComplete(sale, docs.bySale.get(sale.id))).length, [sales, docs.bySale])

  function upsert(sale: AgencySale) {
    setSales((list) => (list.some((item) => item.id === sale.id) ? list.map((item) => (item.id === sale.id ? sale : item)) : [sale, ...list]))
    setModal('closed')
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
  const previewSubtitle = previewSale ? `${admin ? `${byId.get(previewSale.seller_id)?.first_name ?? ''} · ` : ''}${previewSale.vehicle}` : undefined

  return (
    <div className="space-y-5">
      <ErrorBanner message={error} onClose={() => setError(null)} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{admin ? 'Ventes' : 'Mes ventes'}</h1>
          <p className="text-sm text-muted">
            Agence de Montluçon · {sales.length} vente{sales.length > 1 ? 's' : ''} depuis le début
            {incomplete > 0 && ` · ${incomplete} dossier${incomplete > 1 ? 's' : ''} incomplet${incomplete > 1 ? 's' : ''}`}. Cliquez sur un feu pour ouvrir la pièce.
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
        <select aria-label="Mois" value={month} onChange={(event) => setMonth(event.target.value)} className={select}>
          <option value="">Tous les mois</option>
          {months.map((key) => (
            <option key={key} value={key}>
              {monthLabel(key)}
            </option>
          ))}
        </select>
        {admin && (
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
        <span className="text-sm text-muted">
          {filtered.length} vente{filtered.length > 1 ? 's' : ''} · {formatEuros(totals.totalTtc)} TTC
        </span>
      </div>

      <section className={cardCls}>
        <SalesTable
          sales={filtered}
          mode={admin ? 'admin' : 'commercial'}
          users={byId}
          userId={user.id}
          documents={docs.bySale}
          onEdit={(sale) => setModal(sale)}
          onRemove={(sale) => void remove(sale)}
          onPreview={docs.setPreview}
          emptyText={sales.length === 0 ? 'Aucune vente pour l’instant. Ajoutez la première avec « + Vente ».' : 'Aucune vente ne correspond à ces filtres.'}
        />
      </section>

      {modal !== 'closed' && (
        <Modal
          title={editing ? 'Modifier la vente' : 'Ajouter une vente'}
          subtitle={editing ? `${admin ? `${byId.get(editing.seller_id)?.first_name ?? ''} · ` : ''}${editing.vehicle}` : admin ? 'Part agence et commission calculées au fil de la saisie.' : 'Votre commission se calcule au fil de la saisie.'}
          onClose={closeModal}
        >
          <SaleForm
            key={editing?.id ?? 'new'}
            sellers={admin ? sellers : [user]}
            team={users}
            sellerId={admin ? (sellers.some((item) => item.id === user.id) ? user.id : (sellers[0]?.id ?? user.id)) : user.id}
            showAgency={admin}
            initial={editing}
            documents={editing ? docs.bySale.get(editing.id) ?? [] : []}
            onSaved={upsert}
            onDocumentAdded={docs.add}
            onDocumentRemoved={docs.remove}
            onPreview={docs.setPreview}
            onCancel={closeModal}
          />
        </Modal>
      )}

      {docs.preview && <DocumentPreview doc={docs.preview} subtitle={previewSubtitle} onClose={closePreview} />}
    </div>
  )
}
