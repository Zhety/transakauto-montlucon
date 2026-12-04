'use client'

import { useCallback, useMemo, useState } from 'react'
import {
  type AgencySale,
  type AgencySaleDocument,
  type AgencyUser,
  agentShare,
  computeSale,
  currentMonthKey,
  dossierValidated,
  formatEuros,
  monthKey,
  monthLabel,
  monthRange,
  sumSales,
} from '@/lib/agency'
import { createBrowserSupabase } from '@/lib/supabase'
import { DocumentPreview, useLiveDocuments } from './documents'
import { SaleForm } from './sale-form'
import { SalesTable } from './sales-table'
import { ErrorBanner, Kpi, Modal, cardCls, describeError, primaryBtn } from './ui'

/** Mois proposés : du plus ancien avec une vente jusqu'au mois courant. */
export function monthOptions(sales: { sold_at: string }[]): string[] {
  const current = currentMonthKey()
  const earliest = sales.reduce((min, sale) => (monthKey(sale.sold_at) < min ? monthKey(sale.sold_at) : min), current)
  return monthRange(earliest, current)
}

/** Pièces groupées par vente. */
export function groupDocuments(documents: AgencySaleDocument[]): Map<string, AgencySaleDocument[]> {
  const map = new Map<string, AgencySaleDocument[]>()
  for (const doc of documents) {
    const list = map.get(doc.sale_id)
    if (list) list.push(doc)
    else map.set(doc.sale_id, [doc])
  }
  return map
}

/** État partagé des pièces : ajout, retrait, aperçu. */
export function useDocuments(initial: AgencySaleDocument[]) {
  const [documents, setDocuments] = useState(initial)
  const [preview, setPreview] = useState<AgencySaleDocument | null>(null)
  const bySale = useMemo(() => groupDocuments(documents), [documents])
  const add = useCallback((doc: AgencySaleDocument) => setDocuments((list) => [doc, ...list.filter((item) => item.id !== doc.id)]), [])
  const remove = useCallback((doc: AgencySaleDocument) => setDocuments((list) => list.filter((item) => item.id !== doc.id)), [])
  const dropSale = useCallback((saleId: string) => setDocuments((list) => list.filter((item) => item.sale_id !== saleId)), [])
  const replace = useCallback((list: AgencySaleDocument[]) => {
    setDocuments(list)
    setPreview((current) => (current ? list.find((item) => item.id === current.id) ?? current : current))
  }, [])
  useLiveDocuments(documents, replace)
  return { documents, bySale, add, remove, dropSale, preview, setPreview }
}

/** Espace d'un commercial : ses ventes du mois en cours, son chiffre en direct, les pièces à fournir. L'historique est dans « Finances ». */
export function SalesView({ initialSales, initialDocuments, user, users }: { initialSales: AgencySale[]; initialDocuments: AgencySaleDocument[]; user: AgencyUser; users: AgencyUser[] }) {
  const [sales, setSales] = useState(initialSales)
  const [modal, setModal] = useState<'closed' | 'new' | AgencySale>('closed')
  const [error, setError] = useState<string | null>(null)
  const docs = useDocuments(initialDocuments)
  const month = currentMonthKey()

  const byId = useMemo(() => new Map(users.map((item) => [item.id, item])), [users])
  const monthSales = useMemo(() => sales.filter((sale) => monthKey(sale.sold_at) === month).sort((a, b) => b.sold_at.localeCompare(a.sold_at)), [sales, month])
  const totals = useMemo(() => sumSales(monthSales), [monthSales])
  // La commission n'est affichée que sur les dossiers validés (six pièces au vert), moitié si la vente est scindée.
  const complete = useCallback((sale: AgencySale) => dossierValidated(sale, docs.bySale.get(sale.id)), [docs.bySale])
  const incomplete = monthSales.filter((sale) => !complete(sale)).length
  const commission = useMemo(() => monthSales.filter(complete).reduce((sum, sale) => sum + agentShare(sale, computeSale(sale)), 0), [monthSales, complete])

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
      setError(describeError(dbError ?? 'la base n\'a rien supprimé'))
    } else docs.dropSale(sale.id)
  }

  const closeModal = useCallback(() => setModal('closed'), [])
  const closePreview = useCallback(() => docs.setPreview(null), [docs])
  const editing = modal !== 'closed' && modal !== 'new' ? modal : null
  const outside = editing && monthKey(editing.sold_at) !== month

  return (
    <div className="space-y-5">
      <ErrorBanner message={error} onClose={() => setError(null)} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Mes ventes · {monthLabel(month)}</h1>
          <p className="text-sm text-muted">Bonjour {user.first_name}. Ajoutez vos ventes et leurs pièces au fil du mois ; les mois passés sont dans « Finances ».</p>
        </div>
        <button type="button" onClick={() => setModal('new')} className={primaryBtn}>
          + Vente
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Ventes" value={String(totals.count)} hint={monthLabel(month)} />
        <Kpi label="Total TTC" value={formatEuros(totals.totalTtc)} hint="MAR + intermédiation + garantie vendue" />
        <Kpi label="CA HT" value={formatEuros(totals.revenueHt)} hint="inter. HT + MAR HT + marge garantie" />
        <Kpi
          label="Ma commission"
          value={formatEuros(commission)}
          tone="accent"
          hint={incomplete > 0 ? `${incomplete} vente${incomplete > 1 ? 's' : ''} en attente de validation des pièces` : 'dossiers validés'}
        />
      </div>

      <section className={cardCls}>
        <h2 className="text-lg font-semibold tracking-tight">Ventes du mois et pièces à fournir</h2>
        <SalesTable
          sales={monthSales}
          mode="commercial"
          users={byId}
          userId={user.id}
          documents={docs.bySale}
          onEdit={(sale) => setModal(sale)}
          onRemove={(sale) => void remove(sale)}
          onPreview={docs.setPreview}
          emptyText="Aucune vente ce mois-ci pour l'instant."
        />
      </section>

      {modal !== 'closed' && (
        <Modal title={editing ? 'Modifier la vente' : 'Ajouter une vente'} subtitle={editing ? editing.vehicle : 'Votre commission se calcule au fil de la saisie.'} onClose={closeModal}>
          {outside && <p className="mb-3 text-xs text-muted">Cette vente est datée d'un autre mois : elle apparaît dans « Finances ».</p>}
          <SaleForm
            key={editing?.id ?? 'new'}
            sellers={[user]}
            team={users}
            sellerId={user.id}
            showAgency={false}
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

      {docs.preview && <DocumentPreview doc={docs.preview} onClose={closePreview} />}
    </div>
  )
}
