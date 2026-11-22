'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import {
  type AgencyCost,
  type AgencySale,
  type AgencyUser,
  agencyUserName,
  computeSale,
  currentMonthKey,
  formatDay,
  formatEuros,
  monthCosts,
  monthKey,
  monthLabel,
  royaltyHt,
  sumSales,
} from '@/lib/agency'
import { agencyHref } from '@/lib/agency-path'
import { createBrowserSupabase } from '@/lib/supabase'
import { SaleForm } from './sale-form'
import { monthOptions } from './sales-view'
import { ErrorBanner, Kpi, Money, MonthPicker, cardCls, describeError, tdCls, tdRight, thCls, thRight } from './ui'

/**
 * Tableau de bord des administrateurs : toutes les ventes du mois, par
 * commercial, les charges et le point de rentabilité.
 */
export function AdminDashboard({
  initialSales,
  users,
  costs,
  user,
  base,
}: {
  initialSales: AgencySale[]
  users: AgencyUser[]
  costs: AgencyCost[]
  user: AgencyUser
  base: string
}) {
  const [sales, setSales] = useState(initialSales)
  const [month, setMonth] = useState(currentMonthKey)
  const [editing, setEditing] = useState<AgencySale | null>(null)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const options = useMemo(() => monthOptions(sales), [sales])
  const byId = useMemo(() => new Map(users.map((item) => [item.id, item])), [users])
  const sellers = useMemo(() => users.filter((item) => item.active), [users])

  const monthSales = useMemo(
    () => sales.filter((sale) => monthKey(sale.sold_at) === month).sort((a, b) => b.sold_at.localeCompare(a.sold_at)),
    [sales, month],
  )
  const totals = useMemo(() => sumSales(monthSales), [monthSales])
  const charges = useMemo(() => monthCosts(costs, month), [costs, month])
  const chargesTotal = charges.reduce((sum, cost) => sum + Number(cost.amount_ht), 0)
  const royalty = royaltyHt(totals.totalTtc)
  // Seuil du mois : charges fixes et ponctuelles + redevance (7 % du CA TTC, en HT).
  const threshold = chargesTotal + royalty
  const result = totals.agencyNet - threshold
  const coverage = threshold > 0 ? Math.min(100, Math.max(0, (totals.agencyNet / threshold) * 100)) : 100

  const perSeller = useMemo(() => {
    const groups = new Map<string, AgencySale[]>()
    for (const sale of monthSales) {
      const list = groups.get(sale.seller_id)
      if (list) list.push(sale)
      else groups.set(sale.seller_id, [sale])
    }
    return [...groups.entries()]
      .map(([sellerId, list]) => ({ sellerId, name: byId.get(sellerId) ? agencyUserName(byId.get(sellerId)!) : 'Compte retiré', ...sumSales(list) }))
      .sort((a, b) => b.revenueHt - a.revenueHt)
  }, [monthSales, byId])

  const history = useMemo(
    () =>
      options
        .map((key) => {
          const list = sales.filter((sale) => monthKey(sale.sold_at) === key)
          const sums = sumSales(list)
          const chargesHt = monthCosts(costs, key).reduce((sum, cost) => sum + Number(cost.amount_ht), 0)
          const royaltyMonth = royaltyHt(sums.totalTtc)
          return { key, ...sums, chargesHt, royaltyHt: royaltyMonth, result: sums.agencyNet - chargesHt - royaltyMonth }
        })
        .filter((row) => row.count > 0 || row.chargesHt > 0),
    [sales, costs, options],
  )

  function upsert(sale: AgencySale) {
    setSales((list) => (list.some((item) => item.id === sale.id) ? list.map((item) => (item.id === sale.id ? sale : item)) : [sale, ...list]))
    setEditing(null)
    setAdding(false)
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
    }
  }

  const profitable = result >= 0

  return (
    <div className="space-y-6">
      <ErrorBanner message={error} onClose={() => setError(null)} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Tableau de bord</h1>
          <p className="text-sm text-muted">Ventes de l&apos;équipe, charges et rentabilité de l&apos;agence.</p>
        </div>
        <div className="flex items-center gap-2">
          <MonthPicker value={month} options={options} onChange={setMonth} />
          <button
            type="button"
            onClick={() => {
              setEditing(null)
              setAdding((value) => !value)
            }}
            className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white"
          >
            {adding ? 'Fermer' : '+ Vente'}
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        <Kpi label="Ventes" value={String(totals.count)} hint={monthLabel(month)} />
        <Kpi label="Total TTC" value={formatEuros(totals.totalTtc)} hint="mise à la route + intermédiation" />
        <Kpi label="CA HT" value={formatEuros(totals.revenueHt)} hint="inter. HT + MAR HT + marge garantie" />
        <Kpi label="Commissions agents" value={formatEuros(totals.agentCommission)} />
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
          <div
            className={`h-full rounded-full transition-all ${profitable ? 'bg-emerald-500' : 'bg-accent'}`}
            style={{ width: `${coverage}%` }}
          />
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

      {(adding || editing) && (
        <SaleForm
          key={editing?.id ?? 'new'}
          sellers={sellers}
          sellerId={sellers.some((item) => item.id === user.id) ? user.id : (sellers[0]?.id ?? user.id)}
          showAgency
          initial={editing}
          onSaved={upsert}
          onCancel={() => {
            setEditing(null)
            setAdding(false)
          }}
        />
      )}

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
        {monthSales.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Aucune vente.</p>
        ) : (
          <div className="-mx-5 mt-3 overflow-x-auto px-5">
            <table className="w-full min-w-[900px] text-sm">
              <thead>
                <tr className="border-b border-line">
                  <th className={thCls}>Date</th>
                  <th className={thCls}>Commercial</th>
                  <th className={thCls}>Véhicule</th>
                  <th className={thRight}>Total TTC</th>
                  <th className={thRight}>CA HT</th>
                  <th className={thRight}>Coûts</th>
                  <th className={thRight}>Agent</th>
                  <th className={thRight}>Net agence</th>
                  <th className={thCls} />
                </tr>
              </thead>
              <tbody>
                {monthSales.map((sale) => {
                  const figures = computeSale(sale)
                  const seller = byId.get(sale.seller_id)
                  return (
                    <tr key={sale.id} className="border-b border-line/70 last:border-0">
                      <td className={`${tdCls} whitespace-nowrap`}>{formatDay(sale.sold_at)}</td>
                      <td className={`${tdCls} whitespace-nowrap`}>{seller ? seller.first_name : '—'}</td>
                      <td className={tdCls}>
                        <span className="font-medium">{sale.vehicle}</span>
                        <span className="block text-xs text-muted">
                          {sale.plate ?? ''}
                          {sale.comment ? ` · ${sale.comment}` : ''}
                        </span>
                      </td>
                      <td className={tdRight}>
                        <Money value={figures.totalTtc} />
                      </td>
                      <td className={tdRight}>
                        <Money value={figures.revenueHt} />
                      </td>
                      <td className={`${tdRight} text-muted`} title="TCA + garantie + Cash Sentinel + nettoyage">
                        <Money value={figures.deductions + figures.cleaning} />
                      </td>
                      <td className={tdRight}>
                        <Money value={figures.agentCommission} />
                      </td>
                      <td className={`${tdRight} text-accent-ink`}>
                        <Money value={figures.agencyNet} strong />
                      </td>
                      <td className={`${tdRight} whitespace-nowrap`}>
                        <button
                          type="button"
                          onClick={() => {
                            setAdding(false)
                            setEditing(sale)
                            window.scrollTo({ top: 0, behavior: 'smooth' })
                          }}
                          className="text-graphite underline-offset-2 hover:underline"
                        >
                          Modifier
                        </button>
                        <button type="button" onClick={() => void remove(sale)} className="ml-3 text-red-600 underline-offset-2 hover:underline">
                          Supprimer
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Historique */}
      {history.length > 0 && (
        <section className={cardCls}>
          <h2 className="text-lg font-semibold tracking-tight">Mois par mois</h2>
          <div className="-mx-5 mt-3 overflow-x-auto px-5">
            <table className="w-full min-w-[900px] text-sm">
              <thead>
                <tr className="border-b border-line">
                  <th className={thCls}>Mois</th>
                  <th className={thRight}>Ventes</th>
                  <th className={thRight}>Total TTC</th>
                  <th className={thRight}>CA HT</th>
                  <th className={thRight}>Commissions agents</th>
                  <th className={thRight}>Net agence</th>
                  <th className={thRight}>Charges HT</th>
                  <th className={thRight}>Redevance HT</th>
                  <th className={thRight}>Résultat HT</th>
                </tr>
              </thead>
              <tbody>
                {history.map((row) => (
                  <tr key={row.key} className="border-b border-line/70 last:border-0">
                    <td className={tdCls}>
                      <button type="button" onClick={() => setMonth(row.key)} className="font-medium underline-offset-2 hover:underline">
                        {monthLabel(row.key)}
                      </button>
                    </td>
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
                    <td className={tdRight}>
                      <Money value={row.agencyNet} />
                    </td>
                    <td className={tdRight}>
                      <Money value={row.chargesHt} />
                    </td>
                    <td className={tdRight}>
                      <Money value={row.royaltyHt} />
                    </td>
                    <td className={`${tdRight} ${row.result >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                      <Money value={row.result} strong />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
