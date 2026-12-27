'use client'

import { useCallback, useEffect, useState } from 'react'
import { formatDay } from '@/lib/agency'
import { SOURCE_LABEL } from '@/lib/site-events'
import { DEVICE_LABEL, VISIT_PERIODS, pageLabel, type VisitPage, type VisitPeriod, type VisitSite, type VisitStats } from '@/lib/site-visits'
import { ChartCard } from './charts'
import { Kpi, cardCls, ghostBtn, primaryBtn, tdCls, tdRight, thCls, thRight } from './ui'

type Stats = VisitStats & { since: string; until: string }

const RECENT_STEP = 20

const integer = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })
const n = (value: number) => integer.format(value)
const plural = (count: number, word: string) => `${n(count)} ${word}${count > 1 ? 's' : ''}`
const percent = (num: number, den: number) => (den > 0 ? `${Math.round((num / den) * 100)} %` : '—')
const clock = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' })
const dayAndClock = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

/**
 * Onglet « Visiteurs » : combien de personnes viennent sur le site et sur les
 * annonces, d'où elles arrivent, quelles pages elles regardent et dans quel
 * ordre. Mesure anonyme, sans cookie (voir la migration 043).
 */
export function VisitorsView({ siteUrl, stockUrl, endpoint = '/api/agence/visiteurs' }: { siteUrl: string; stockUrl: string; endpoint?: string }) {
  const [period, setPeriod] = useState<VisitPeriod>('7j')
  const [data, setData] = useState<Stats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  /** Nombre de parcours affichés : la liste complète serait très longue. */
  const [shown, setShown] = useState(RECENT_STEP)

  const load = useCallback(async (next: VisitPeriod) => {
    setLoading(true)
    setError(null)
    setShown(RECENT_STEP)
    try {
      const response = await fetch(`${endpoint}?periode=${next}`, { cache: 'no-store' })
      const json = (await response.json().catch(() => ({}))) as Stats & { error?: string }
      if (!response.ok) throw new Error(json.error ?? `Lecture impossible (${response.status})`)
      setData(json)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Lecture impossible.')
    } finally {
      setLoading(false)
    }
  }, [endpoint])

  useEffect(() => {
    void load(period)
  }, [load, period])

  const href = (site: VisitSite, path: string) => `${(site === 'annonces' ? stockUrl : siteUrl).replace(/\/+$/, '')}${path}`
  const t = data?.totals
  const single = data ? data.since === data.until : false

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Visiteurs</h1>
          <p className="text-sm text-muted">
            Qui vient sur le site et sur les annonces, et quelles pages sont regardées. Mesure anonyme, sans cookie.
            {data?.firstAt && ` Mesurée depuis le ${formatDay(data.firstAt)}.`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {VISIT_PERIODS.map((item) => (
            <button key={item.key} type="button" onClick={() => setPeriod(item.key)} aria-pressed={period === item.key} className={`${period === item.key ? primaryBtn : ghostBtn} cursor-pointer`}>
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {loading && !data && <p className="text-sm text-muted">Chargement…</p>}

      {data && t && (
        <div className={`space-y-5 ${loading ? 'opacity-60' : ''}`}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Visiteurs" value={n(t.visitors)} tone="accent" hint={single ? 'personnes différentes dans la journée' : 'comptés une fois par jour de visite'} />
            <Kpi label="Pages vues" value={n(t.views)} hint="toutes pages confondues" />
            <Kpi label="Pages par visiteur" value={t.visitors > 0 ? (t.views / t.visitors).toFixed(1).replace('.', ',') : '—'} hint="en moyenne" />
            <Kpi label="Sur téléphone ou tablette" value={percent(t.mobile, t.visitors)} hint={`${plural(t.mobile, 'visiteur')} sur ${n(t.visitors)}`} />
          </div>

          {t.views === 0 ? (
            <p className={`${cardCls} text-sm text-muted`}>Aucune visite mesurée sur cette période.</p>
          ) : (
            <>
              {!single && (
                <div className="grid gap-4 lg:grid-cols-2">
                  <ChartCard title="Visiteurs par jour" hint="Personnes différentes chaque jour">
                    <DayBars points={data.days.map((day) => ({ day: day.day, value: day.visitors }))} />
                  </ChartCard>
                  <ChartCard title="Pages vues par jour" hint="Nombre de pages affichées">
                    <DayBars points={data.days.map((day) => ({ day: day.day, value: day.views }))} color="#1f3a5f" />
                  </ChartCard>
                </div>
              )}

              <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
                <div className={cardCls}>
                  <h2 className="text-base font-semibold">Pages les plus vues</h2>
                  <p className="text-xs text-muted">Sur le site et sur les annonces. Cliquez sur une page pour l&apos;ouvrir.</p>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-line">
                          <th className={thCls}>Page</th>
                          <th className={thRight}>Vues</th>
                          <th className={thRight}>Visiteurs</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.pages.map((page) => (
                          <tr key={`${page.site}${page.path}`} className="border-b border-line/60 last:border-0">
                            <td className={`${tdCls} max-w-0 w-full`}>
                              <a href={href(page.site, page.path)} target="_blank" rel="noreferrer" className="block truncate text-ink underline-offset-2 hover:underline" title={href(page.site, page.path)}>
                                {pageLabel(page.site, page.path)}
                              </a>
                            </td>
                            <td className={`${tdRight} font-medium tabular-nums`}>{n(page.views)}</td>
                            <td className={`${tdRight} tabular-nums text-graphite`}>{n(page.visitors)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="space-y-4">
                  <Breakdown title="D'où viennent les visiteurs" hint="D'après le lien cliqué et le site d'origine, à l'arrivée." rows={data.sources.map((row) => ({ label: SOURCE_LABEL[row.source] ?? row.source, value: row.visitors }))} total={t.visitors} />
                  <Breakdown title="Page d'arrivée" hint="La première page vue par chaque visiteur." rows={data.entries.map((row) => ({ label: pageLabel(row.site, row.path), value: row.visitors }))} total={t.visitors} />
                  <Breakdown title="Appareil" rows={data.devices.map((row) => ({ label: DEVICE_LABEL[row.device] ?? row.device, value: row.visitors }))} total={t.visitors} />
                  {data.cities.length > 0 && (
                    <Breakdown title="Ville" hint="Approximative, d'après la connexion Internet." rows={data.cities.map((row) => ({ label: row.country && row.country !== 'FR' ? `${row.city} (${row.country})` : row.city, value: row.visitors }))} total={t.visitors} />
                  )}
                </div>
              </div>

              <div className={cardCls}>
                <h2 className="text-base font-semibold">Derniers visiteurs et leur parcours</h2>
                <p className="text-xs text-muted">
                  Les pages vues par chaque visiteur, dans l&apos;ordre. Personne n&apos;est identifié : un visiteur est reconnu pendant une journée seulement.
                  {data.recent.length >= 80 && ' Les 80 plus récents sont affichés.'}
                </p>
                <ul className="mt-3 divide-y divide-line/70">
                  {data.recent.slice(0, shown).map((visit) => (
                    <li key={visit.visitor} className="py-3">
                      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
                        <span className="font-semibold tabular-nums">{single ? clock.format(new Date(visit.firstAt)) : dayAndClock.format(new Date(visit.firstAt))}</span>
                        <span className="text-graphite">{SOURCE_LABEL[visit.source] ?? visit.source}</span>
                        <span className="text-muted">· {DEVICE_LABEL[visit.device] ?? visit.device}</span>
                        {visit.city && <span className="text-muted">· {visit.city}</span>}
                        <span className="text-muted">· {plural(visit.views, 'page')}</span>
                      </p>
                      <Journey pages={visit.pages} href={href} more={visit.views - visit.pages.length} />
                    </li>
                  ))}
                </ul>
                {data.recent.length > shown && (
                  <button type="button" onClick={() => setShown(shown + RECENT_STEP)} className={`${ghostBtn} mt-2 cursor-pointer`}>
                    Afficher les {Math.min(RECENT_STEP, data.recent.length - shown)} suivants
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

/** Répartition simple : libellé, nombre de visiteurs et part du total, avec une jauge discrète. */
function Breakdown({ title, hint, rows, total }: { title: string; hint?: string; rows: { label: string; value: number }[]; total: number }) {
  return (
    <div className={cardCls}>
      <h2 className="text-base font-semibold">{title}</h2>
      {hint && <p className="text-xs text-muted">{hint}</p>}
      <ul className="mt-3 space-y-2">
        {rows.map((row) => (
          <li key={row.label}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate" title={row.label}>
                {row.label}
              </span>
              <span className="shrink-0 tabular-nums">
                <span className="font-medium">{n(row.value)}</span> <span className="text-xs text-muted">{percent(row.value, total)}</span>
              </span>
            </div>
            <div className="mt-1 h-1 rounded-full bg-line/70">
              <div className="h-1 rounded-full bg-accent" style={{ width: `${total > 0 ? Math.max(2, (row.value / total) * 100) : 0}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Les pages d'une visite, dans l'ordre, avec l'heure de chacune au survol. */
function Journey({ pages, href, more }: { pages: VisitPage[]; href: (site: VisitSite, path: string) => string; more: number }) {
  return (
    <ol className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1.5 text-[13px]">
      {pages.map((page, index) => (
        <li key={`${page.at}${index}`} className="flex min-w-0 items-center gap-1.5">
          {index > 0 && (
            <span aria-hidden="true" className="text-muted">
              →
            </span>
          )}
          <a
            href={href(page.site, page.path)}
            target="_blank"
            rel="noreferrer"
            title={`${clock.format(new Date(page.at))} · ${href(page.site, page.path)}`}
            className="max-w-[18rem] truncate rounded-md border border-line bg-paper px-2 py-0.5 text-graphite hover:border-ink hover:text-ink"
          >
            {pageLabel(page.site, page.path)}
          </a>
        </li>
      ))}
      {more > 0 && <li className="text-muted">… et {plural(more, 'autre')} </li>}
    </ol>
  )
}

type DayPoint = { day: string; value: number }

/** Colonnes par jour, une seule série : barres fines, valeur au survol, sans légende (même tracé que l'onglet Publicité). */
function DayBars({ points, color = '#c40074' }: { points: DayPoint[]; color?: string }) {
  const values = points.map((point) => point.value)
  const max = Math.max(1, ...values)
  const width = 600
  const height = 180
  const pad = { left: 8, right: 8, top: 18, bottom: 22 }
  const innerW = width - pad.left - pad.right
  const innerH = height - pad.top - pad.bottom
  const step = innerW / Math.max(1, points.length)
  const bar = Math.max(2, Math.min(18, step * 0.62))
  const every = points.length > 16 ? Math.ceil(points.length / 8) : 1
  const peak = values.indexOf(Math.max(...values))
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-44 w-full" role="img" aria-label="Évolution par jour">
      {[0.5, 1].map((frac) => (
        <line key={frac} x1={pad.left} x2={width - pad.right} y1={pad.top + innerH * (1 - frac)} y2={pad.top + innerH * (1 - frac)} stroke="#e2e7f1" strokeWidth="1" />
      ))}
      <line x1={pad.left} x2={width - pad.right} y1={pad.top + innerH} y2={pad.top + innerH} stroke="#b9c0cd" strokeWidth="1" />
      {points.map((point, index) => {
        const value = values[index]
        const h = (value / max) * innerH
        const x = pad.left + index * step + (step - bar) / 2
        const y = pad.top + innerH - h
        return (
          <g key={point.day}>
            <title>{`${formatDay(point.day)} : ${n(value)}`}</title>
            {/* Zone de survol sur toute la hauteur : plus facile à viser que la barre. */}
            <rect x={pad.left + index * step} y={pad.top} width={step} height={innerH} fill="transparent" />
            <rect x={x} y={y} width={bar} height={Math.max(h, value > 0 ? 1.5 : 0)} rx={Math.min(3, bar / 2)} fill={color} />
            {index === peak && value > 0 && (
              <text x={x + bar / 2} y={y - 5} textAnchor="middle" fontSize="11" fill="#3c4049">
                {n(value)}
              </text>
            )}
            {index % every === 0 && (
              <text x={x + bar / 2} y={height - 6} textAnchor="middle" fontSize="10" fill="#8e949d">
                {formatDay(point.day).slice(0, 5)}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}
