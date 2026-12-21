'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { type AgencyAppointment, type AgencySale, type AgencySettings, type AgencyUser, agencyUserName, appointmentMonth, currentMonthKey, formatDay, formatEuros, monthKey, monthLabel, monthRange, isSeller } from '@/lib/agency'
import { type AgencyActivity, leadStats } from '@/lib/agency-activity'
import { agencyHref } from '@/lib/agency-path'
import { periodBounds } from '@/lib/agency-period'
import { FLAT_SHARE, TSK, attributedSales, flatStatement, formatPercent, leadsOverrideKey, tskStatement } from '@/lib/commissions'
import { createBrowserSupabase } from '@/lib/supabase'
import { ErrorBanner, IconChevron, Kpi, Money, MonthPicker, cardCls, describeError, fieldCls, ghostBtn, labelCls, primaryBtn, tdCls, tdRight, thCls, thRight } from './ui'

type ParamsDraft = { sellers: string; pack: string; lead: string }

const toNumber = (value: string) => Number(value.replace(/\s/g, '').replace(',', '.'))
const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`

/**
 * Page « Commissions » : pour un mois, le relevé de chaque commercial selon les
 * trois règles (actuelle à 40 %, tableau TSK, 40 % après Leboncoin et leads),
 * les réglages qui les alimentent, et le détail ligne par ligne du relevé TSK.
 */
export function CommissionsView({
  sales,
  users,
  appointments,
  settings,
  leadsOverrides,
  activity,
  base,
  canEdit,
}: {
  sales: AgencySale[]
  users: AgencyUser[]
  /** Rendez-vous pris par le call center : les « leads commerciaux » facturés à l'agence. */
  appointments: Pick<AgencyAppointment, 'id' | 'seller_id' | 'scheduled_at'>[]
  settings: AgencySettings
  /** Leads saisis à la main, par clé `AAAA-MM:commercial`. */
  leadsOverrides: Record<string, number>
  activity: AgencyActivity
  base: string
  /** Réglages et leads saisis à la main : administrateur seul (un référent lit le relevé). */
  canEdit: boolean
}) {
  const current = currentMonthKey()
  const [month, setMonth] = useState(current)
  const [params, setParams] = useState({ sellersCount: settings.commission_sellers_count, leboncoinPackHt: settings.leboncoin_pack_ht, leadPriceHt: settings.call_center_rdv_price_ht })
  const [draft, setDraft] = useState<ParamsDraft>({ sellers: String(settings.commission_sellers_count), pack: String(settings.leboncoin_pack_ht), lead: String(settings.call_center_rdv_price_ht) })
  const [overrides, setOverrides] = useState(leadsOverrides)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const options = useMemo(() => {
    const earliest = sales.reduce((min, sale) => (monthKey(sale.sold_at) < min ? monthKey(sale.sold_at) : min), current)
    return monthRange(earliest, current)
  }, [sales, current])
  const marked = useMemo(() => new Set(sales.filter((sale) => !sale.draft).map((sale) => monthKey(sale.sold_at))), [sales])

  const monthSales = useMemo(() => sales.filter((sale) => !sale.draft && monthKey(sale.sold_at) === month), [sales, month])
  const bounds = useMemo(() => periodBounds({ kind: 'month', month }), [month])
  const byId = useMemo(() => new Map(users.map((user) => [user.id, user])), [users])

  /** Commerciaux du relevé : les actifs, plus toute personne ayant une vente ce mois-ci. */
  const sellers = useMemo(() => {
    const ids = new Set<string>()
    for (const user of users) if (user.active && isSeller(user)) ids.add(user.id)
    for (const sale of monthSales) {
      ids.add(sale.seller_id)
      if (sale.split_with) ids.add(sale.split_with)
    }
    return [...ids]
      .map((id) => {
        const user = byId.get(id)
        const name = user ? agencyUserName(user) : 'Compte retiré'
        const attributed = attributedSales(monthSales, id)
        // Leads commerciaux = RDV call center du mois ; les leads du tableau (site, Meta, Google) sont rappelés à titre indicatif.
        const auto = appointments.filter((item) => item.seller_id === id && appointmentMonth(item) === month).length
        const boardLeads = leadStats(activity, bounds, id).leads
        const override = overrides[`${month}:${id}`]
        const leadsCount = override ?? auto
        return { id, name, attributed, auto, boardLeads, override, leadsCount, tsk: tskStatement(attributed, leadsCount, params), flat: flatStatement(attributed, leadsCount, params) }
      })
      .sort((a, b) => b.flat.current - a.flat.current || a.name.localeCompare(b.name))
  }, [users, monthSales, byId, appointments, activity, bounds, overrides, month, params])

  const totals = useMemo(
    () =>
      sellers.reduce(
        (sum, row) => ({
          count: sum.count + row.attributed.length,
          current: sum.current + row.flat.current,
          tsk: sum.tsk + row.tsk.net,
          flat: sum.flat + row.flat.commission,
          leads: sum.leads + row.leadsCount,
        }),
        { count: 0, current: 0, tsk: 0, flat: 0, leads: 0 },
      ),
    [sellers],
  )

  async function saveParams(event: React.FormEvent) {
    event.preventDefault()
    const sellersCount = Math.floor(toNumber(draft.sellers))
    const leboncoinPackHt = toNumber(draft.pack)
    const leadPriceHt = toNumber(draft.lead)
    if (!Number.isFinite(sellersCount) || sellersCount < 1) return setError('Indiquez le nombre de vendeurs (au moins 1).')
    if (!Number.isFinite(leboncoinPackHt) || leboncoinPackHt < 0) return setError('Montant du pack Leboncoin invalide.')
    if (!Number.isFinite(leadPriceHt) || leadPriceHt < 0) return setError('Prix du lead invalide.')
    setSaving(true)
    setError(null)
    const { error: dbError } = await createBrowserSupabase()
      .from('agency_settings')
      .upsert([
        { key: 'commission_sellers_count', value: String(sellersCount) },
        { key: 'leboncoin_pack_ht', value: String(leboncoinPackHt) },
        { key: 'call_center_rdv_price_ht', value: String(leadPriceHt) },
      ])
    setSaving(false)
    if (dbError) return setError(describeError(dbError))
    setParams({ sellersCount, leboncoinPackHt, leadPriceHt })
    setDraft({ sellers: String(sellersCount), pack: String(leboncoinPackHt), lead: String(leadPriceHt) })
  }

  /** Nombre de leads saisi à la main pour un commercial ce mois-ci ; vide = retour au compte automatique. */
  async function saveLeads(sellerId: string, raw: string) {
    const key = `${month}:${sellerId}`
    const supabase = createBrowserSupabase()
    if (raw.trim() === '') {
      const { error: dbError } = await supabase.from('agency_settings').delete().eq('key', leadsOverrideKey(month, sellerId))
      if (dbError) return setError(describeError(dbError))
      setOverrides((map) => {
        const next = { ...map }
        delete next[key]
        return next
      })
      return
    }
    const value = Math.floor(toNumber(raw))
    if (!Number.isFinite(value) || value < 0) return setError('Nombre de leads invalide.')
    const { error: dbError } = await supabase.from('agency_settings').upsert({ key: leadsOverrideKey(month, sellerId), value: String(value) })
    if (dbError) return setError(describeError(dbError))
    setOverrides((map) => ({ ...map, [key]: value }))
  }

  const euros = (value: number) => formatEuros(value)
  const tone = (value: number): 'good' | 'bad' | 'default' => (value > 0 ? 'good' : value < 0 ? 'bad' : 'default')
  const perSeller = params.leboncoinPackHt / Math.max(1, params.sellersCount)

  return (
    <div className="space-y-6">
      <ErrorBanner message={error} onClose={() => setError(null)} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Commissions des commerciaux</h1>
          <p className="text-sm text-muted">
            {monthLabel(month)} · {plural(monthSales.length, 'vente')} · trois règles comparées sur les mêmes ventes, montants HT.
          </p>
        </div>
        <MonthPicker value={month} options={options} marked={marked} onChange={setMonth} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Kpi label="Ventes du mois" value={String(totals.count)} hint={`${plural(sellers.length, 'commercial')} au relevé`} />
        <Kpi label="Leads commerciaux" value={String(totals.leads)} hint={`RDV call center × ${euros(params.leadPriceHt)} HT`} />
        <Kpi label="Actuelle (40 %)" value={euros(totals.current)} hint="40 % de la marge, règle en vigueur" />
        <Kpi label="Suivant tableau TSK" value={euros(totals.tsk)} hint="solde net des relevés, redevance locaux comprise" tone="accent" />
        <Kpi label="40 % après Leboncoin et leads" value={euros(totals.flat)} hint={`pack ${euros(params.leboncoinPackHt)} ÷ ${params.sellersCount} + leads, 40 % à la charge du commercial`} />
      </div>

      {canEdit && (
      <form onSubmit={saveParams} className={cardCls}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold tracking-tight">Base de calcul</h2>
          <p className="text-xs text-muted">Valeurs de l&apos;agence, communes aux relevés TSK et « après Leboncoin et leads ».</p>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div>
            <label className={labelCls} htmlFor="sellers">
              Nombre de vendeurs
            </label>
            <input id="sellers" inputMode="numeric" className={fieldCls} value={draft.sellers} onChange={(e) => setDraft({ ...draft, sellers: e.target.value })} />
            <p className="mt-1 text-xs text-muted">Le pack Leboncoin se divise entre eux : {euros(perSeller)} chacun.</p>
          </div>
          <div>
            <label className={labelCls} htmlFor="pack">
              Pack vitrine Leboncoin HT / mois
            </label>
            <div className="relative">
              <input id="pack" inputMode="decimal" className={`${fieldCls} pr-8 text-right`} value={draft.pack} onChange={(e) => setDraft({ ...draft, pack: e.target.value })} />
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">€</span>
            </div>
          </div>
          <div>
            <label className={labelCls} htmlFor="lead">
              Prix HT d&apos;un lead (RDV call center)
            </label>
            <div className="relative">
              <input id="lead" inputMode="decimal" className={`${fieldCls} pr-8 text-right`} value={draft.lead} onChange={(e) => setDraft({ ...draft, lead: e.target.value })} />
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">€</span>
            </div>
            <p className="mt-1 text-xs text-muted">Le même prix que sur la page Retour call center.</p>
          </div>
        </div>
        <div className="mt-4 flex items-center justify-between gap-3">
          <p className="text-xs text-muted">
            Les leads commerciaux sont les rendez-vous pris par le call center dans le mois (page Retour call center). Un nombre saisi sur la ligne d&apos;un commercial le remplace pour ce mois.
          </p>
          <button type="submit" disabled={saving} className={primaryBtn}>
            {saving ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </form>
      )}

      {sellers.length === 0 ? (
        <section className={cardCls}>
          <p className="text-sm text-muted">
            Aucun commercial actif et aucune vente ce mois-ci.{' '}
            <Link href={agencyHref(base, 'equipe')} className="font-medium text-ink underline-offset-2 hover:underline">
              Ajouter les commerciaux
            </Link>
            .
          </p>
        </section>
      ) : (
        sellers.map((row) => {
          const expanded = open[row.id] ?? false
          return (
            <section key={row.id} className={cardCls}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold tracking-tight">{row.name}</h2>
                  <p className="text-xs text-muted">
                    {plural(row.attributed.length, 'vente')}
                    {row.attributed.some((item) => item.share === 0.5) ? ' (dont scindées, comptées pour moitié)' : ''} · {monthLabel(month).toLowerCase()}
                  </p>
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <label htmlFor={`leads-${row.id}`} className="text-graphite">
                    Leads commerciaux
                  </label>
                  {canEdit ? (
                    <input
                      id={`leads-${row.id}`}
                      inputMode="numeric"
                      placeholder={String(row.auto)}
                      defaultValue={row.override ?? ''}
                      key={`${month}-${row.id}-${row.override ?? 'auto'}`}
                      onBlur={(e) => void saveLeads(row.id, e.target.value)}
                      className="w-20 rounded-xl border border-line bg-white px-3 py-1.5 text-right text-sm text-ink outline-none focus:border-ink"
                    />
                  ) : (
                    <span id={`leads-${row.id}`} className="w-20 rounded-xl border border-line bg-paper/60 px-3 py-1.5 text-right text-sm tabular-nums text-ink">{row.leadsCount}</span>
                  )}
                  <span className="text-xs text-muted">{row.override === undefined ? `${plural(row.auto, 'RDV')} call center` : `saisi · ${plural(row.auto, 'RDV')} call center`} · {plural(row.boardLeads, 'lead')} du tableau</span>
                </div>
              </div>

              <div className="mt-4 grid gap-3 md:grid-cols-3">
                <div className="rounded-2xl border border-line bg-paper/60 p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted">Actuelle · 40 % de la marge</p>
                  <p className={`mt-1 text-2xl font-semibold tracking-tight ${row.flat.current < 0 ? 'text-red-700' : 'text-ink'}`}>{euros(row.flat.current)}</p>
                  <p className="mt-1 text-xs text-muted">Règle en vigueur : inter. HT + MAR HT + marge garantie − TCA − achat garantie − séquestre, × 40 %.</p>
                </div>
                <div className="rounded-2xl border border-ink/20 bg-white p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted">Suivant tableau TSK</p>
                  <p className={`mt-1 text-2xl font-semibold tracking-tight ${row.tsk.net < 0 ? 'text-red-700' : 'text-accent-ink'}`}>{euros(row.tsk.net)}</p>
                  <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-graphite">
                    <dt>Total HT facturé</dt>
                    <dd className="text-right tabular-nums">{euros(row.tsk.totalHt)}</dd>
                    <dt>Leboncoin ({euros(perSeller)} ÷ {row.tsk.count || '—'})</dt>
                    <dd className="text-right tabular-nums">− {euros(row.tsk.leboncoinTotal)}</dd>
                    <dt>Leads ({row.leadsCount} × {euros(params.leadPriceHt)})</dt>
                    <dd className="text-right tabular-nums">− {euros(row.tsk.leadsTotal)}</dd>
                    <dt className="font-medium text-ink">Marge brute</dt>
                    <dd className="text-right font-medium tabular-nums text-ink">{euros(row.tsk.margin)}</dd>
                    <dt>
                      Commission {formatPercent(row.tsk.rate)} {row.tsk.high ? '(taux majorés, marge ≥ 8 000 €)' : '(7,5 % entrée + 12,5 % sortie)'}
                    </dt>
                    <dd className="text-right tabular-nums">{euros(row.tsk.commission)}</dd>
                    <dt>Redevance locaux {row.tsk.premises ? '(CA HT ≤ 8 000 €)' : '(CA HT > 8 000 €)'}</dt>
                    <dd className="text-right tabular-nums">{row.tsk.premises ? euros(row.tsk.premises) : euros(0)}</dd>
                  </dl>
                </div>
                <div className="rounded-2xl border border-line bg-paper/60 p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted">40 % après Leboncoin et leads</p>
                  <p className={`mt-1 text-2xl font-semibold tracking-tight ${row.flat.commission < 0 ? 'text-red-700' : 'text-ink'}`}>{euros(row.flat.commission)}</p>
                  <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-graphite">
                    <dt>Commission actuelle</dt>
                    <dd className="text-right tabular-nums">{euros(row.flat.current)}</dd>
                    <dt>Leboncoin {euros(row.flat.leboncoinTotal)} × {formatPercent(FLAT_SHARE)}</dt>
                    <dd className="text-right tabular-nums">− {euros(row.flat.leboncoinTotal * FLAT_SHARE)}</dd>
                    <dt>Leads {euros(row.flat.leadsTotal)} × {formatPercent(FLAT_SHARE)}</dt>
                    <dd className="text-right tabular-nums">− {euros(row.flat.leadsTotal * FLAT_SHARE)}</dd>
                  </dl>
                </div>
              </div>

              {row.attributed.length > 0 && (
                <div className="mt-4">
                  <button type="button" onClick={() => setOpen((map) => ({ ...map, [row.id]: !expanded }))} className={`${ghostBtn} inline-flex items-center gap-1.5`}>
                    <IconChevron direction={expanded ? 'up' : 'down'} />
                    {expanded ? 'Masquer le détail TSK' : 'Détail du relevé TSK, vente par vente'}
                  </button>
                  {expanded && <TskTable lines={row.tsk.lines} rate={row.tsk.rate} />}
                </div>
              )}
            </section>
          )
        })
      )}

      <section className={cardCls}>
        <h2 className="text-lg font-semibold tracking-tight">Les trois règles</h2>
        <ul className="mt-3 space-y-2 text-sm text-graphite">
          <li>
            <strong className="text-ink">Actuelle.</strong> 40 % de la marge de chaque vente (intermédiation HT + mise à la route HT + marge garantie, moins TCA, achat de la garantie et séquestre). Aucune charge de diffusion ni de leads.
          </li>
          <li>
            <strong className="text-ink">Suivant tableau TSK.</strong> Le relevé de commissionnement du réseau : Total HT de la facture d&apos;intermédiation (inter. HT + MAR HT + garantie vendue) moins TCA, achat garantie, séquestre, préparation esthétique, part du pack Leboncoin (pack ÷ vendeurs ÷ ventes du mois) et leads affectés (nombre × prix ÷ ventes du mois) = marge brute. Commission de {formatPercent(TSK.entry + TSK.exit)} ({formatPercent(TSK.entry)} entrée + {formatPercent(TSK.exit)} sortie de mandat), portée à {formatPercent(TSK.entryHigh + TSK.exitHigh)} dès que la marge brute du mois atteint {euros(TSK.threshold)}. Redevance d&apos;occupation des locaux de {euros(TSK.premisesFee)} retenue si le CA HT du mois ne dépasse pas {euros(TSK.threshold)}.
          </li>
          <li>
            <strong className="text-ink">40 % après Leboncoin et leads.</strong> La règle actuelle, moins 40 % de la part du commercial dans le pack Leboncoin et de ses leads du mois.
          </li>
          <li className="text-xs text-muted">Une vente scindée compte pour moitié chez chacun des deux commerciaux. Leboncoin et leads ne sont retenus que les mois avec au moins une vente, comme dans le classeur. Avis Google et autres primes ne sont pas pris en compte.</li>
        </ul>
      </section>
    </div>
  )
}

/** Le relevé TSK d'un commercial, une ligne par vente, dans l'ordre des colonnes du classeur. */
function TskTable({ lines, rate }: { lines: { sale: AgencySale; share: 1 | 0.5; totalHt: number; tca: number; warrantyCost: number; escrow: number; cleaning: number; leboncoin: number; leads: number; margin: number; commission: number }[]; rate: number }) {
  const sum = (pick: (line: (typeof lines)[number]) => number) => lines.reduce((total, line) => total + pick(line), 0)
  return (
    <div className="-mx-5 mt-3 overflow-x-auto px-5">
      <table className="w-full min-w-[1100px] text-[13px]">
        <thead>
          <tr className="border-b border-line">
            <th className={thCls}>Date</th>
            <th className={thCls}>Véhicule</th>
            <th className={thRight} title="Inter. HT + MAR HT + garantie vendue">Total HT</th>
            <th className={thRight}>TCA</th>
            <th className={thRight}>Achat garantie</th>
            <th className={thRight}>Séquestre</th>
            <th className={thRight}>Prépa.</th>
            <th className={thRight}>Leboncoin</th>
            <th className={thRight}>Leads</th>
            <th className={thRight}>Marge brute</th>
            <th className={thRight}>Commission {formatPercent(rate)}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.sale.id} className="border-b border-line/70 last:border-0">
              <td className={`${tdCls} whitespace-nowrap`}>{formatDay(line.sale.sold_at)}</td>
              <td className={`${tdCls} font-medium`}>
                {line.sale.vehicle}
                {line.share === 0.5 && <span className="ml-1 text-xs font-normal text-muted">(scindée, ½)</span>}
              </td>
              <td className={tdRight}><Money value={line.totalHt} /></td>
              <td className={tdRight}><Money value={line.tca} /></td>
              <td className={tdRight}><Money value={line.warrantyCost} /></td>
              <td className={tdRight}><Money value={line.escrow} /></td>
              <td className={tdRight}><Money value={line.cleaning} /></td>
              <td className={tdRight}><Money value={line.leboncoin} /></td>
              <td className={tdRight}><Money value={line.leads} /></td>
              <td className={`${tdRight} font-medium`}><Money value={line.margin} /></td>
              <td className={`${tdRight} font-semibold text-accent-ink`}><Money value={line.commission} /></td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-line font-semibold">
            <td className={tdCls} colSpan={2}>Total</td>
            <td className={tdRight}><Money value={sum((l) => l.totalHt)} /></td>
            <td className={tdRight}><Money value={sum((l) => l.tca)} /></td>
            <td className={tdRight}><Money value={sum((l) => l.warrantyCost)} /></td>
            <td className={tdRight}><Money value={sum((l) => l.escrow)} /></td>
            <td className={tdRight}><Money value={sum((l) => l.cleaning)} /></td>
            <td className={tdRight}><Money value={sum((l) => l.leboncoin)} /></td>
            <td className={tdRight}><Money value={sum((l) => l.leads)} /></td>
            <td className={tdRight}><Money value={sum((l) => l.margin)} /></td>
            <td className={`${tdRight} text-accent-ink`}><Money value={sum((l) => l.commission)} /></td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}
