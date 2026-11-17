'use client'

import { useMemo, useState } from 'react'
import {
  type AgencySale,
  type AgencyUser,
  computeSale,
  currentMonthKey,
  formatDay,
  monthKey,
  monthLabel,
  monthRange,
  sumSales,
} from '@/lib/agency'
import { createBrowserSupabase } from '@/lib/supabase'
import { SaleForm } from './sale-form'
import { ErrorBanner, Kpi, Money, MonthPicker, cardCls, describeError, tdCls, tdRight, thCls, thRight } from './ui'

/** Mois proposés : du plus ancien avec une vente jusqu'au mois courant. */
export function monthOptions(sales: { sold_at: string }[]): string[] {
  const current = currentMonthKey()
  const earliest = sales.reduce((min, sale) => (monthKey(sale.sold_at) < min ? monthKey(sale.sold_at) : min), current)
  return monthRange(earliest, current)
}

/** Espace d'un commercial : ses ventes du mois, son chiffre en direct, l'historique. */
export function SalesView({ initialSales, user }: { initialSales: AgencySale[]; user: AgencyUser }) {
  const [sales, setSales] = useState(initialSales)
  const [month, setMonth] = useState(currentMonthKey)
  const [editing, setEditing] = useState<AgencySale | null>(null)
  const [error, setError] = useState<string | null>(null)

  const options = useMemo(() => monthOptions(sales), [sales])
  const monthSales = useMemo(
    () => sales.filter((sale) => monthKey(sale.sold_at) === month).sort((a, b) => b.sold_at.localeCompare(a.sold_at)),
    [sales, month],
  )
  const totals = useMemo(() => sumSales(monthSales), [monthSales])

  const history = useMemo(() => {
    return options
      .map((key) => ({ key, ...sumSales(sales.filter((sale) => monthKey(sale.sold_at) === key)) }))
      .filter((row) => row.count > 0)
  }, [sales, options])

  function upsert(sale: AgencySale) {
    setSales((list) => (list.some((item) => item.id === sale.id) ? list.map((item) => (item.id === sale.id ? sale : item)) : [sale, ...list]))
    setEditing(null)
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

  return (
    <div className="space-y-6">
      <ErrorBanner message={error} onClose={() => setError(null)} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Mes ventes</h1>
          <p className="text-sm text-muted">Bonjour {user.first_name}. Ajoutez vos ventes au fil du mois : votre chiffre se met à jour.</p>
        </div>
        <MonthPicker value={month} options={options} onChange={setMonth} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Ventes" value={String(totals.count)} hint={monthLabel(month)} />
        <Kpi label="Total TTC" value={formatMoney(totals.totalTtc)} hint="mise à la route + intermédiation" />
        <Kpi label="CA HT" value={formatMoney(totals.revenueHt)} hint="inter. HT + MAR HT + marge garantie" />
        <Kpi label="Ma commission" value={formatMoney(totals.agentCommission)} tone="accent" />
      </div>

      {editing ? (
        <SaleForm key={editing.id} sellers={[user]} sellerId={user.id} showAgency={false} initial={editing} onSaved={upsert} onCancel={() => setEditing(null)} />
      ) : (
        <SaleForm sellers={[user]} sellerId={user.id} showAgency={false} onSaved={upsert} />
      )}

      <section className={cardCls}>
        <h2 className="text-lg font-semibold tracking-tight">{monthLabel(month)}</h2>
        {monthSales.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Aucune vente ce mois-ci pour l&apos;instant.</p>
        ) : (
          <div className="-mx-5 mt-3 overflow-x-auto px-5">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-line">
                  <th className={thCls}>Date</th>
                  <th className={thCls}>Véhicule</th>
                  <th className={thCls}>Immat.</th>
                  <th className={thRight}>Total TTC</th>
                  <th className={thRight}>CA HT</th>
                  <th className={thRight}>Marge garantie</th>
                  <th className={thRight}>Commission</th>
                  <th className={thCls} />
                </tr>
              </thead>
              <tbody>
                {monthSales.map((sale) => {
                  const figures = computeSale(sale)
                  return (
                    <tr key={sale.id} className="border-b border-line/70 last:border-0">
                      <td className={`${tdCls} whitespace-nowrap`}>{formatDay(sale.sold_at)}</td>
                      <td className={tdCls}>
                        <span className="font-medium">{sale.vehicle}</span>
                        {sale.comment && <span className="block text-xs text-muted">{sale.comment}</span>}
                      </td>
                      <td className={`${tdCls} whitespace-nowrap text-muted`}>{sale.plate ?? '—'}</td>
                      <td className={tdRight}>
                        <Money value={figures.totalTtc} />
                      </td>
                      <td className={tdRight}>
                        <Money value={figures.revenueHt} />
                      </td>
                      <td className={tdRight}>
                        <Money value={figures.warrantyMargin} />
                      </td>
                      <td className={`${tdRight} text-accent-ink`}>
                        <Money value={figures.agentCommission} strong />
                      </td>
                      <td className={`${tdRight} whitespace-nowrap`}>
                        <button type="button" onClick={() => setEditing(sale)} className="text-graphite underline-offset-2 hover:underline">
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
              <tfoot>
                <tr className="border-t border-line font-semibold">
                  <td className={tdCls} colSpan={3}>
                    Total
                  </td>
                  <td className={tdRight}>
                    <Money value={totals.totalTtc} />
                  </td>
                  <td className={tdRight}>
                    <Money value={totals.revenueHt} />
                  </td>
                  <td className={tdRight}>
                    <Money value={totals.warrantyMargin} />
                  </td>
                  <td className={`${tdRight} text-accent-ink`}>
                    <Money value={totals.agentCommission} />
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {history.length > 1 && (
        <section className={cardCls}>
          <h2 className="text-lg font-semibold tracking-tight">Récapitulatif par mois</h2>
          <div className="-mx-5 mt-3 overflow-x-auto px-5">
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="border-b border-line">
                  <th className={thCls}>Mois</th>
                  <th className={thRight}>Ventes</th>
                  <th className={thRight}>Total TTC</th>
                  <th className={thRight}>CA HT</th>
                  <th className={thRight}>Commission</th>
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
                    <td className={`${tdRight} text-accent-ink`}>
                      <Money value={row.agentCommission} strong />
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

function formatMoney(value: number): string {
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(value)
}
