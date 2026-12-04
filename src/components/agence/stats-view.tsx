'use client'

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
import { DocumentPreview } from './documents'
import { SalesTable } from './sales-table'
import { monthOptions, useDocuments } from './sales-view'
import { Kpi, Money, MonthPicker, cardCls, tdCls, tdRight, thCls, thRight } from './ui'

const pct = (value: number) => `${Math.round(value * 100)} %`
const avg = (total: number, count: number) => (count ? total / count : 0)

/** Chiffres d'un lot de ventes, avec moyennes et garanties. */
function stats(list: AgencySale[]) {
  const sums = sumSales(list)
  const withWarranty = list.filter((sale) => Number(sale.warranty_extension) > 0)
  const warrantyTotal = withWarranty.reduce((sum, sale) => sum + Number(sale.warranty_extension), 0)
  return {
    ...sums,
    /** Intermédiation HT + mise à la route HT, en tout et par vente. */
    interRoadHt: sums.intermediationHt + sums.roadFeesHt,
    interRoadAvg: avg(sums.intermediationHt + sums.roadFeesHt, sums.count),
    interHtAvg: avg(sums.intermediationHt, sums.count),
    roadHtAvg: avg(sums.roadFeesHt, sums.count),
    basketTtcAvg: avg(sums.totalTtc, sums.count),
    warranties: withWarranty.length,
    warrantyRatio: sums.count ? withWarranty.length / sums.count : 0,
    warrantyAvg: avg(warrantyTotal, withWarranty.length),
    warrantyTotal,
  }
}

/**
 * Onglet « Statistiques » (admins) / « Finances » (commerciaux) : on choisit
 * un mois et on voit tout d'un coup, sans dépliage : CA, moyennes par vente,
 * garanties, par commercial pour l'admin, puis la même chose mois par mois.
 * Un commercial voit ses propres ventes et sa commission sur les dossiers validés.
 */
