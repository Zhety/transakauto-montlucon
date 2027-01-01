'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  type AgencyAppointment,
  type AgencyCost,
  type AgencySale,
  type AgencySaleDocument,
  type AgencySettings,
  type AgencyUser,
  agencyUserName,
  agentShare,
  appointmentMonth,
  callCenterCost,
  computeSale,
  dossierValidated,
  formatEuros,
  formatRate,
  missingForTarget,
  monthCosts,
  monthKey,
  monthLabel,
  REVIEW_TARGET,
  SETTINGS_DEFAULTS,
  WARRANTY_TARGET,
  reviewStat,
  royaltyHt,
  sumSales,
  isSeller,
  seesTeam,
} from '@/lib/agency'
import { type AgencyActivity, EMPTY_ACTIVITY, answerRate, leadStats } from '@/lib/agency-activity'
import { type Period, chartMonths, currentMonthPeriod, inPeriod, periodBounds, periodLabel, periodMonths } from '@/lib/agency-period'
import { agencyHref } from '@/lib/agency-path'
import { ChartCard, MonthBars, countTick, euroTick } from './charts'
import { DocumentPreview } from './documents'
import { PeriodPicker } from './period-picker'
import { RemindersCard } from './reminders-card'
import { ReviewModal } from './review-modal'
import { ReviewRequestsCard } from './review-requests-card'
import { SaleModal } from './sale-modal'
import { SalesTable } from './sales-table'
import { Kpi, Money, cardCls, primaryBtn, tdCls, tdRight, thCls, thRight } from './ui'
import { monthOptions, useDocuments } from './use-documents'

