'use client'

import Link from 'next/link'
import { useCallback, useMemo, useState } from 'react'
import {
  type AgencyCost,
  type AgencySale,
  type AgencySaleDocument,
  type AgencyUser,
  agencyUserName,
  agentShare,
  computeSale,
  currentMonthKey,
  dossierValidated,
  formatEuros,
  monthCosts,
  monthKey,
  monthLabel,
  royaltyHt,
  sumSales,
} from '@/lib/agency'
import { agencyHref } from '@/lib/agency-path'
import { createBrowserSupabase } from '@/lib/supabase'
import { DocumentPreview } from './documents'
import { MonthHistory } from './month-history'
import { SaleForm } from './sale-form'
import { SalesTable } from './sales-table'
import { monthOptions, useDocuments } from './sales-view'
import { ErrorBanner, Kpi, Modal, Money, MonthPicker, cardCls, describeError, primaryBtn, tdCls, tdRight, thCls, thRight } from './ui'

/**
 * Tableau de bord des administrateurs : toutes les ventes du mois, par
 * commercial, les charges et le point de rentabilité, l'historique.
 */
export function AdminDashboard({
  initialSales,
  initialDocuments,
  users,
  costs,
  user,
  base,
}: {
  initialSales: AgencySale[]
  initialDocuments: AgencySaleDocument[]
  users: AgencyUser[]
  costs: AgencyCost[]
  user: AgencyUser
  base: string
}) {
  const [sales, setSales] = useState(initialSales)
  const [month, setMonth] = useState(currentMonthKey)
  const [modal, setModal] = useState<'closed' | 'new' | AgencySale>('closed')
  const [error, setError] = useState<string | null>(null)
  const docs = useDocuments(initialDocuments)

  const options = useMemo(() => monthOptions(sales), [sales])
  const marked = useMemo(() => new Set(sales.map((sale) => monthKey(sale.sold_at))), [sales])
  const byId = useMemo(() => new Map(users.map((item) => [item.id, item])), [users])
  const sellers = useMemo(() => users.filter((item) => item.active), [users])

  const byMonth = useCallback((key: string) => sales.filter((sale) => monthKey(sale.sold_at) === key).sort((a, b) => b.sold_at.localeCompare(a.sold_at)), [sales])
  const monthSales = useMemo(() => byMonth(month), [byMonth, month])
  const totals = useMemo(() => sumSales(monthSales), [monthSales])
  // Commissions des agents : seulement les dossiers validés (six pièces au vert).
  const validated = useCallback((sale: AgencySale) => dossierValidated(sale, docs.bySale.get(sale.id)), [docs.bySale])
  const validatedCommission = useMemo(() => sumSales(monthSales.filter(validated)).agentCommission, [monthSales, validated])
  const notValidated = monthSales.filter((sale) => !validated(sale)).length
  const charges = useMemo(() => monthCosts(costs, month), [costs, month])
  const chargesTotal = charges.reduce((sum, cost) => sum + Number(cost.amount_ht), 0)
  const royalty = royaltyHt(totals.totalTtc)
  // Seuil du mois : charges fixes et ponctuelles + redevance (7 % du CA TTC, en HT).
  const threshold = chargesTotal + royalty
  const result = totals.agencyNet - threshold
  const coverage = threshold > 0 ? Math.min(100, Math.max(0, (totals.agencyNet / threshold) * 100)) : 100
  const profitable = result >= 0

  const perSeller = useMemo(() => {
    const groups = new Map<string, AgencySale[]>()
    const shares = new Map<string, number>()
    for (const sale of monthSales) {
      const list = groups.get(sale.seller_id)
      if (list) list.push(sale)
      else groups.set(sale.seller_id, [sale])
      // Vente scindée : chaque commercial touche la moitié de la commission.
      const part = agentShare(sale, computeSale(sale))
      shares.set(sale.seller_id, (shares.get(sale.seller_id) ?? 0) + part)
      if (sale.split_with) {
        shares.set(sale.split_with, (shares.get(sale.split_with) ?? 0) + part)
        if (!groups.has(sale.split_with)) groups.set(sale.split_with, [])
      }
    }
    return [...groups.entries()]
      .map(([sellerId, list]) => ({ sellerId, name: byId.get(sellerId) ? agencyUserName(byId.get(sellerId)!) : 'Compte retiré', ...sumSales(list), agentCommission: shares.get(sellerId) ?? 0 }))
      .sort((a, b) => b.revenueHt - a.revenueHt)
  }, [monthSales, byId])

  const history = useMemo(
    () =>
      options
        .map((key) => {
          const sums = sumSales(byMonth(key))
          const chargesHt = monthCosts(costs, key).reduce((sum, cost) => sum + Number(cost.amount_ht), 0)
          const royaltyMonth = royaltyHt(sums.totalTtc)
          const monthResult = sums.agencyNet - chargesHt - royaltyMonth
          return { key, count: sums.count, chargesHt, sums, royaltyMonth, monthResult }
        })
        .filter((row) => row.count > 0 || row.chargesHt > 0)
        .map((row) => ({
          key: row.key,
          tone: (row.monthResult >= 0 ? 'good' : 'bad') as 'good' | 'bad',
          cells: [
            row.count,
            <Money key="ttc" value={row.sums.totalTtc} />,
            <Money key="ht" value={row.sums.revenueHt} />,
            <Money key="agents" value={row.sums.agentCommission} />,
            <Money key="net" value={row.sums.agencyNet} />,
            <Money key="charges" value={row.chargesHt} />,
            <Money key="redevance" value={row.royaltyMonth} />,
            <Money key="result" value={row.monthResult} strong />,
          ],
        })),
    [options, byMonth, costs],
  )

  function upsert(sale: AgencySale) {
    setSales((list) => (list.some((item) => item.id === sale.id) ? list.map((item) => (item.id === sale.id ? sale : item)) : [sale, ...list]))
    setModal('closed')
    setMonth(monthKey(sale.sold_at))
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
  const previewSubtitle = docs.preview ? `${byId.get(sales.find((sale) => sale.id === docs.preview?.sale_id)?.seller_id ?? '')?.first_name ?? ''} · ${sales.find((sale) => sale.id === docs.preview?.sale_id)?.vehicle ?? ''}` : undefined

  return (
    <div className="space-y-6">
      <ErrorBanner message={error} onClose={() => setError(null)} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Tableau de bord</h1>
          <p className="text-sm text-muted">Ventes de l&apos;équipe, charges et rentabilité de l&apos;agence.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <MonthPicker value={month} options={options} marked={marked} onChange={setMonth} />
          <button type="button" onClick={() => setModal('new')} className={primaryBtn}>
            + Vente
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        <Kpi label="Ventes" value={String(totals.count)} hint={monthLabel(month)} />
        <Kpi label="Total TTC" value={formatEuros(totals.totalTtc)} hint="mise à la route + intermédiation" />
        <Kpi label="CA HT" value={formatEuros(totals.revenueHt)} hint="inter. HT + MAR HT + marge garantie" />
        <Kpi label="Commissions agents" value={formatEuros(validatedCommission)} hint={notValidated > 0 ? `${notValidated} dossier${notValidated > 1 ? 's' : ''} à valider` : 'dossiers validés'} />
        <Kpi label="Net agence" value={formatEuros(totals.agencyNet)} hint="commission agence − nettoyage" tone="accent" />
        <Kpi label="Charges + redevance" value={formatEuros(threshold)} hint={`${formatEuros(chargesTotal)} de charges + ${formatEuros(royalty)} de redevance`} />
        <Kpi label="Résultat HT" value={formatEuros(result)} tone={profitable ? 'good' : 'bad'} hint={profitable ? 'Rentable' : 'Sous le seuil'} />
      </div>

      {/* Rentabilité */}
      <section className={cardCls}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold tracking-tight">Seuil de rentabilité HT</h2>
          <p className="text-sm text-muted">
            Seuil : <strong className="text-ink">{formatEuros(threshold)}</strong> de net agence à dégager ce mois ({formatEuros(chargesTotal)} de
            charges + {formatEuros(royalty)} de redevance, 7 % du CA TTC en HT).
          </p>
        </div>
        <div className="mt-4 h-3 overflow-hidden rounded-full bg-paper">
          <div className={`h-full rounded-full transition-all ${profitable ? 'bg-emerald-500' : 'bg-accent'}`} style={{ width: `${coverage}%` }} />
        </div>
        <div className="mt-2 flex flex-wrap justify-between gap-2 text-sm">
          <span>
            Net agence : <Money value={totals.agencyNet} strong />
          </span>
          <span className={profitable ? 'text-emerald-700' : 'text-red-700'}>
            {profitable ? `Rentable, +${formatEuros(result)}` : `Il manque ${formatEuros(-result)}`}
          </span>
        </div>
        {chargesTotal === 0 && (
          <p className="mt-3 text-sm text-muted">
            Aucune charge saisie pour ce mois.{' '}
            <Link href={agencyHref(base, 'charges')} className="font-medium text-ink underline-offset-2 hover:underline">
              Ajouter les charges fixes
            </Link>
            .
          </p>
        )}
      </section>

      {/* Par commercial */}
      <section className={cardCls}>
        <h2 className="text-lg font-semibold tracking-tight">Par commercial</h2>
        {perSeller.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Aucune vente ce mois-ci.</p>
        ) : (
          <div className="-mx-5 mt-3 overflow-x-auto px-5">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-line">
                  <th className={thCls}>Commercial</th>
                  <th className={thRight}>Ventes</th>
                  <th className={thRight}>Total TTC</th>
                  <th className={thRight}>CA HT</th>
                  <th className={thRight}>Commission agent</th>
                  <th className={thRight}>Net agence</th>
                </tr>
              </thead>
              <tbody>
                {perSeller.map((row) => (
                  <tr key={row.sellerId} className="border-b border-line/70 last:border-0">
                    <td className={`${tdCls} font-medium`}>{row.name}</td>
                    <td className={tdRight}>{row.count}</td>
                    <td className={tdRight}>
                      <Money value={row.totalTtc} />
                    </td>
                    <td className={tdRight}>
                      <Money value={row.revenueHt} />
                    </td>
                    <td className={tdRight}>
                      <Money value={row.agentCommission} />
                    </td>
                    <td className={`${tdRight} text-accent-ink`}>
                      <Money value={row.agencyNet} strong />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line font-semibold">
                  <td className={tdCls}>Total</td>
                  <td className={tdRight}>{totals.count}</td>
                  <td className={tdRight}>
                    <Money value={totals.totalTtc} />
                  </td>
                  <td className={tdRight}>
                    <Money value={totals.revenueHt} />
                  </td>
                  <td className={tdRight}>
                    <Money value={totals.agentCommission} />
                  </td>
                  <td className={`${tdRight} text-accent-ink`}>
                    <Money value={totals.agencyNet} />
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {/* Détail des ventes */}
      <section className={cardCls}>
        <h2 className="text-lg font-semibold tracking-tight">Ventes de {monthLabel(month).toLowerCase()}</h2>
        <SalesTable sales={monthSales} mode="admin" users={byId} documents={docs.bySale} onEdit={(sale) => setModal(sale)} onRemove={(sale) => void remove(sale)} onPreview={docs.setPreview} />
      </section>

      <MonthHistory
        title="Mois par mois"
        columns={['Ventes', 'Total TTC', 'CA HT', 'Commissions agents', 'Net agence', 'Charges HT', 'Redevance HT', 'Résultat HT']}
        rows={history}
        renderDetails={(key) => <SalesTable sales={byMonth(key)} mode="admin" users={byId} documents={docs.bySale} onEdit={(sale) => setModal(sale)} onPreview={docs.setPreview} />}
        onSelectMonth={(key) => {
          setMonth(key)
          window.scrollTo({ top: 0, behavior: 'smooth' })
        }}
      />

      {modal !== 'closed' && (
        <Modal title={editing ? 'Modifier la vente' : 'Ajouter une vente'} subtitle={editing ? `${byId.get(editing.seller_id)?.first_name ?? ''} · ${editing.vehicle}` : 'Part agence et commission calculées au fil de la saisie.'} onClose={closeModal}>
          <SaleForm
            key={editing?.id ?? 'new'}
            sellers={sellers}
            team={users}
            sellerId={sellers.some((item) => item.id === user.id) ? user.id : (sellers[0]?.id ?? user.id)}
            showAgency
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