export function StatsView({
  user,
  sales,
  users,
  costs,
  documents,
}: {
  user: AgencyUser
  sales: AgencySale[]
  users: AgencyUser[]
  costs: AgencyCost[]
  documents: AgencySaleDocument[]
}) {
  const admin = user.role === 'admin'
  const [month, setMonth] = useState(currentMonthKey)
  const options = useMemo(() => monthOptions(sales), [sales])
  const marked = useMemo(() => new Set(sales.map((sale) => monthKey(sale.sold_at))), [sales])
  const byId = useMemo(() => new Map(users.map((item) => [item.id, item])), [users])
  const docs = useDocuments(documents)
  const bySale = docs.bySale
  // Commercial : sa part (moitié si scindée), seulement sur les dossiers validés.
  const myCommission = useCallback(
    (list: AgencySale[]) => {
      const validated = list.filter((sale) => dossierValidated(sale, bySale.get(sale.id)))
      return { amount: validated.reduce((sum, sale) => sum + agentShare(sale, computeSale(sale)), 0), pending: list.length - validated.length }
    },
    [bySale],
  )

  const monthSales = useMemo(() => sales.filter((sale) => monthKey(sale.sold_at) === month), [sales, month])
  const s = useMemo(() => stats(monthSales), [monthSales])
  const mine = useMemo(() => myCommission(monthSales), [monthSales, myCommission])
  const chargesTotal = monthCosts(costs, month).reduce((sum, cost) => sum + Number(cost.amount_ht), 0)
  const royalty = royaltyHt(s.feesTtc)
  const result = s.agencyNet - chargesTotal - royalty

  const perSeller = useMemo(() => {
    const own = new Map<string, AgencySale[]>()
    const shares = new Map<string, number>()
    for (const sale of monthSales) {
      own.set(sale.seller_id, [...(own.get(sale.seller_id) ?? []), sale])
      const part = agentShare(sale, computeSale(sale))
      shares.set(sale.seller_id, (shares.get(sale.seller_id) ?? 0) + part)
      if (sale.split_with) {
        shares.set(sale.split_with, (shares.get(sale.split_with) ?? 0) + part)
        if (!own.has(sale.split_with)) own.set(sale.split_with, [])
      }
    }
    return [...own.entries()]
      .map(([id, list]) => ({ id, name: byId.get(id) ? agencyUserName(byId.get(id)!) : 'Compte retiré', ...stats(list), commission: shares.get(id) ?? 0 }))
      .sort((a, b) => b.revenueHt - a.revenueHt)
  }, [monthSales, byId])

  const history = useMemo(
    () =>
      [...options]
        .reverse()
        .map((key) => {
          const row = stats(sales.filter((sale) => monthKey(sale.sold_at) === key))
          const chargesHt = monthCosts(costs, key).reduce((sum, cost) => sum + Number(cost.amount_ht), 0)
          const royaltyMonth = royaltyHt(row.feesTtc)
          const own = myCommission(sales.filter((sale) => monthKey(sale.sold_at) === key))
          return { key, ...row, chargesHt, royaltyMonth, result: row.agencyNet - chargesHt - royaltyMonth, mine: own.amount, pending: own.pending }
        })
        .filter((row) => row.count > 0 || row.chargesHt > 0),
    [options, sales, costs, myCommission],
  )

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{admin ? 'Statistiques' : 'Mes finances'}</h1>
          <p className="text-sm text-muted">{monthLabel(month)} · {s.count} vente{s.count > 1 ? 's' : ''}</p>
        </div>
        <MonthPicker value={month} options={options} marked={marked} onChange={setMonth} />
      </div>

      {admin ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          <Kpi label="Ventes" value={String(s.count)} hint={monthLabel(month)} />
          <Kpi label="CA TTC" value={formatEuros(s.totalTtc)} hint="MAR + intermédiation + garantie vendue" />
          <Kpi label="CA HT" value={formatEuros(s.revenueHt)} hint="inter. HT + MAR HT + marge garantie" />
          <Kpi label="Commissions agents" value={formatEuros(s.agentCommission)} />
          <Kpi label="Net agence" value={formatEuros(s.agencyNet)} tone="accent" />
          <Kpi label="Charges + redevance" value={formatEuros(chargesTotal + royalty)} hint={`${formatEuros(chargesTotal)} + ${formatEuros(royalty)}`} />
          <Kpi label="Résultat HT" value={formatEuros(result)} tone={result >= 0 ? 'good' : 'bad'} hint={result >= 0 ? 'Rentable' : 'Sous le seuil'} />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Kpi label="Ventes" value={String(s.count)} hint={monthLabel(month)} />
          <Kpi label="CA TTC" value={formatEuros(s.totalTtc)} hint="MAR + intermédiation + garantie vendue" />
          <Kpi label="CA HT" value={formatEuros(s.revenueHt)} hint="inter. HT + MAR HT + marge garantie" />
          <Kpi label="Ma commission" value={formatEuros(mine.amount)} tone="accent" hint={mine.pending > 0 ? `${mine.pending} vente${mine.pending > 1 ? 's' : ''} en attente de validation des pièces` : 'dossiers validés'} />
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        <Kpi label="Inter. + MAR HT" value={formatEuros(s.interRoadHt)} hint={`${formatEuros(s.intermediationHt)} inter. + ${formatEuros(s.roadFeesHt)} MAR`} />
        <Kpi label="Inter. + MAR HT moy." value={formatEuros(s.interRoadAvg)} hint={`par vente · inter. ${formatEuros(s.interHtAvg)} + MAR ${formatEuros(s.roadHtAvg)}`} />
        <Kpi label="Panier TTC moyen" value={formatEuros(s.basketTtcAvg)} hint="par vente" />
        <Kpi label="Garanties vendues" value={String(s.warranties)} hint={`sur ${s.count} vente${s.count > 1 ? 's' : ''}`} />
        <Kpi label="Ratio garantie" value={pct(s.warrantyRatio)} tone={s.warrantyRatio >= 0.5 ? 'good' : 'default'} />
        <Kpi label="Garantie moyenne" value={formatEuros(s.warrantyAvg)} hint="prix de vente TTC" />
        <Kpi label="Marge garantie" value={formatEuros(s.warrantyMargin)} hint={s.tca > 0 ? `TCA ${formatEuros(s.tca)}` : undefined} />
      </div>

      <section className={cardCls}>
        <h2 className="text-lg font-semibold tracking-tight">Véhicules vendus en {monthLabel(month).toLowerCase()}</h2>
        <SalesTable sales={monthSales} mode={admin ? 'admin' : 'commercial'} users={byId} userId={user.id} documents={bySale} onPreview={docs.setPreview} emptyText="Aucune vente ce mois-là." />
      </section>

      {admin && (
      <section className={cardCls}>
        <h2 className="text-lg font-semibold tracking-tight">Par commercial</h2>
        {perSeller.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Aucune vente ce mois-ci.</p>
        ) : (
          <div className="-mx-5 mt-2 overflow-x-auto px-5">
            <table className="w-full min-w-[980px] text-[13px]">
              <thead>
                <tr className="border-b border-line">
                  <th className={thCls}>Commercial</th>
                  <th className={thRight}>Ventes</th>
                  <th className={thRight}>CA TTC</th>
                  <th className={thRight}>CA HT</th>
                  <th className={thRight}>Inter. + MAR HT</th>
                  <th className={thRight}>Moy. / vente</th>
                  <th className={thRight}>Garanties</th>
                  <th className={thRight}>Ratio</th>
                  <th className={thRight}>Garantie moy.</th>
                  <th className={thRight}>Commission</th>
                  <th className={thRight}>Net agence</th>
                </tr>
              </thead>
              <tbody>
                {perSeller.map((row) => (
                  <tr key={row.id} className="border-b border-line/70 last:border-0">
                    <td className={`${tdCls} font-medium`}>{row.name}</td>
                    <td className={tdRight}>{row.count}</td>
                    <td className={tdRight}><Money value={row.totalTtc} /></td>
                    <td className={tdRight}><Money value={row.revenueHt} /></td>
                    <td className={tdRight}><Money value={row.interRoadHt} /></td>
                    <td className={tdRight}><Money value={row.interRoadAvg} /></td>
                    <td className={tdRight}>{row.warranties}</td>
                    <td className={tdRight}>{pct(row.warrantyRatio)}</td>
                    <td className={tdRight}><Money value={row.warrantyAvg} /></td>
                    <td className={tdRight}><Money value={row.commission} /></td>
                    <td className={`${tdRight} text-accent-ink`}><Money value={row.agencyNet} strong /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line font-semibold">
                  <td className={tdCls}>Total</td>
                  <td className={tdRight}>{s.count}</td>
                  <td className={tdRight}><Money value={s.totalTtc} /></td>
                  <td className={tdRight}><Money value={s.revenueHt} /></td>
                  <td className={tdRight}><Money value={s.interRoadHt} /></td>
                  <td className={tdRight}><Money value={s.interRoadAvg} /></td>
                  <td className={tdRight}>{s.warranties}</td>
                  <td className={tdRight}>{pct(s.warrantyRatio)}</td>
                  <td className={tdRight}><Money value={s.warrantyAvg} /></td>
                  <td className={tdRight}><Money value={s.agentCommission} /></td>
                  <td className={`${tdRight} text-accent-ink`}><Money value={s.agencyNet} /></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
      )}

      {admin && (
      <section className={cardCls}>
        <h2 className="text-lg font-semibold tracking-tight">Mois par mois</h2>
        <div className="-mx-5 mt-2 overflow-x-auto px-5">
          <table className={`w-full text-[13px] ${admin ? 'min-w-[1100px]' : 'min-w-[800px]'}`}>
            <thead>
              <tr className="border-b border-line">
                <th className={thCls}>Mois</th>
                <th className={thRight}>Ventes</th>
                <th className={thRight}>CA TTC</th>
                <th className={thRight}>CA HT</th>
                <th className={thRight}>Inter. + MAR HT</th>
                <th className={thRight}>Moy. / vente</th>
                <th className={thRight}>Garanties</th>
                <th className={thRight}>Ratio</th>
                {admin ? (
                  <>
                    <th className={thRight}>Commissions</th>
                    <th className={thRight}>Net agence</th>
                    <th className={thRight}>Charges HT</th>
                    <th className={thRight}>Redevance</th>
                    <th className={thRight}>Résultat HT</th>
                  </>
                ) : (
                  <th className={thRight}>Ma commission</th>
                )}
              </tr>
            </thead>
            <tbody>
              {history.map((row) => (
                <tr key={row.key} className={`cursor-pointer border-b border-line/70 last:border-0 hover:bg-paper/60 ${row.key === month ? 'bg-accent-soft/60' : ''}`} onClick={() => { setMonth(row.key); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>
                  <td className={`${tdCls} font-medium`}>{monthLabel(row.key)}</td>
                  <td className={tdRight}>{row.count}</td>
                  <td className={tdRight}><Money value={row.totalTtc} /></td>
                  <td className={tdRight}><Money value={row.revenueHt} /></td>
                  <td className={tdRight}><Money value={row.interRoadHt} /></td>
                  <td className={tdRight}><Money value={row.interRoadAvg} /></td>
                  <td className={tdRight}>{row.warranties}</td>
                  <td className={tdRight}>{pct(row.warrantyRatio)}</td>
                  {admin ? (
                    <>
                      <td className={tdRight}><Money value={row.agentCommission} /></td>
                      <td className={tdRight}><Money value={row.agencyNet} /></td>
                      <td className={tdRight}><Money value={row.chargesHt} /></td>
                      <td className={tdRight}><Money value={row.royaltyMonth} /></td>
                      <td className={`${tdRight} font-semibold ${row.result >= 0 ? 'text-emerald-700' : 'text-red-700'}`}><Money value={row.result} /></td>
                    </>
                  ) : (
                    <td className={`${tdRight} font-semibold text-accent-ink`}>
                      <Money value={row.mine} />
                      {row.pending > 0 && <span className="ml-1 text-xs font-normal text-muted">({row.pending} à valider)</span>}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      )}

      {docs.preview && <DocumentPreview doc={docs.preview} onClose={() => docs.setPreview(null)} />}
    </div>
  )
}