const pct = (value: number) => `${Math.round(value * 100)} %`
/** Couleur d'un ratio face à son objectif : vert atteint, rouge en dessous, neutre sans donnée. */
const goal = (rate: number | null, target: number): 'good' | 'bad' | 'default' => (rate === null ? 'default' : rate >= target ? 'good' : 'bad')
const goalCls = (rate: number | null, target: number) => (rate === null ? '' : rate >= target ? 'text-emerald-700' : 'text-red-700')
const TARGET_WARRANTY = `objectif ${Math.round(WARRANTY_TARGET * 100)} %`
const TARGET_REVIEWS = `objectif ${Math.round(REVIEW_TARGET * 100)} %`
const avg = (total: number, count: number) => (count ? total / count : 0)
const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`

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
    /** Avis Google obtenus (deux possibles par vente) et note moyenne. */
    reviews: reviewStat(list),
  }
}

const stars = (value: number | null) => (value === null ? '—' : `★ ${value.toFixed(1).replace('.', ',')}`)

type RankKey = 'count' | 'revenueHt' | 'agencyNet' | 'interHtAvg' | 'reviews' | 'leadsHandled' | 'leadsRdv' | 'plaquettes'
const RANK_KEYS: { key: RankKey; label: string }[] = [
  { key: 'count', label: 'Ventes' },
  { key: 'revenueHt', label: 'CA HT' },
  { key: 'agencyNet', label: 'Net agence' },
  { key: 'interHtAvg', label: 'Inter. HT moy.' },
  { key: 'reviews', label: 'Avis Google' },
  { key: 'leadsHandled', label: 'Leads traités' },
  { key: 'leadsRdv', label: 'RDV pris' },
  { key: 'plaquettes', label: 'Plaquettes' },
]

const sumCosts = (costs: AgencyCost[], months: string[]) => months.reduce((sum, key) => sum + monthCosts(costs, key).reduce((inner, cost) => inner + Number(cost.amount_ht), 0), 0)

/**
 * Onglet « Finances » (commerciaux) / « Tableau de bord » (admins) : une période
 * au choix (mois en cours, année, un mois, entre deux dates), les chiffres de la
 * période, l'évolution mois par mois en graphiques avec la moyenne, puis le
 * détail par mois et les véhicules vendus. Un commercial voit ses ventes et sa
 * commission sur les dossiers validés.
 */
/** Référent : chiffres de toute l'agence, ou les siens seulement. */
type Scope = 'agence' | 'moi'
const SCOPE_KEY = 'agence-tableau-de-bord-chiffres'
const scopeChip = 'rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors'
const scopeOn = `${scopeChip} border-ink bg-ink text-white`
const scopeOff = `${scopeChip} border-line bg-white text-graphite hover:border-ink hover:text-ink`

export function DashboardView({
  user,
  initialSales,
  users,
  costs,
  documents,
  appointments = [],
  settings = SETTINGS_DEFAULTS,
  activity = EMPTY_ACTIVITY,
  base,
}: {
  user: AgencyUser
  initialSales: AgencySale[]
  users: AgencyUser[]
  costs: AgencyCost[]
  documents: AgencySaleDocument[]
  /** Rendez-vous call center (les siens pour un commercial, tous pour l'admin). */
  appointments?: AgencyAppointment[]
  settings?: AgencySettings
  /** Leads du tableau et plaquettes PDF, rattachés aux commerciaux (admin). */
  activity?: AgencyActivity
  base: string
}) {
  // `admin` : charges, seuil de rentabilité, net agence (administrateur seul). `team` : chiffres de toute l'équipe (administrateur ou référent).
  const admin = user.role === 'admin'
  // Référent : au choix les chiffres de l'agence ou les siens seuls, présentés comme à un commercial. Le choix est gardé sur l'appareil.
  const referent = user.role === 'referent'
  const [scope, setScope] = useState<Scope>('agence')
  useEffect(() => {
    if (referent && window.localStorage.getItem(SCOPE_KEY) === 'moi') setScope('moi')
  }, [referent])
  const chooseScope = (next: Scope) => {
    setScope(next)
    window.localStorage.setItem(SCOPE_KEY, next)
  }
  const ownOnly = referent && scope === 'moi'
  const team = seesTeam(user) && !ownOnly
  const [period, setPeriod] = useState<Period>(currentMonthPeriod)
  const [allSales, setAllSales] = useState(initialSales)
  const [rdvs, setRdvs] = useState(appointments)
  const [modal, setModal] = useState<'closed' | 'new' | AgencySale>('closed')
  const [reviewing, setReviewing] = useState<AgencySale | null>(null)
  const [rankBy, setRankBy] = useState<RankKey>('revenueHt')
  // Les brouillons ne comptent dans aucun chiffre.
  const visibleSales = useMemo(() => (ownOnly ? allSales.filter((sale) => sale.seller_id === user.id || sale.split_with === user.id) : allSales), [allSales, ownOnly, user.id])
  const sales = useMemo(() => visibleSales.filter((sale) => !sale.draft), [visibleSales])
  const drafts = visibleSales.length - sales.length
  const visibleRdvs = useMemo(() => (ownOnly ? rdvs.filter((item) => item.seller_id === user.id) : rdvs), [rdvs, ownOnly, user.id])
  const options = useMemo(() => monthOptions(sales), [sales])
  const byId = useMemo(() => new Map(users.map((item) => [item.id, item])), [users])
  const docs = useDocuments(documents)
  const bySale = docs.bySale

  // Commercial : sa part (moitié si scindée), seulement sur les dossiers validés.
  const myCommission = useCallback(
    (list: AgencySale[]) => {
      // Un référent reçoit les ventes de toute l'équipe : seules les siennes (ou scindées avec lui) comptent ici.
      const own = list.filter((sale) => sale.seller_id === user.id || sale.split_with === user.id)
      const validated = own.filter((sale) => dossierValidated(sale, bySale.get(sale.id)))
      return { amount: validated.reduce((sum, sale) => sum + agentShare(sale, computeSale(sale)), 0), pending: own.length - validated.length }
    },
    [bySale, user.id],
  )

  const bounds = periodBounds(period)
  const periodSales = useMemo(() => sales.filter((sale) => inPeriod(sale, bounds)).sort((a, b) => b.sold_at.localeCompare(a.sold_at)), [sales, bounds])
  const covered = useMemo(() => periodMonths(period), [period])
  const s = useMemo(() => stats(periodSales), [periodSales])
  const mine = useMemo(() => myCommission(periodSales), [periodSales, myCommission])
  // Call center : 40 % des RDV du mois pour le commercial (déduit de sa facture), 60 % en charge pour l'agence.
  // Pour l'administrateur, tous les RDV (charge de l'agence) ; sinon les siens (déduits de sa facture).
  const callCenter = useCallback((months: string[]) => callCenterCost(rdvs.filter((item) => (admin || item.seller_id === user.id) && months.includes(appointmentMonth(item))).length, settings.call_center_rdv_price_ht), [rdvs, settings, admin, user.id])
  const cc = useMemo(() => callCenter(covered), [callCenter, covered])
  const costsOnly = useMemo(() => sumCosts(costs, covered), [costs, covered])
  const chargesTotal = costsOnly + cc.agency
  const royalty = royaltyHt(s.feesTtc)
  const threshold = chargesTotal + royalty
  const result = s.agencyNet - threshold
  const coverage = threshold > 0 ? Math.min(100, Math.max(0, (s.agencyNet / threshold) * 100)) : 100
  const profitable = result >= 0
  /** Garanties et avis qu'il manque sur la période pour atteindre les objectifs (30 % des ventes, 50 % des avis possibles). */
  const warrantyMissing = missingForTarget(s.warranties, s.count, WARRANTY_TARGET)
  const reviewsMissing = missingForTarget(s.reviews.count, s.reviews.total, REVIEW_TARGET)
  const label = periodLabel(period)

  /** Une ligne de chiffres par mois affiché dans les graphiques. */
  const monthRow = useCallback(
    (key: string) => {
      const list = sales.filter((sale) => monthKey(sale.sold_at) === key)
      const row = stats(list)
      const ccMonth = callCenter([key])
      const chargesHt = sumCosts(costs, [key]) + ccMonth.agency
      const royaltyMonth = royaltyHt(row.feesTtc)
      const own = myCommission(list)
      return { key, ...row, chargesHt, royaltyMonth, result: row.agencyNet - chargesHt - royaltyMonth, mine: own.amount, pending: own.pending, ccCount: ccMonth.count, ccAgent: ccMonth.agent, ccAgency: ccMonth.agency }
    },
    [sales, costs, myCommission, callCenter],
  )
  const chart = useMemo(() => {
    const active = new Set(covered)
    return chartMonths(period).map((key) => ({ ...monthRow(key), active: active.has(key) }))
  }, [period, covered, monthRow])
  const points = (pick: (row: (typeof chart)[number]) => number) => chart.map((row) => ({ month: row.key, value: pick(row), active: row.active }))
  const history = useMemo(() => options.map(monthRow).filter((row) => row.count > 0 || row.chargesHt > 0 || row.ccCount > 0), [options, monthRow])

  const perSeller = useMemo(() => {
    const own = new Map<string, AgencySale[]>()
    const shares = new Map<string, number>()
    for (const sale of periodSales) {
      own.set(sale.seller_id, [...(own.get(sale.seller_id) ?? []), sale])
      const part = agentShare(sale, computeSale(sale))
      shares.set(sale.seller_id, (shares.get(sale.seller_id) ?? 0) + part)
      if (sale.split_with) {
        shares.set(sale.split_with, (shares.get(sale.split_with) ?? 0) + part)
        if (!own.has(sale.split_with)) own.set(sale.split_with, [])
      }
    }
    // Les commerciaux actifs sans vente sur la période figurent aussi, à zéro : le classement est complet.
    for (const member of users) if (member.active && isSeller(member) && !own.has(member.id)) own.set(member.id, [])
    return [...own.entries()]
      .map(([id, list]) => {
        const activityStats = leadStats(activity, bounds, id)
        return {
          id,
          name: byId.get(id) ? agencyUserName(byId.get(id)!) : 'Compte retiré',
          ...stats(list),
          commission: shares.get(id) ?? 0,
          activity: activityStats,
          leadsHandled: activityStats.handled,
          leadsRdv: activityStats.rdv,
          plaquettes: activityStats.plaquettes,
        }
      })
      .sort((a, b) => b.revenueHt - a.revenueHt)
  }, [periodSales, byId, users, activity, bounds])

  // Leads et plaquettes de toute l'agence sur la période (y compris non affectés).
  const agencyActivity = useMemo(() => leadStats(activity, bounds, null), [activity, bounds])
  const unassignedLeads = useMemo(() => activity.leads.filter((lead) => !lead.user_id && lead.created_at.slice(0, 10) >= bounds.from && lead.created_at.slice(0, 10) <= bounds.to).length, [activity, bounds])

  /** Classement selon le critère choisi ; les ex æquo partagent le rang. */
  const ranking = useMemo(() => {
    const value = (row: (typeof perSeller)[number]) => (rankBy === 'reviews' ? (row.reviews.rate ?? -1) : row[rankBy])
    const sorted = [...perSeller].sort((a, b) => value(b) - value(a) || b.count - a.count || a.name.localeCompare(b.name))
    let rank = 0
    return sorted.map((row, index) => {
      if (index === 0 || value(row) !== value(sorted[index - 1])) rank = index + 1
      return { ...row, rank, metric: value(row) }
    })
  }, [perSeller, rankBy])

  const euros = (value: number) => formatEuros(value)
  const chartHint = covered.length >= 12 ? 'mois de la période' : `12 derniers mois · ${covered.length > 1 ? 'période' : 'mois'} en couleur`

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{team ? 'Tableau de bord' : 'Mes finances'}</h1>
          <p className="text-sm text-muted">
            Agence de Montluçon · {label} · {plural(s.count, 'vente')}
            {!team && ` · Bonjour ${user.first_name}`}
          </p>
        </div>
        <button type="button" onClick={() => setModal('new')} className={primaryBtn}>
          + Vente
        </button>
      </div>

      <RemindersCard appointments={visibleRdvs} users={byId} admin={team} prospectionHref={agencyHref(base, 'prospection')} onChange={(item) => setRdvs((list) => list.map((entry) => (entry.id === item.id ? item : entry)))} />

      {referent && (
        <div role="group" aria-label="Chiffres affichés" className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted">Chiffres affichés :</span>
          <button type="button" aria-pressed={scope === 'agence'} onClick={() => chooseScope('agence')} className={scope === 'agence' ? scopeOn : scopeOff}>
            Agence
          </button>
          <button type="button" aria-pressed={scope === 'moi'} onClick={() => chooseScope('moi')} className={scope === 'moi' ? scopeOn : scopeOff}>
            Mes chiffres
          </button>
        </div>
      )}

      <PeriodPicker value={period} months={options} onChange={setPeriod} />

      {admin ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          <Kpi label="Ventes" value={String(s.count)} hint={drafts > 0 ? `${label} · ${plural(drafts, 'brouillon')} non compté${drafts > 1 ? 's' : ''}` : label} />
          <Kpi label="CA TTC" value={euros(s.totalTtc)} hint="MAR + intermédiation + garantie vendue" />
          <Kpi label="CA HT" value={euros(s.revenueHt)} hint="inter. HT + MAR HT + marge garantie" />
          <Kpi label="Commissions agents" value={euros(s.agentCommission)} />
          <Kpi label="Net agence" value={euros(s.agencyNet)} tone="accent" hint="commission agence − nettoyage" />
          <Kpi label="Charges + redevance" value={euros(threshold)} hint={`${euros(costsOnly)} charges${cc.agency > 0 ? ` + ${euros(cc.agency)} call center` : ''} + ${euros(royalty)} redevance`} />
          <Kpi label="Résultat HT" value={euros(result)} tone={profitable ? 'good' : 'bad'} hint={profitable ? 'Rentable' : 'Sous le seuil'} />
        </div>
      ) : team ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Kpi label="Ventes" value={String(s.count)} hint={drafts > 0 ? `${label} · ${plural(drafts, 'brouillon')} non compté${drafts > 1 ? 's' : ''}` : label} />
          <Kpi label="CA TTC" value={euros(s.totalTtc)} hint="MAR + intermédiation + garantie vendue" />
          <Kpi label="CA HT" value={euros(s.revenueHt)} hint="inter. HT + MAR HT + marge garantie" />
          <Kpi label="Commissions agents" value={euros(s.agentCommission)} hint="toute l'équipe" />
          <Kpi label="Ma commission" value={euros(mine.amount)} tone="accent" hint={mine.pending > 0 ? `${plural(mine.pending, 'vente')} en attente de validation des pièces` : 'dossiers validés'} />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Kpi label="Ventes" value={String(s.count)} hint={drafts > 0 ? `${label} · ${plural(drafts, 'brouillon')} non compté${drafts > 1 ? 's' : ''}` : label} />
          <Kpi label="CA TTC" value={euros(s.totalTtc)} hint="MAR + intermédiation + garantie vendue" />
          <Kpi label="CA HT" value={euros(s.revenueHt)} hint="inter. HT + MAR HT + marge garantie" />
          <Kpi label="Ma commission" value={euros(mine.amount)} tone="accent" hint={mine.pending > 0 ? `${plural(mine.pending, 'vente')} en attente de validation des pièces` : 'dossiers validés'} />
          <Kpi label="Call center à déduire" value={cc.agent > 0 ? `− ${euros(cc.agent)}` : euros(0)} hint={cc.count > 0 ? `${plural(cc.count, 'RDV')} × 40 % · net à facturer ${euros(mine.amount - cc.agent)}` : 'aucun RDV sur la période'} />
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        <Kpi label="Inter. + MAR HT" value={euros(s.interRoadHt)} hint={`${euros(s.intermediationHt)} inter. + ${euros(s.roadFeesHt)} MAR`} />
        <Kpi label="Inter. + MAR HT moy." value={euros(s.interRoadAvg)} hint={`par vente · inter. ${euros(s.interHtAvg)} + MAR ${euros(s.roadHtAvg)}`} />
        <Kpi label="Panier TTC moyen" value={euros(s.basketTtcAvg)} hint="par vente" />
        <Kpi label="Garanties vendues" value={String(s.warranties)} hint={`sur ${plural(s.count, 'vente')}`} />
        <Kpi
          label="Ratio garantie"
          value={pct(s.warrantyRatio)}
          tone={goal(s.count ? s.warrantyRatio : null, WARRANTY_TARGET)}
          hint={s.count ? (warrantyMissing ? `${TARGET_WARRANTY} · manque ${plural(warrantyMissing, 'garantie')}` : `${TARGET_WARRANTY} atteint`) : TARGET_WARRANTY}
        />
        <Kpi label="Garantie moyenne" value={euros(s.warrantyAvg)} hint="prix de vente TTC" />
        <Kpi label="Marge garantie" value={euros(s.warrantyMargin)} hint={s.tca > 0 ? `TCA ${euros(s.tca)}` : 'vente − achat'} />
        <Kpi
          label="Avis Google"
          value={`${s.reviews.count} / ${s.reviews.total}`}
          tone={goal(s.reviews.rate, REVIEW_TARGET)}
          hint={`${formatRate(s.reviews.rate)} des avis possibles · ${reviewsMissing ? `${TARGET_REVIEWS} · manque ${reviewsMissing} avis` : `${TARGET_REVIEWS} atteint`} · note ${stars(s.reviews.averageStars)}`}
        />
      </div>

      {/* Évolution mois par mois : trait = moyenne des mois avec activité */}
      <div className="grid gap-3 md:grid-cols-2">
        <ChartCard title="CA HT par mois" hint={chartHint}>
          <MonthBars points={points((row) => row.revenueHt)} format={euros} tick={euroTick} />
        </ChartCard>
        {admin ? (
          <ChartCard title="Net agence par mois" hint="commission agence − nettoyage">
            <MonthBars points={points((row) => row.agencyNet)} format={euros} tick={euroTick} />
          </ChartCard>
        ) : (
          <ChartCard title="Ma commission par mois" hint="dossiers validés">
            <MonthBars points={points((row) => row.mine)} format={euros} tick={euroTick} />
          </ChartCard>
        )}
        {admin ? (
          <ChartCard title="Résultat HT par mois" hint="net agence − charges − redevance">
            <MonthBars points={points((row) => row.result)} format={euros} tick={euroTick} />
          </ChartCard>
        ) : (
          <ChartCard title="Inter. + MAR HT moyen" hint="par vente">
            <MonthBars points={points((row) => row.interRoadAvg)} format={euros} tick={euroTick} />
          </ChartCard>
        )}
        <ChartCard title="Ventes par mois" hint="nombre de véhicules">
          <MonthBars points={points((row) => row.count)} format={(value) => plural(value, 'vente')} tick={countTick} />
        </ChartCard>
      </div>

      {admin && (
        <section className={cardCls}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold tracking-tight">Seuil de rentabilité HT</h2>
            <p className="text-sm text-muted">
              Seuil : <strong className="text-ink">{euros(threshold)}</strong> de net agence à dégager sur la période ({euros(chargesTotal)} de charges{cc.agency > 0 ? ` dont ${euros(cc.agency)} de call center` : ''} + {euros(royalty)} de redevance, 7 % du CA TTC en HT).
            </p>
          </div>
          <div className="mt-4 h-3 overflow-hidden rounded-full bg-paper">
            <div className={`h-full rounded-full transition-all ${profitable ? 'bg-emerald-500' : 'bg-accent'}`} style={{ width: `${coverage}%` }} />
          </div>
          <div className="mt-2 flex flex-wrap justify-between gap-2 text-sm">
            <span>
              Net agence : <Money value={s.agencyNet} strong />
            </span>
            <span className={profitable ? 'text-emerald-700' : 'text-red-700'}>{profitable ? `Rentable, +${euros(result)}` : `Il manque ${euros(-result)}`}</span>
          </div>
          {chargesTotal === 0 && (
            <p className="mt-3 text-sm text-muted">
              Aucune charge saisie sur la période.{' '}
              <Link href={agencyHref(base, 'charges')} className="font-medium text-ink underline-offset-2 hover:underline">
                Ajouter les charges fixes
              </Link>
              .
            </p>
          )}
        </section>
      )}

      {team && (
        <section className={cardCls}>
          <h2 className="text-lg font-semibold tracking-tight">Leads et plaquettes</h2>
          <p className="text-xs text-muted">{label} · leads reçus sur le tableau des leads (date de réception) et plaquettes PDF produites (date de demande).</p>
          <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Kpi label="Leads reçus" value={String(agencyActivity.leads)} hint={unassignedLeads ? `${unassignedLeads} sans commercial` : 'tous affectés'} />
            <Kpi label="Traités" value={String(agencyActivity.handled)} hint={`${agencyActivity.pending} à traiter`} tone={agencyActivity.pending ? 'bad' : 'default'} />
            <Kpi label="RDV pris" value={String(agencyActivity.rdv)} hint={`${agencyActivity.noRdv} non RDV · ${agencyActivity.callback} à rappeler`} tone={agencyActivity.rdv ? 'good' : 'default'} />
            <Kpi label="Sans réponse" value={String(agencyActivity.noAnswer)} hint="ne répond pas" />
            <Kpi label="Taux de réponse" value={formatRate(answerRate(agencyActivity))} hint="réponses / leads traités" />
            <Kpi label="Plaquettes éditées" value={String(agencyActivity.plaquettes)} hint={agencyActivity.plaquettesPending ? `${agencyActivity.plaquettesPending} en cours ou en erreur` : 'PDF prêts'} tone="accent" />
            <Kpi label="Plaquettes envoyées" value={String(agencyActivity.plaquettesSent)} hint={agencyActivity.plaquettesSentTrial ? `par e-mail · dont ${agencyActivity.plaquettesSentTrial} à l’essai` : 'par e-mail aux contacts Leboncoin'} tone={agencyActivity.plaquettesSent ? 'good' : 'default'} />
          </div>
        </section>
      )}

      <ReviewRequestsCard sales={sales} users={byId} bounds={bounds} label={label} team={team} />

      {team && (
        <section className={cardCls}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold tracking-tight">Classement des commerciaux</h2>
              <p className="text-xs text-muted">{label} · brouillons exclus · une vente scindée compte pour celui qui l&apos;a saisie, la commission est partagée.</p>
            </div>
            <div className="inline-flex overflow-hidden rounded-full border border-line bg-white text-xs">
              {RANK_KEYS.filter((item) => admin || item.key !== 'agencyNet').map((item) => (
                <button key={item.key} type="button" onClick={() => setRankBy(item.key)} className={`px-3 py-1.5 transition-colors ${rankBy === item.key ? 'bg-ink text-white' : 'text-graphite hover:bg-paper'}`}>
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          {ranking.length === 0 ? (
            <p className="mt-3 text-sm text-muted">Aucun commercial actif.</p>
          ) : (
            <ol className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {ranking.map((row) => {
                const podium = row.rank <= 3 && row.count > 0
                const medal = row.rank === 1 ? 'bg-amber-400 text-ink' : row.rank === 2 ? 'bg-slate-300 text-ink' : row.rank === 3 ? 'bg-orange-300 text-ink' : 'bg-paper text-graphite'
                const headline =
                  rankBy === 'count'
                    ? plural(row.count, 'vente')
                    : rankBy === 'reviews'
                      ? `${row.reviews.count} / ${row.reviews.total} avis`
                      : rankBy === 'interHtAvg'
                        ? `${euros(row.interHtAvg)} / vente`
                        : rankBy === 'leadsHandled'
                          ? `${row.activity.handled} / ${plural(row.activity.leads, 'lead')}`
                          : rankBy === 'leadsRdv'
                            ? plural(row.activity.rdv, 'RDV')
                            : rankBy === 'plaquettes'
                              ? plural(row.activity.plaquettes, 'plaquette')
                              : euros(row.metric)
                return (
                  <li key={row.id} className={`flex gap-4 rounded-2xl border p-4 ${podium ? 'border-ink/20 bg-white' : 'border-line bg-paper/60'}`}>
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${medal}`}>{row.rank}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="truncate font-semibold">{row.name}</p>
                        <p className="shrink-0 text-sm font-semibold text-accent-ink">{headline}</p>
                      </div>
                      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-graphite sm:grid-cols-3">
                        <div><dt className="text-muted">Ventes</dt><dd className="font-medium text-ink">{row.count}</dd></div>
                        <div><dt className="text-muted">CA HT</dt><dd className="font-medium text-ink">{euros(row.revenueHt)}</dd></div>
                        {admin && <div><dt className="text-muted">Net agence</dt><dd className="font-medium text-ink">{euros(row.agencyNet)}</dd></div>}
                        <div><dt className="text-muted">Inter. HT moy.</dt><dd className="font-medium text-ink">{row.count ? euros(row.interHtAvg) : '—'}</dd></div>
                        <div><dt className="text-muted">Garanties</dt><dd className={`font-medium ${row.count ? goalCls(row.warrantyRatio, WARRANTY_TARGET) : 'text-ink'}`}>{row.count ? `${row.warranties} · ${pct(row.warrantyRatio)}` : '—'}</dd></div>
                        <div><dt className="text-muted">Avis Google</dt><dd className={`font-medium ${goalCls(row.reviews.rate, REVIEW_TARGET) || 'text-ink'}`}>{row.reviews.total ? `${row.reviews.count} / ${row.reviews.total} · ${formatRate(row.reviews.rate)} · ${stars(row.reviews.averageStars)}` : '—'}</dd></div>
                        <div><dt className="text-muted">Leads traités</dt><dd className="font-medium text-ink">{row.activity.leads ? `${row.activity.handled} / ${row.activity.leads}${row.activity.pending ? ` · ${row.activity.pending} à traiter` : ''}` : '—'}</dd></div>
                        <div><dt className="text-muted">Réponses</dt><dd className="font-medium text-ink">{row.activity.handled ? `${row.activity.rdv} RDV · ${row.activity.noRdv} non · ${row.activity.callback} à rappeler` : '—'}</dd></div>
                        <div><dt className="text-muted">Sans réponse</dt><dd className="font-medium text-ink">{row.activity.handled ? `${row.activity.noAnswer} · taux de réponse ${formatRate(answerRate(row.activity))}` : '—'}</dd></div>
                        <div><dt className="text-muted">Plaquettes</dt><dd className="font-medium text-ink">{row.activity.plaquettes || row.activity.plaquettesPending ? `${row.activity.plaquettes}${row.activity.plaquettesPending ? ` · ${row.activity.plaquettesPending} en cours` : ''}` : '—'}</dd></div>
                      </dl>
                    </div>
                  </li>
                )
              })}
            </ol>
          )}
        </section>
      )}

      {team && (
        <section className={cardCls}>
          <h2 className="text-lg font-semibold tracking-tight">Par commercial</h2>
          {perSeller.length === 0 ? (
            <p className="mt-3 text-sm text-muted">Aucune vente sur la période.</p>
          ) : (
            <div className="-mx-5 mt-2 overflow-x-auto px-5">
              <table className="w-full min-w-[1400px] text-[13px]">
                <thead>
                  <tr className="border-b border-line">
                    <th className={thCls}>Commercial</th>
                    <th className={thRight}>Ventes</th>
                    <th className={thRight}>CA TTC</th>
                    <th className={thRight}>CA HT</th>
                    <th className={thRight}>Inter. + MAR HT</th>
                    <th className={thRight}>Moy. / vente</th>
                    <th className={thRight}>Inter. HT moy.</th>
                    <th className={thRight}>Garanties</th>
                    <th className={thRight}>Ratio</th>
                    <th className={thRight}>Garantie moy.</th>
                    <th className={thRight} title="Avis Google obtenus sur deux possibles par vente, note moyenne">Avis</th>
                    <th className={thRight}>Commission</th>
                    {admin && <th className={thRight}>Net agence</th>}
                    <th className={thRight} title="Leads traités / reçus">Leads</th>
                    <th className={thRight} title="RDV pris · non RDV · à rappeler">Réponses</th>
                    <th className={thRight} title="Ne répond pas">Sans rép.</th>
                    <th className={thRight} title="Plaquettes PDF produites">Plaq.</th>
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
                      <td className={tdRight}><Money value={row.interHtAvg} /></td>
                      <td className={tdRight}>{row.warranties}</td>
                      <td className={`${tdRight} ${row.count ? goalCls(row.warrantyRatio, WARRANTY_TARGET) : ''}`}>{pct(row.warrantyRatio)}</td>
                      <td className={tdRight}><Money value={row.warrantyAvg} /></td>
                      <td className={`${tdRight} whitespace-nowrap ${goalCls(row.reviews.rate, REVIEW_TARGET)}`}>{row.reviews.total ? `${row.reviews.count}/${row.reviews.total} · ${stars(row.reviews.averageStars)}` : '—'}</td>
                      <td className={tdRight}><Money value={row.commission} /></td>
                      {admin && <td className={`${tdRight} text-accent-ink`}><Money value={row.agencyNet} strong /></td>}
                      <td className={`${tdRight} whitespace-nowrap`}>{row.activity.leads ? `${row.activity.handled}/${row.activity.leads}` : '—'}</td>
                      <td className={`${tdRight} whitespace-nowrap`}>{row.activity.handled ? `${row.activity.rdv} · ${row.activity.noRdv} · ${row.activity.callback}` : '—'}</td>
                      <td className={tdRight}>{row.activity.handled ? row.activity.noAnswer : '—'}</td>
                      <td className={tdRight}>{row.activity.plaquettes || '—'}</td>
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
                    <td className={tdRight}><Money value={s.interHtAvg} /></td>
                    <td className={tdRight}>{s.warranties}</td>
                    <td className={`${tdRight} ${s.count ? goalCls(s.warrantyRatio, WARRANTY_TARGET) : ''}`}>{pct(s.warrantyRatio)}</td>
                    <td className={tdRight}><Money value={s.warrantyAvg} /></td>
                    <td className={`${tdRight} whitespace-nowrap ${goalCls(s.reviews.rate, REVIEW_TARGET)}`}>{s.reviews.total ? `${s.reviews.count}/${s.reviews.total} · ${stars(s.reviews.averageStars)}` : '—'}</td>
                    <td className={tdRight}><Money value={s.agentCommission} /></td>
                    {admin && <td className={`${tdRight} text-accent-ink`}><Money value={s.agencyNet} /></td>}
                    <td className={`${tdRight} whitespace-nowrap`}>{agencyActivity.leads ? `${agencyActivity.handled}/${agencyActivity.leads}` : '—'}</td>
                    <td className={`${tdRight} whitespace-nowrap`}>{agencyActivity.handled ? `${agencyActivity.rdv} · ${agencyActivity.noRdv} · ${agencyActivity.callback}` : '—'}</td>
                    <td className={tdRight}>{agencyActivity.handled ? agencyActivity.noAnswer : '—'}</td>
                    <td className={tdRight}>{agencyActivity.plaquettes || '—'}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </section>
      )}

      <section className={cardCls}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold tracking-tight">Mois par mois</h2>
          <p className="text-xs text-muted">Cliquer sur un mois le sélectionne.</p>
        </div>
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
                    <th className={thRight} title="Charges saisies + part agence du call center (60 % des RDV)">Charges HT</th>
                    <th className={thRight}>Redevance</th>
                    <th className={thRight}>Résultat HT</th>
                  </>
                ) : (
                  <>
                    <th className={thRight}>Ma commission</th>
                    <th className={thRight} title="40 % des RDV call center du mois, déduits de la facture">Call center</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {history.map((row) => (
                <tr
                  key={row.key}
                  className={`cursor-pointer border-b border-line/70 last:border-0 hover:bg-paper/60 ${covered.includes(row.key) ? 'bg-accent-soft/60' : ''}`}
                  onClick={() => {
                    setPeriod({ kind: 'month', month: row.key })
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  }}
                >
                  <td className={`${tdCls} font-medium`}>{monthLabel(row.key)}</td>
                  <td className={tdRight}>{row.count}</td>
                  <td className={tdRight}><Money value={row.totalTtc} /></td>
                  <td className={tdRight}><Money value={row.revenueHt} /></td>
                  <td className={tdRight}><Money value={row.interRoadHt} /></td>
                  <td className={tdRight}><Money value={row.interRoadAvg} /></td>
                  <td className={tdRight}>{row.warranties}</td>
                  <td className={`${tdRight} ${row.count ? goalCls(row.warrantyRatio, WARRANTY_TARGET) : ''}`}>{pct(row.warrantyRatio)}</td>
                  {admin ? (
                    <>
                      <td className={tdRight}><Money value={row.agentCommission} /></td>
                      <td className={tdRight}><Money value={row.agencyNet} /></td>
                      <td className={tdRight}><Money value={row.chargesHt} /></td>
                      <td className={tdRight}><Money value={row.royaltyMonth} /></td>
                      <td className={`${tdRight} font-semibold ${row.result >= 0 ? 'text-emerald-700' : 'text-red-700'}`}><Money value={row.result} /></td>
                    </>
                  ) : (
                    <>
                      <td className={`${tdRight} font-semibold text-accent-ink`}>
                        <Money value={row.mine} />
                        {row.pending > 0 && <span className="ml-1 text-xs font-normal text-muted">({row.pending} à valider)</span>}
                      </td>
                      <td className={tdRight}>
                        {row.ccCount > 0 ? <>− <Money value={row.ccAgent} /> <span className="text-xs text-muted">({row.ccCount} RDV)</span></> : '—'}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={cardCls}>
        <h2 className="text-lg font-semibold tracking-tight">Véhicules vendus · {label.charAt(0).toLowerCase() + label.slice(1)}</h2>
        <SalesTable sales={periodSales} mode={admin ? 'admin' : team ? 'referent' : 'commercial'} users={byId} userId={user.id} documents={bySale} onEdit={(sale) => setModal(sale)} onReview={setReviewing} onInvoiced={admin ? (sale) => setAllSales((list) => list.map((item) => (item.id === sale.id ? sale : item))) : undefined} onPreview={docs.setPreview} emptyText="Aucune vente sur cette période." />
        {reviewing && (
          <ReviewModal
            sale={reviewing}
            onSaved={(sale) => {
              setAllSales((list) => list.map((item) => (item.id === sale.id ? sale : item)))
              setReviewing(null)
            }}
            onUpdated={(sale) => {
              setAllSales((list) => list.map((item) => (item.id === sale.id ? sale : item)))
              setReviewing(sale)
            }}
            onClose={() => setReviewing(null)}
          />
        )}
      </section>

      {modal !== 'closed' && (
        <SaleModal
          editing={modal === 'new' ? null : modal}
          user={user}
          users={users}
          docs={docs}
          onSaved={(sale) => {
            setAllSales((list) => (list.some((item) => item.id === sale.id) ? list.map((item) => (item.id === sale.id ? sale : item)) : [sale, ...list]))
            setModal('closed')
          }}
          onClose={() => setModal('closed')}
        />
      )}

      {docs.preview && (
        <DocumentPreview
          doc={docs.preview}
          history={docs.previewHistory}
          current={docs.previewCurrent}
          uploaderName={(doc) => (doc.uploaded_by ? byId.get(doc.uploaded_by)?.first_name ?? '' : '')}
          onOpen={docs.setPreview}
          onClose={() => docs.setPreview(null)}
        />
      )}
    </div>
  )
}
