'use client'

import Link from 'next/link'
import { Fragment, useMemo, useState } from 'react'
import {
  type AgencyAppointment,
  type AgencySale,
  type AgencyUser,
  REVIEW_PARTIES,
  REVIEW_PARTY_LABEL,
  REVIEW_TARGET,
  WARRANTY_TARGET,
  type RatioStat,
  buyerName,
  eplaqueStat,
  formatDay,
  formatRate,
  mandateStat,
  reviewCount,
  reviewOf,
  reviewStat,
  warrantyStat,
  seesTeam,
} from '@/lib/agency'
import { type Period, currentMonthPeriod, inPeriod, periodBounds, periodLabel } from '@/lib/agency-period'
import { agencyHref } from '@/lib/agency-path'
import { PeriodPicker } from './period-picker'
import { ReviewModal, Stars } from './review-modal'
import { IconChevron, cardCls, linkBtn, tdCls, tdRight, thCls, thRight } from './ui'
import { monthOptions } from './use-documents'

const rate = (stat: RatioStat) => formatRate(stat.rate)
const frac = (stat: RatioStat) => `${stat.count} / ${stat.total}`

/** Jauge d'un taux : barre fine, repère d'objectif si fourni. */
function Gauge({ label, stat, target, hint, accent = false }: { label: string; stat: RatioStat; target?: number; hint: string; accent?: boolean }) {
  const value = stat.rate ?? 0
  const reached = target !== undefined && stat.rate !== null && stat.rate >= target
  const tone = target === undefined ? (accent ? 'text-accent-ink' : 'text-ink') : stat.rate === null ? 'text-ink' : reached ? 'text-emerald-700' : 'text-red-700'
  const bar = target === undefined ? 'bg-ink' : stat.rate === null ? 'bg-line' : reached ? 'bg-emerald-600' : 'bg-red-500'
  return (
    <div className="rounded-2xl border border-line bg-card px-5 py-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
      <div className="mt-1 flex items-baseline justify-between gap-3">
        <p className={`text-3xl font-semibold tracking-tight ${tone}`}>{rate(stat)}</p>
        <p className="text-sm text-muted">{frac(stat)}</p>
      </div>
      <div className="relative mt-3 h-1.5 w-full overflow-hidden rounded-full bg-paper">
        <div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.min(100, Math.round(value * 100))}%` }} />
        {target !== undefined && <div className="absolute inset-y-0 w-0.5 bg-ink" style={{ left: `${target * 100}%` }} title={`Objectif ${Math.round(target * 100)} %`} />}
      </div>
      <p className="mt-2 text-xs text-muted">{hint}</p>
    </div>
  )
}

type Row = { user: AgencyUser; sales: AgencySale[]; rdvs: AgencyAppointment[] }

/**
 * Onglet « Objectifs » : trois taux par commercial sur la période choisie —
 * entrées en mandat depuis le call center, garanties vendues, avis Google
 * (objectif : la moitié des deux avis possibles par vente). Le commercial voit
 * les siens et la liste des avis à récolter ; l'admin a le récapitulatif par
 * commercial et le détail d'un clic.
 */
export function ObjectivesView({ user, users, initialSales, appointments, base }: { user: AgencyUser; users: AgencyUser[]; initialSales: AgencySale[]; appointments: AgencyAppointment[]; base: string }) {
  // Vue d'équipe pour l'administrateur et le référent ; seul l'administrateur saisit les avis des autres.
  const admin = seesTeam(user)
  const canEditAll = user.role === 'admin'
  const [sales, setSales] = useState(initialSales)
  const [period, setPeriod] = useState<Period>(currentMonthPeriod)
  const [reviewing, setReviewing] = useState<AgencySale | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [showDone, setShowDone] = useState(false)

  const bounds = periodBounds(period)
  const months = useMemo(() => monthOptions(sales), [sales])
  const byId = useMemo(() => new Map(users.map((item) => [item.id, item])), [users])
  // Ventes comptées (pas de brouillon) et RDV de la période.
  const periodSales = useMemo(() => sales.filter((sale) => !sale.draft && inPeriod(sale, bounds)), [sales, bounds])
  const periodRdvs = useMemo(() => appointments.filter((item) => inPeriod({ sold_at: item.scheduled_at.slice(0, 10) }, bounds)), [appointments, bounds])

  const rows = useMemo<Row[]>(() => {
    const sellers = admin ? users.filter((item) => item.role !== 'admin' || periodSales.some((sale) => sale.seller_id === item.id)) : [user]
    return sellers
      .map((seller) => ({ user: seller, sales: periodSales.filter((sale) => sale.seller_id === seller.id), rdvs: periodRdvs.filter((item) => item.seller_id === seller.id) }))
      .filter((row) => admin ? row.user.active || row.sales.length > 0 || row.rdvs.length > 0 : true)
  }, [admin, users, user, periodSales, periodRdvs])

  const mine = admin ? null : rows[0]
  const stats = (row: Pick<Row, 'sales' | 'rdvs'>) => ({ mandate: mandateStat(row.rdvs), warranty: warrantyStat(row.sales), reviews: reviewStat(row.sales), eplaque: eplaqueStat(row.sales) })
  const total = stats({ sales: periodSales, rdvs: periodRdvs })
  const ms = mine ? stats(mine) : null

  const upsert = (sale: AgencySale) => {
    setSales((list) => list.map((item) => (item.id === sale.id ? sale : item)))
    setReviewing(null)
  }

  const toCollect = (list: AgencySale[]) => list.filter((sale) => reviewCount(sale) < 2)

  function SaleRows({ list }: { list: AgencySale[] }) {
    return (
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-line">
            <th className={thCls}>Date</th>
            <th className={thCls}>Véhicule</th>
            <th className={thCls}>Garantie</th>
            <th className={thCls}>Eplaque</th>
            {REVIEW_PARTIES.map((party) => (
              <th key={party} className={thCls}>
                Avis {REVIEW_PARTY_LABEL[party].toLowerCase()}
              </th>
            ))}
            <th className={thCls} />
          </tr>
        </thead>
        <tbody>
          {list.map((sale) => {
            const editable = canEditAll || sale.seller_id === user.id
            return (
              <tr key={sale.id} className="border-b border-line/70 last:border-0">
                <td className={`${tdCls} whitespace-nowrap`}>{formatDay(sale.sold_at)}</td>
                <td className={`${tdCls} max-w-64`}>
                  <span className="block truncate font-medium" title={sale.vehicle}>{sale.vehicle}</span>
                  <span className="block truncate text-xs text-muted">{[sale.vendor_name && `V. ${sale.vendor_name}`, buyerName(sale) && `A. ${buyerName(sale)}`].filter(Boolean).join(' · ')}</span>
                </td>
                <td className={tdCls}>{Number(sale.warranty_extension) > 0 ? <span className="text-emerald-700">Oui</span> : <span className="text-muted">Non</span>}</td>
                <td className={`${tdCls} whitespace-nowrap`}>{sale.eplaque ? <span className={sale.eplaque_done_at ? 'text-muted' : 'text-amber-800'}>{sale.eplaque_ref ? `n° ${sale.eplaque_ref}` : 'sans n°'} · {sale.eplaque_done_at ? 'terminé' : 'en cours'}</span> : <span className="text-muted">—</span>}</td>
                {REVIEW_PARTIES.map((party) => {
                  const review = reviewOf(sale, party)
                  return (
                    <td key={party} className={`${tdCls} max-w-56`}>
                      {review ? (
                        <span className="flex flex-col">
                          <Stars value={review.stars} />
                          {review.text && (
                            <span className="truncate text-xs text-muted" title={review.text}>
                              {review.text}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-xs text-muted">à demander</span>
                      )}
                    </td>
                  )
                })}
                <td className={tdRight}>
                  {editable && (
                    <button type="button" onClick={() => setReviewing(sale)} className={linkBtn}>
                      {reviewCount(sale) ? 'Modifier' : 'Saisir l’avis'}
                    </button>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{admin ? 'Objectifs de l’équipe' : 'Mes objectifs'} · {periodLabel(period)}</h1>
          <p className="text-sm text-muted">
            Agence de Montluçon · entrées en mandat depuis le call center, garanties vendues (objectif {Math.round(WARRANTY_TARGET * 100)} % des ventes), avis Google (objectif {Math.round(REVIEW_TARGET * 100)} % des deux avis possibles par vente), dossiers Eplaque.
          </p>
        </div>
      </div>

      <PeriodPicker value={period} months={months} onChange={setPeriod} />

      {mine && ms && (
        <>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <Gauge label="Entrées en mandat" stat={ms.mandate} hint={`${ms.mandate.count} mandat${ms.mandate.count > 1 ? 's' : ''} sur ${ms.mandate.total} RDV call center avec réponse${ms.mandate.pending ? ` · ${ms.mandate.pending} sans réponse` : ''}`} />
            <Gauge label="Garanties vendues" stat={ms.warranty} target={WARRANTY_TARGET} hint={`${ms.warranty.count} vente${ms.warranty.count > 1 ? 's' : ''} avec garantie sur ${ms.warranty.total} · objectif ${ms.warranty.target}`} />
            <Gauge
              label="Avis Google"
              stat={ms.reviews}
              target={REVIEW_TARGET}
              hint={`${ms.reviews.count} avis obtenu${ms.reviews.count > 1 ? 's' : ''} sur ${ms.reviews.total} possibles · objectif ${ms.reviews.target}${ms.reviews.averageStars !== null ? ` · moyenne ${ms.reviews.averageStars.toFixed(1)} ★` : ''}`}
            />
            <Gauge label="Dossiers Eplaque" stat={ms.eplaque} hint={`${ms.eplaque.count} dossier${ms.eplaque.count > 1 ? 's' : ''} sur ${ms.eplaque.total} vente${ms.eplaque.total > 1 ? 's' : ''}${ms.eplaque.open ? ` · ${ms.eplaque.open} en cours` : ''}${ms.eplaque.done ? ` · ${ms.eplaque.done} terminé${ms.eplaque.done > 1 ? 's' : ''}` : ''}`} />
          </div>

          <section className={cardCls}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold tracking-tight">Avis à récolter</h2>
              <div className="flex items-center gap-3 text-xs text-muted">
                <label className="inline-flex items-center gap-1.5">
                  <input type="checkbox" checked={showDone} onChange={(event) => setShowDone(event.target.checked)} /> Voir aussi les ventes complètes
                </label>
                <Link href={agencyHref(base, 'ventes')} className={linkBtn}>
                  Ventes
                </Link>
              </div>
            </div>
            <p className="mt-1 text-sm text-muted">Quand un avis arrive sur Google, saisissez les étoiles et recopiez le commentaire. Vous pouvez aussi le faire depuis la colonne Avis de l&apos;onglet Ventes.</p>
            <div className="-mx-5 mt-3 overflow-x-auto px-5">
              {(showDone ? mine.sales : toCollect(mine.sales)).length === 0 ? (
                <p className="text-sm text-muted">{mine.sales.length === 0 ? 'Aucune vente sur cette période.' : 'Tous les avis possibles sont saisis sur cette période.'}</p>
              ) : (
                <SaleRows list={showDone ? mine.sales : toCollect(mine.sales)} />
              )}
            </div>
          </section>
        </>
      )}

      {admin && (
        <>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <Gauge label="Entrées en mandat · agence" stat={total.mandate} hint={`${total.mandate.count} mandats sur ${total.mandate.total} RDV call center avec réponse${total.mandate.pending ? ` · ${total.mandate.pending} sans réponse` : ''}`} />
            <Gauge label="Garanties vendues · agence" stat={total.warranty} target={WARRANTY_TARGET} hint={`${total.warranty.count} ventes avec garantie sur ${total.warranty.total} · objectif ${total.warranty.target}`} />
            <Gauge label="Avis Google · agence" stat={total.reviews} target={REVIEW_TARGET} hint={`${total.reviews.count} avis sur ${total.reviews.total} possibles · objectif ${total.reviews.target}${total.reviews.averageStars !== null ? ` · moyenne ${total.reviews.averageStars.toFixed(1)} ★` : ''}`} />
            <Gauge label="Dossiers Eplaque · agence" stat={total.eplaque} hint={`${total.eplaque.count} dossier${total.eplaque.count > 1 ? 's' : ''} sur ${total.eplaque.total} vente${total.eplaque.total > 1 ? 's' : ''}${total.eplaque.open ? ` · ${total.eplaque.open} en cours` : ''}${total.eplaque.done ? ` · ${total.eplaque.done} terminé${total.eplaque.done > 1 ? 's' : ''}` : ''}`} />
          </div>

          <section className={cardCls}>
            <h2 className="text-lg font-semibold tracking-tight">Par commercial</h2>
            <p className="mt-1 text-sm text-muted">Cliquez sur un commercial pour voir ses ventes, garanties et avis sur la période. Garanties et avis en vert quand l&apos;objectif est atteint, en rouge sinon.</p>
            <div className="-mx-5 mt-3 overflow-x-auto px-5">
              <table className="w-full min-w-[900px] text-[13px]">
                <thead>
                  <tr className="border-b border-line">
                    <th className={thCls}>Commercial</th>
                    <th className={thRight}>Ventes</th>
                    <th className={thRight} title="RDV call center avec réponse (oui ou non)">RDV</th>
                    <th className={thRight}>Entrés mandat</th>
                    <th className={thRight}>Garanties</th>
                    <th className={thRight} title="Avis obtenus sur deux par vente">Avis Google</th>
                    <th className={thRight}>Objectif avis</th>
                    <th className={thRight} title="Ventes avec carte grise via Eplaque (en cours / terminés)">Eplaque</th>
                    <th className={thCls} />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const s = stats(row)
                    const reached = s.reviews.rate !== null && s.reviews.rate >= REVIEW_TARGET
                    const warrantyReached = s.warranty.rate !== null && s.warranty.rate >= WARRANTY_TARGET
                    const isOpen = open === row.user.id
                    return (
                      <Fragment key={row.user.id}>
                        <tr className="cursor-pointer border-b border-line/70 hover:bg-paper/60" onClick={() => setOpen(isOpen ? null : row.user.id)}>
                          <td className={`${tdCls} font-medium`}>
                            {row.user.first_name}
                            {!row.user.active && <span className="ml-1 text-xs font-normal text-muted">(inactif)</span>}
                          </td>
                          <td className={tdRight}>{row.sales.length}</td>
                          <td className={tdRight}>{s.mandate.total}{s.mandate.pending ? <span className="text-xs text-muted"> +{s.mandate.pending}</span> : null}</td>
                          <td className={tdRight}>
                            {rate(s.mandate)} <span className="text-xs text-muted">{frac(s.mandate)}</span>
                          </td>
                          <td className={`${tdRight} ${s.warranty.rate === null ? '' : warrantyReached ? 'text-emerald-700' : 'text-red-700'}`}>
                            {rate(s.warranty)} <span className="text-xs text-muted">{frac(s.warranty)}</span>
                          </td>
                          <td className={`${tdRight} ${s.reviews.rate === null ? '' : reached ? 'text-emerald-700' : 'text-red-700'}`}>
                            {rate(s.reviews)} <span className="text-xs text-muted">{frac(s.reviews)}</span>
                          </td>
                          <td className={`${tdRight} text-muted`}>{s.reviews.total ? `${s.reviews.target} avis` : '—'}</td>
                          <td className={tdRight}>
                            {rate(s.eplaque)} <span className="text-xs text-muted">{s.eplaque.count ? `${s.eplaque.open} en cours · ${s.eplaque.done} terminé${s.eplaque.done > 1 ? 's' : ''}` : frac(s.eplaque)}</span>
                          </td>
                          <td className={`${tdRight} text-muted`}>
                            <IconChevron direction={isOpen ? 'up' : 'down'} className="inline h-4 w-4" />
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="border-b border-line/70 bg-paper/40">
                            <td colSpan={9} className="px-2.5 py-3">
                              {row.sales.length === 0 ? <p className="text-sm text-muted">Aucune vente sur cette période.</p> : <SaleRows list={row.sales} />}
                              {row.rdvs.length > 0 && (
                                <p className="mt-3 text-xs text-muted">
                                  RDV call center : {row.rdvs.length} · entrés mandat {row.rdvs.filter((item) => item.mandate === true).length} · sans mandat {row.rdvs.filter((item) => item.mandate === false).length}
                                  {s.mandate.pending ? ` · sans réponse ${s.mandate.pending}` : ''} ·{' '}
                                  <Link href={agencyHref(base, 'prospection')} className={linkBtn}>
                                    Retour call center
                                  </Link>
                                </p>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-line font-semibold">
                    <td className={tdCls}>Agence</td>
                    <td className={tdRight}>{periodSales.length}</td>
                    <td className={tdRight}>{total.mandate.total}</td>
                    <td className={tdRight}>{rate(total.mandate)}</td>
                    <td className={tdRight}>{rate(total.warranty)}</td>
                    <td className={tdRight}>{rate(total.reviews)}</td>
                    <td className={`${tdRight} text-muted`}>{total.reviews.total ? `${total.reviews.target} avis` : '—'}</td>
                    <td className={tdRight}>{rate(total.eplaque)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        </>
      )}

      {reviewing && (
        <ReviewModal
          sale={reviewing}
          onSaved={upsert}
          onUpdated={(sale) => {
            setSales((list) => list.map((item) => (item.id === sale.id ? sale : item)))
            setReviewing(sale)
          }}
          onClose={() => setReviewing(null)}
        />
      )}
    </div>
  )
}
