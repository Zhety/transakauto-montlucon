'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { addMonths, currentMonthKey, formatRate, monthRange } from '@/lib/agency'
import { type Period, currentMonthPeriod, periodBounds, periodLabel } from '@/lib/agency-period'
import { RANKING_KEYS, type RankingFigures, type RankingKey, type RankingResponse, averageHt, rankBy, rankingValue, sumFigures } from '@/lib/ranking'
import { PeriodPicker } from './period-picker'
import { Money, cardCls, tdCls, tdRight, thCls, thRight } from './ui'

/** Mois proposés dans le choix de période. */
const MONTHS_BACK = 35

const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`
const rate = (num: number, den: number) => (den > 0 ? num / den : null)
const stars = (row: RankingFigures) => (row.starsCount ? `★ ${(row.starsSum / row.starsCount).toFixed(1).replace('.', ',')}` : null)

const warrantyCell = (row: RankingFigures) => (row.sales ? `${row.warranties} · ${formatRate(rate(row.warranties, row.sales))}` : '—')
const reviewCell = (row: RankingFigures) => (row.reviewsPossible ? [`${row.reviews}/${row.reviewsPossible}`, stars(row)].filter(Boolean).join(' · ') : '—')
const mandateCell = (row: RankingFigures) => (row.mandatesDecided ? `${row.mandates}/${row.mandatesDecided}` : '—')
const leadCell = (row: RankingFigures) => (row.leads ? `${row.leadsHandled}/${row.leads}` : '—')
const averageCell = (row: RankingFigures) => (row.sales ? <Money value={averageHt(row)} /> : '—')

/** Le chiffre mis en avant pour le critère choisi. */
function headline(row: RankingFigures, key: RankingKey): React.ReactNode {
  if (key === 'revenueHt') return <Money value={row.revenueHt} />
  if (key === 'averageHt') return <Money value={averageHt(row)} />
  if (key === 'sales') return plural(row.sales, 'vente')
  if (key === 'warranties') return plural(row.warranties, 'garantie')
  if (key === 'reviews') return `${row.reviews} avis`
  if (key === 'mandates') return plural(row.mandates, 'mandat')
  if (key === 'leadsHandled') return plural(row.leadsHandled, 'lead traité').replace('lead traités', 'leads traités')
  if (key === 'leadsRdv') return `${row.leadsRdv} RDV`
  return plural(row.plaquettes, 'plaquette')
}

const medal = (rank: number, scored: boolean) =>
  !scored ? 'bg-paper text-graphite' : rank === 1 ? 'bg-amber-400 text-ink' : rank === 2 ? 'bg-slate-300 text-ink' : rank === 3 ? 'bg-orange-300 text-ink' : 'bg-paper text-graphite'

const chip = 'rounded-full border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer'
const chipOn = `${chip} border-ink bg-ink text-white`
const chipOff = `${chip} border-line bg-white text-graphite hover:border-ink hover:text-ink`
const agencyTag = (index: number) => `inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${index === 0 ? 'bg-ink text-white' : 'border border-line bg-white text-graphite'}`

/**
 * Onglet « Classement », ouvert à toute l'équipe : les agences côte à côte, puis
 * tous les commerciaux classés sur le critère choisi (ventes, chiffre d'affaires,
 * marge HT moyenne par vente, garanties, avis, mandats, leads, plaquettes).
 * Chiffres d'activité seulement.
 */
export function RankingView({ userId, endpoint = '/api/agence/classement' }: { userId: string; endpoint?: string }) {
  const [period, setPeriod] = useState<Period>(currentMonthPeriod)
  const [key, setKey] = useState<RankingKey>('revenueHt')
  const [data, setData] = useState<RankingResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const months = useMemo(() => monthRange(addMonths(currentMonthKey(), -MONTHS_BACK), currentMonthKey()), [])
  const bounds = periodBounds(period)

  const load = useCallback(
    async (from: string, to: string, signal: AbortSignal) => {
      setLoading(true)
      setError(null)
      try {
        const response = await fetch(`${endpoint}?from=${from}&to=${to}`, { cache: 'no-store', signal })
        const json = (await response.json().catch(() => ({}))) as RankingResponse & { error?: string }
        if (!response.ok) throw new Error(json.error ?? `Lecture impossible (${response.status})`)
        setData(json)
      } catch (cause) {
        if (signal.aborted) return
        setError(cause instanceof Error ? cause.message : 'Lecture impossible.')
      } finally {
        if (!signal.aborted) setLoading(false)
      }
    },
    [endpoint],
  )

  useEffect(() => {
    const controller = new AbortController()
    void load(bounds.from, bounds.to, controller.signal)
    return () => controller.abort()
  }, [load, bounds.from, bounds.to])

  const agencies = useMemo(() => data?.agencies ?? [], [data])
  const sellers = useMemo(
    () =>
      rankBy(
        agencies.flatMap((agency, index) => agency.sellers.map((seller) => ({ ...seller, uid: `${index}:${seller.id}`, agency: agency.agency, agencyIndex: index, mine: agency.own && seller.id === userId }))),
        key,
      ),
    [agencies, key, userId],
  )
  const total = useMemo(() => sumFigures(agencies.map((agency) => agency.totals)), [agencies])
  /** Meilleure agence sur une colonne (seulement s'il y a de quoi comparer). */
  const best = (pick: (row: RankingFigures) => number) => {
    if (agencies.length < 2) return -1
    const values = agencies.map((agency) => pick(agency.totals))
    const top = Math.max(...values)
    return top > 0 && values.filter((value) => value === top).length === 1 ? values.indexOf(top) : -1
  }
  const lead = (index: number, pick: (row: RankingFigures) => number) => (best(pick) === index ? 'font-semibold text-accent-ink' : '')
  /** Ce que l'agence a produit sans qu'un commercial de la liste en soit l'auteur (direction, compte non relié). */
  const unassigned = agencies
    .map((agency) => ({ agency: agency.agency, plaquettes: agency.totals.plaquettes - agency.sellers.reduce((sum, seller) => sum + seller.plaquettes, 0) }))
    .filter((item) => item.plaquettes > 0)
  const podium = sellers.filter((row) => row.rank <= 3 && rankingValue(row, key) > 0).slice(0, 3)
  const label = RANKING_KEYS.find((item) => item.key === key)?.label ?? ''

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Classement</h1>
        <p className="mt-1 text-sm text-muted">
          {agencies.length > 1 ? 'Les agences et tous leurs commerciaux' : 'Tous les commerciaux'} · {periodLabel(period)} · visible par toute l&apos;équipe
        </p>
      </div>

      <PeriodPicker value={period} months={months} onChange={setPeriod} />

      {error && <p className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {data && data.missing > 0 && (
        <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Les chiffres {data.missing > 1 ? 'de plusieurs agences n’ont' : 'de l’autre agence n’ont'} pas pu être lus pour le moment : le classement ci-dessous est incomplet.
        </p>
      )}
      {!data && loading && <p className="text-sm text-muted">Chargement…</p>}

      {data && (
        <div className={`space-y-5 transition-opacity ${loading ? 'opacity-60' : ''}`}>
          <section className={cardCls}>
            <h2 className="text-lg font-semibold tracking-tight">{agencies.length > 1 ? 'Les agences' : 'L’agence'}</h2>
            <div className="-mx-5 mt-2 overflow-x-auto px-5">
              <table className="w-full min-w-[960px] text-[13px]">
                <thead>
                  <tr className="border-b border-line">
                    <th className={thCls}>Agence</th>
                    <th className={thRight}>Commerciaux</th>
                    <th className={thRight}>Ventes</th>
                    <th className={thRight}>CA HT</th>
                    <th className={thRight} title="Marge HT moyenne par vente : CA HT ÷ ventes">Marge HT moy.</th>
                    <th className={thRight} title="Ventes avec une extension de garantie · part des ventes">Garanties</th>
                    <th className={thRight} title="Avis Google obtenus sur deux possibles par vente · note moyenne">Avis Google</th>
                    <th className={thRight} title="Entrées en mandat sur les rendez-vous call center dont l'issue est connue">Mandats</th>
                    <th className={thRight} title="Leads traités / reçus">Leads traités</th>
                    <th className={thRight}>RDV pris</th>
                    <th className={thRight} title="Plaquettes PDF produites">Plaquettes</th>
                  </tr>
                </thead>
                <tbody>
                  {agencies.map((agency, index) => (
                    <tr key={agency.agency} className="border-b border-line/70 last:border-0">
                      <td className={`${tdCls} font-medium`}>
                        <span className={agencyTag(index)}>{agency.agency}</span>
                      </td>
                      <td className={tdRight}>{agency.sellers.length}</td>
                      <td className={`${tdRight} ${lead(index, (row) => row.sales)}`}>{agency.totals.sales}</td>
                      <td className={`${tdRight} ${lead(index, (row) => row.revenueHt)}`}><Money value={agency.totals.revenueHt} /></td>
                      <td className={`${tdRight} ${lead(index, averageHt)}`}>{averageCell(agency.totals)}</td>
                      <td className={`${tdRight} whitespace-nowrap ${lead(index, (row) => row.warranties)}`}>{warrantyCell(agency.totals)}</td>
                      <td className={`${tdRight} whitespace-nowrap ${lead(index, (row) => row.reviews)}`}>{reviewCell(agency.totals)}</td>
                      <td className={`${tdRight} whitespace-nowrap ${lead(index, (row) => row.mandates)}`}>{mandateCell(agency.totals)}</td>
                      <td className={`${tdRight} whitespace-nowrap ${lead(index, (row) => row.leadsHandled)}`}>{leadCell(agency.totals)}</td>
                      <td className={`${tdRight} ${lead(index, (row) => row.leadsRdv)}`}>{agency.totals.leadsRdv || '—'}</td>
                      <td className={`${tdRight} ${lead(index, (row) => row.plaquettes)}`}>{agency.totals.plaquettes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
                {agencies.length > 1 && (
                  <tfoot>
                    <tr className="border-t border-line font-semibold">
                      <td className={tdCls}>Total</td>
                      <td className={tdRight}>{agencies.reduce((sum, agency) => sum + agency.sellers.length, 0)}</td>
                      <td className={tdRight}>{total.sales}</td>
                      <td className={tdRight}><Money value={total.revenueHt} /></td>
                      <td className={tdRight}>{averageCell(total)}</td>
                      <td className={`${tdRight} whitespace-nowrap`}>{warrantyCell(total)}</td>
                      <td className={`${tdRight} whitespace-nowrap`}>{reviewCell(total)}</td>
                      <td className={`${tdRight} whitespace-nowrap`}>{mandateCell(total)}</td>
                      <td className={`${tdRight} whitespace-nowrap`}>{leadCell(total)}</td>
                      <td className={tdRight}>{total.leadsRdv || '—'}</td>
                      <td className={tdRight}>{total.plaquettes || '—'}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
            {unassigned.length > 0 && (
              <p className="mt-3 text-xs text-muted">
                {unassigned.map((item) => `${item.agency} : dont ${plural(item.plaquettes, 'plaquette')} hors commerciaux (direction ou compte non relié)`).join(' · ')}
              </p>
            )}
          </section>

          <section className={cardCls}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold tracking-tight">Les commerciaux</h2>
                <p className="text-xs text-muted">Classement : {label} · brouillons exclus · une vente scindée compte pour celui qui l&apos;a saisie.</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {RANKING_KEYS.map((item) => (
                  <button key={item.key} type="button" onClick={() => setKey(item.key)} className={key === item.key ? chipOn : chipOff}>
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {sellers.length === 0 ? (
              <p className="mt-3 text-sm text-muted">Aucun commercial actif.</p>
            ) : (
              <>
                {podium.length > 0 && (
                  <ol className="mt-4 grid gap-3 sm:grid-cols-3">
                    {podium.map((row) => (
                      <li key={row.uid} className={`flex items-center gap-3 rounded-2xl border p-4 ${row.mine ? 'border-amber-300 bg-amber-50' : 'border-ink/15 bg-white'}`}>
                        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${medal(row.rank, true)}`}>{row.rank}</span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold">{row.name}</p>
                          <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                            <span className={agencyTag(row.agencyIndex)}>{row.agency}</span>
                            <span className="whitespace-nowrap text-base font-semibold text-accent-ink">{headline(row, key)}</span>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}

                <div className="-mx-5 mt-4 overflow-x-auto px-5">
                  <table className="w-full min-w-[1080px] text-[13px]">
                    <thead>
                      <tr className="border-b border-line">
                        <th className={`${thCls} w-10`}>Rang</th>
                        <th className={thCls}>Commercial</th>
                        <th className={`${thRight} min-[1440px]:hidden`}>{label}</th>
                        <th className={`${thCls} hidden md:table-cell`}>Agence</th>
                        <th className={thRight}>Ventes</th>
                        <th className={thRight}>CA HT</th>
                        <th className={thRight} title="Marge HT moyenne par vente : CA HT ÷ ventes">Marge HT moy.</th>
                        <th className={thRight} title="Ventes avec une extension de garantie · part des ventes">Garanties</th>
                        <th className={thRight} title="Avis Google obtenus sur deux possibles par vente · note moyenne">Avis Google</th>
                        <th className={thRight} title="Entrées en mandat sur les rendez-vous call center dont l'issue est connue">Mandats</th>
                        <th className={thRight} title="Leads traités / reçus">Leads traités</th>
                        <th className={thRight}>RDV pris</th>
                        <th className={thRight} title="Plaquettes PDF produites">Plaquettes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sellers.map((row) => {
                        const on = (column: RankingKey) => (column === key ? 'font-semibold text-ink' : '')
                        return (
                          <tr key={row.uid} className={`border-b border-line/70 last:border-0 ${row.mine ? 'bg-amber-50' : ''}`}>
                            <td className={tdCls}>
                              <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${medal(row.rank, rankingValue(row, key) > 0)}`}>{row.rank}</span>
                            </td>
                            <td className={`${tdCls} whitespace-nowrap font-medium`}>
                              {row.name}
                              {row.mine && <span className="ml-2 rounded-full bg-amber-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-900">vous</span>}
                              <span className="mt-1 block md:hidden"><span className={agencyTag(row.agencyIndex)}>{row.agency}</span></span>
                            </td>
                            <td className={`${tdRight} whitespace-nowrap font-semibold min-[1440px]:hidden ${rankingValue(row, key) > 0 ? 'text-accent-ink' : 'text-muted'}`}>{rankingValue(row, key) > 0 ? headline(row, key) : '—'}</td>
                            <td className={`${tdCls} hidden md:table-cell`}><span className={agencyTag(row.agencyIndex)}>{row.agency}</span></td>
                            <td className={`${tdRight} ${on('sales')}`}>{row.sales}</td>
                            <td className={`${tdRight} ${on('revenueHt')}`}><Money value={row.revenueHt} /></td>
                            <td className={`${tdRight} ${on('averageHt')}`}>{averageCell(row)}</td>
                            <td className={`${tdRight} whitespace-nowrap ${on('warranties')}`}>{warrantyCell(row)}</td>
                            <td className={`${tdRight} whitespace-nowrap ${on('reviews')}`}>{reviewCell(row)}</td>
                            <td className={`${tdRight} whitespace-nowrap ${on('mandates')}`}>{mandateCell(row)}</td>
                            <td className={`${tdRight} whitespace-nowrap ${on('leadsHandled')}`}>{leadCell(row)}</td>
                            <td className={`${tdRight} ${on('leadsRdv')}`}>{row.leadsRdv || '—'}</td>
                            <td className={`${tdRight} ${on('plaquettes')}`}>{row.plaquettes || '—'}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
