'use client'

import { humanTitle } from '@/lib/listings'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { formatDay, formatEuros } from '@/lib/agency'
import type { AdsCampaign, AdsDay, AdsMetrics, AdsOverview, AdsPeriod, AdsVehicle } from '@/lib/meta-ads'
import { SOURCE_LABEL } from '@/lib/site-events'
import type { SiteSummary } from '@/lib/site-events-server'
import { ChartCard } from './charts'
import { ErrorBanner, Kpi, cardCls, ghostBtn, primaryBtn, tdCls, tdRight, thCls, thRight } from './ui'

const PERIODS: { key: AdsPeriod; label: string }[] = [
  { key: '7j', label: '7 jours' },
  { key: '30j', label: '30 jours' },
  { key: 'mois', label: 'Ce mois-ci' },
  { key: 'mois_precedent', label: 'Mois précédent' },
  { key: 'tout', label: 'Depuis le début' },
]

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: 'En diffusion',
  PAUSED: 'En pause',
  PENDING_REVIEW: 'En examen',
  IN_PROCESS: 'En traitement',
  DISAPPROVED: 'Refusée',
  WITH_ISSUES: 'Problème',
  ARCHIVED: 'Archivée',
}

const OBJECTIVE_LABEL: Record<string, string> = {
  OUTCOME_LEADS: 'Formulaires (leads)',
  OUTCOME_SALES: 'Catalogue véhicules',
  OUTCOME_TRAFFIC: 'Trafic',
  OUTCOME_AWARENESS: 'Notoriété',
  OUTCOME_ENGAGEMENT: 'Interactions',
}

type Overview = AdsOverview & { titles: Record<string, { title: string; slug: string; status: string }> }

const integer = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })
const n = (value: number) => integer.format(value)
const euros = (value: number) => formatEuros(value, true)
const ratio = (num: number, den: number) => (den > 0 ? num / den : null)
const cpc = (m: AdsMetrics) => (m.clicks > 0 ? euros(m.spend / m.clicks) : '—')
const ctr = (m: AdsMetrics) => {
  const value = ratio(m.clicks, m.impressions)
  return value === null ? '—' : `${(value * 100).toFixed(2).replace('.', ',')} %`
}

/**
 * Onglet « Publicité » : ce que donnent les campagnes Meta (formulaires leads,
 * catalogue véhicules). Chiffres lus en direct chez Meta via /api/agence/pub,
 * période au choix, activation ou pause d'une campagne depuis ici.
 */
export function PubView({ configured, tokenExpires }: { configured: boolean; tokenExpires: string | null }) {
  const [period, setPeriod] = useState<AdsPeriod>('30j')
  const [data, setData] = useState<Overview | null>(null)
  const [loading, setLoading] = useState(configured)
  const [error, setError] = useState<string | null>(null)
  const [errorKind, setErrorKind] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [loadedAt, setLoadedAt] = useState<Date | null>(null)
  const [site, setSite] = useState<SiteSummary | null>(null)
  const [siteError, setSiteError] = useState<string | null>(null)

  const load = useCallback(async (next: AdsPeriod) => {
    setLoading(true)
    setError(null)
    try {
      const response = await fetch(`/api/agence/pub?periode=${next}`, { cache: 'no-store' })
      const json = (await response.json().catch(() => ({}))) as Overview & { error?: string; kind?: string }
      if (!response.ok) {
        setErrorKind(json.kind ?? null)
        throw new Error(json.error ?? `Meta n'a pas répondu (${response.status})`)
      }
      setData(json)
      setLoadedAt(new Date())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Lecture impossible.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (configured) void load(period)
  }, [configured, period, load])

  const loadSite = useCallback(async (next: AdsPeriod) => {
    setSiteError(null)
    try {
      const response = await fetch(`/api/agence/pub/site?periode=${next}`, { cache: 'no-store' })
      const json = (await response.json().catch(() => ({}))) as SiteSummary & { error?: string }
      if (!response.ok) throw new Error(json.error ?? `Lecture impossible (${response.status})`)
      setSite(json)
    } catch (cause) {
      setSiteError(cause instanceof Error ? cause.message : 'Lecture impossible.')
    }
  }, [])

  useEffect(() => {
    void loadSite(period)
  }, [period, loadSite])

  async function toggle(campaign: AdsCampaign) {
    const activate = campaign.status !== 'ACTIVE' || Boolean(campaign.note)
    const question = activate
      ? `Activer « ${campaign.name} » ?${campaign.dailyBudget ? ` Budget : ${euros(campaign.dailyBudget)} par jour, facturé par Meta.` : ''}`
      : `Mettre « ${campaign.name} » en pause ? La diffusion s'arrête en quelques minutes.`
    if (!window.confirm(question)) return
    setBusy(campaign.id)
    setError(null)
    try {
      const response = await fetch('/api/agence/pub', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campaignId: campaign.id, status: activate ? 'ACTIVE' : 'PAUSED' }),
      })
      const json = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) throw new Error(json.error ?? 'Changement refusé par Meta.')
      await load(period)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Changement impossible.')
    } finally {
      setBusy(null)
    }
  }

  const expiresSoon = useMemo(() => {
    if (!tokenExpires) return null
    const days = Math.round((new Date(tokenExpires).getTime() - Date.now()) / 86_400_000)
    return days <= 10 ? days : null
  }, [tokenExpires])

  const total = data?.total
  const vehicles = data?.vehicles ?? []

  return (
    <div className="space-y-6">
      <ErrorBanner message={error} onClose={() => setError(null)} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Publicité Meta</h1>
          <p className="text-sm text-muted">
            Facebook et Instagram : formulaires leads et catalogue véhicules.
            {loadedAt && ` Chiffres Meta lus à ${loadedAt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex overflow-hidden rounded-full border border-line bg-white text-sm">
            {PERIODS.map((item) => (
              <button key={item.key} type="button" onClick={() => setPeriod(item.key)} className={`px-3.5 py-2 transition-colors ${period === item.key ? 'bg-ink text-white' : 'text-graphite hover:bg-paper'}`}>
                {item.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => void Promise.all([configured ? load(period) : Promise.resolve(), loadSite(period)])} disabled={loading} className={ghostBtn}>
            {loading ? 'Lecture…' : 'Actualiser'}
          </button>
        </div>
      </div>

      {!configured && (
        <section className={`${cardCls} border-amber-300 bg-amber-50 text-sm text-amber-900`}>
          <p className="font-medium">Accès Meta non configuré sur le serveur.</p>
          <p className="mt-1">Le jeton Meta (META_ADS_TOKEN) et le compte publicitaire (META_AD_ACCOUNT_ID) doivent être renseignés dans les variables d&apos;environnement Vercel. Demandez à Théo.</p>
        </section>
      )}
      {configured && errorKind === 'token' && (
        <section className={`${cardCls} border-red-300 bg-red-50 text-sm text-red-900`}>
          <p className="font-medium">Le jeton Meta ne fonctionne plus.</p>
          <p className="mt-1">Il expire tous les 60 jours. Paramètres de l&apos;entreprise → Utilisateurs système → Passerelle Leads → « Générer un token » (jamais « Révoquer »), puis transmettre le nouveau jeton à Théo.</p>
        </section>
      )}
      {expiresSoon !== null && errorKind !== 'token' && (
        <section className={`${cardCls} border-amber-300 bg-amber-50 text-sm text-amber-900`}>
          {expiresSoon > 0 ? `Le jeton Meta expire dans ${expiresSoon} jour${expiresSoon > 1 ? 's' : ''} (${formatDay(tokenExpires!)}).` : `Le jeton Meta a atteint sa date d'expiration (${formatDay(tokenExpires!)}).`} À renouveler : Utilisateurs système → Passerelle Leads → « Générer un token », puis le transmettre à Théo.
        </section>
      )}

      {total && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Kpi label="Dépense" value={euros(total.spend)} hint={`du ${formatDay(data!.since)} au ${formatDay(data!.until)}`} />
          <Kpi label="Clics vers le site" value={n(total.clicks)} hint={`${cpc(total)} par clic · ${ctr(total)} des affichages`} tone="accent" />
          <Kpi label="Formulaires reçus" value={n(total.leads)} hint={total.leads > 0 ? `${euros(total.spend / total.leads)} par formulaire (toutes campagnes)` : 'campagne formulaires'} />
          <Kpi label="Fiches vues (cookies acceptés)" value={n(total.contentViews)} hint={`${n(total.landingPageViews)} pages chargées · ${n(total.impressions)} affichages`} />
        </div>
      )}

      {data && (
        <section className={cardCls}>
          <h2 className="text-base font-semibold">Campagnes</h2>
          {data.campaigns.length === 0 ? (
            <p className="mt-3 text-sm text-muted">Aucune campagne dans le compte publicitaire.</p>
          ) : (
            <div className="-mx-5 mt-3 overflow-x-auto px-5">
              <table className="w-full min-w-[860px] text-sm">
                <thead>
                  <tr className="border-b border-line">
                    <th className={thCls}>Campagne</th>
                    <th className={thCls}>État</th>
                    <th className={thRight}>Budget / jour</th>
                    <th className={thRight}>Dépense</th>
                    <th className={thRight}>Affichages</th>
                    <th className={thRight}>Clics</th>
                    <th className={thRight}>Coût / clic</th>
                    <th className={thRight}>Résultats</th>
                    <th className={thRight} />
                  </tr>
                </thead>
                <tbody>
                  {data.campaigns.map((campaign) => {
                    const running = campaign.status === 'ACTIVE' && !campaign.note
                    const results = campaign.objective === 'OUTCOME_LEADS' ? `${n(campaign.metrics.leads)} formulaire${campaign.metrics.leads > 1 ? 's' : ''}${campaign.metrics.leads > 0 ? ` · ${euros(campaign.metrics.spend / campaign.metrics.leads)} l'un` : ''}` : `${n(campaign.metrics.landingPageViews)} page${campaign.metrics.landingPageViews > 1 ? 's' : ''} chargée${campaign.metrics.landingPageViews > 1 ? 's' : ''} · ${n(campaign.metrics.contentViews)} fiche${campaign.metrics.contentViews > 1 ? 's' : ''} vue${campaign.metrics.contentViews > 1 ? 's' : ''}`
                    return (
                      <tr key={campaign.id} className="border-b border-line/70 last:border-0">
                        <td className={tdCls}>
                          <p className="font-medium">{campaign.name}</p>
                          <p className="text-xs text-muted">
                            {OBJECTIVE_LABEL[campaign.objective] ?? campaign.objective}
                            {campaign.startedAt ? ` · depuis le ${formatDay(campaign.startedAt)}` : ''}
                          </p>
                        </td>
                        <td className={tdCls}>
                          <span className={`inline-flex items-center gap-1.5 whitespace-nowrap ${running ? 'text-emerald-700' : 'text-graphite'}`}>
                            <span className={`inline-block h-2 w-2 rounded-full ${running ? 'bg-emerald-500' : campaign.note ? 'bg-amber-400' : 'bg-line'}`} />
                            {STATUS_LABEL[campaign.effectiveStatus] ?? campaign.effectiveStatus}
                          </span>
                          {campaign.note && <p className="text-xs text-amber-800">{campaign.note}</p>}
                        </td>
                        <td className={tdRight}>{campaign.dailyBudget != null ? euros(campaign.dailyBudget) : '—'}</td>
                        <td className={tdRight}>{euros(campaign.metrics.spend)}</td>
                        <td className={tdRight}>{n(campaign.metrics.impressions)}</td>
                        <td className={`${tdRight} font-semibold`}>{n(campaign.metrics.clicks)}</td>
                        <td className={tdRight}>{cpc(campaign.metrics)}</td>
                        <td className={tdRight}>{results}</td>
                        <td className={tdRight}>
                          <button type="button" disabled={busy === campaign.id} onClick={() => void toggle(campaign)} className={running ? ghostBtn : primaryBtn}>
                            {busy === campaign.id ? '…' : running ? 'Mettre en pause' : 'Activer'}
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
      )}

      {data && data.days.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          <ChartCard title="Clics vers le site par jour" hint="Clics sur un lien, toutes campagnes">
            <DayBars points={adsPoints(data.days, (m) => m.clicks)} format={n} />
          </ChartCard>
          <ChartCard title="Dépense par jour" hint="Montant facturé par Meta">
            <DayBars points={adsPoints(data.days, (m) => m.spend)} format={euros} />
          </ChartCard>
        </div>
      )}

      {data && (
        <section className={cardCls}>
          <h2 className="text-base font-semibold">Voitures les plus cliquées</h2>
          <p className="text-xs text-muted">Campagne catalogue : affichages et clics par véhicule sur la période.</p>
          {vehicles.length === 0 ? (
            <p className="mt-3 text-sm text-muted">Pas encore de données : la campagne catalogue n&apos;a rien diffusé sur cette période.</p>
          ) : (
            <div className="-mx-5 mt-3 overflow-x-auto px-5">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="border-b border-line">
                    <th className={thCls}>Véhicule</th>
                    <th className={thCls}>Référence</th>
                    <th className={thRight}>Affichages</th>
                    <th className={thRight}>Clics</th>
                    <th className={thRight}>Coût / clic</th>
                  </tr>
                </thead>
                <tbody>
                  {vehicles.map((vehicle: AdsVehicle) => {
                    const info = data.titles[vehicle.vehicleId]
                    return (
                      <tr key={vehicle.vehicleId} className="border-b border-line/70 last:border-0">
                        <td className={tdCls}>
                          {info ? (
                            <a href={`https://annonces.transakautomontlucon.com/${info.slug}`} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                              {info.title}
                            </a>
                          ) : (
                            <span className="text-muted">{vehicle.name ? humanTitle(vehicle.name.split(' - ')[0]) : 'Véhicule retiré du catalogue'}</span>
                          )}
                          {info?.status === 'removed' && <span className="ml-2 rounded-full bg-paper px-2 text-xs text-muted">vendu</span>}
                        </td>
                        <td className={`${tdCls} text-xs text-muted`}>{vehicle.vehicleId}</td>
                        <td className={tdRight}>{n(vehicle.impressions)}</td>
                        <td className={`${tdRight} font-semibold`}>{n(vehicle.clicks)}</td>
                        <td className={tdRight}>{vehicle.clicks > 0 ? euros(vehicle.spend / vehicle.clicks) : '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <SiteSection site={site} error={siteError} />
    </div>
  )
}

const seconds = (value: number | null) => {
  if (value == null) return '—'
  if (value < 60) return `${value} s`
  return `${Math.floor(value / 60)} min ${String(value % 60).padStart(2, '0')}`
}
const percent = (num: number, den: number) => {
  const value = ratio(num, den)
  return value === null ? '—' : `${(value * 100).toFixed(1).replace('.', ',')} %`
}

/**
 * Ce que font les visiteurs une fois sur le site annonces : mesure maison,
 * anonyme et sans cookie (fiches ouvertes, photos, clics appel et e-mail,
 * provenance). Complète les chiffres Meta, qui s'arrêtent au clic.
 */
function SiteSection({ site, error }: { site: SiteSummary | null; error: string | null }) {
  const t = site?.totals
  const contactRate = t ? ratio(t.contacts, t.fiches) : null
  return (
    <section className="space-y-4 border-t border-line pt-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Sur le site annonces</h2>
        <p className="text-sm text-muted">
          Ce que font les visiteurs une fois arrivés : mesure anonyme, sans cookie, toutes provenances confondues.
          {site?.firstEventAt && ` Mesurée depuis le ${formatDay(site.firstEventAt)}.`}
        </p>
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
      {site && t && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Kpi label="Fiches ouvertes" value={n(t.fiches)} hint={`${percent(t.mobile, t.fiches)} sur mobile · ${percent(t.photos, t.fiches)} parcourent les photos`} />
            <Kpi label="Clics « Appeler »" value={n(t.tel)} tone="accent" hint="une fois par fiche ouverte" />
            <Kpi label="Clics « Écrire »" value={n(t.mail)} tone="accent" hint="ouverture du mail pré-rempli" />
            <Kpi label="Taux de contact" value={percent(t.contacts, t.fiches)} hint={`${n(t.contacts)} contact${t.contacts > 1 ? 's' : ''} pour ${n(t.fiches)} fiche${t.fiches > 1 ? 's' : ''}`} tone={contactRate !== null && contactRate >= 0.05 ? 'good' : 'default'} />
            <Kpi label="Temps médian sur la fiche" value={seconds(t.medianSeconds)} hint={`${n(t.site)} passage${t.site > 1 ? 's' : ''} vers le site principal`} />
          </div>

          {t.fiches === 0 ? (
            <p className="text-sm text-muted">Pas encore de visite mesurée sur cette période.</p>
          ) : (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                <ChartCard title="Fiches ouvertes par jour" hint="Une fiche véhicule affichée par un visiteur">
                  <DayBars points={site.days.map((day) => ({ day: day.day, value: day.fiches }))} format={n} color="#1f3a5f" />
                </ChartCard>
                <ChartCard title="Contacts par jour" hint="Clics « Appeler » et « Écrire »">
                  <DayBars points={site.days.map((day) => ({ day: day.day, value: day.contacts }))} format={n} />
                </ChartCard>
              </div>

              <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                <div className={cardCls}>
                  <h3 className="text-base font-semibold">D&apos;où viennent les visiteurs</h3>
                  <p className="text-xs text-muted">Provenance de la visite, d&apos;après le lien cliqué et le site d&apos;origine.</p>
                  <table className="mt-3 w-full text-sm">
                    <thead>
                      <tr className="border-b border-line">
                        <th className={thCls}>Provenance</th>
                        <th className={thRight}>Fiches</th>
                        <th className={thRight}>Contacts</th>
                        <th className={thRight}>Taux</th>
                      </tr>
                    </thead>
                    <tbody>
                      {site.sources.map((row) => (
                        <tr key={row.source} className="border-b border-line/70 last:border-0">
                          <td className={tdCls}>{SOURCE_LABEL[row.source] ?? row.source}</td>
                          <td className={tdRight}>{n(row.fiches)}</td>
                          <td className={`${tdRight} font-semibold`}>{n(row.contacts)}</td>
                          <td className={tdRight}>{percent(row.contacts, row.fiches)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className={cardCls}>
                  <h3 className="text-base font-semibold">Les voitures qui font décrocher</h3>
                  <p className="text-xs text-muted">Classées par contacts, puis par fiches ouvertes.</p>
                  <div className="-mx-5 mt-3 overflow-x-auto px-5">
                    <table className="w-full min-w-[560px] text-sm">
                      <thead>
                        <tr className="border-b border-line">
                          <th className={thCls}>Véhicule</th>
                          <th className={thRight}>Fiches</th>
                          <th className={thRight}>Photos</th>
                          <th className={thRight}>Appels</th>
                          <th className={thRight}>Mails</th>
                          <th className={thCls}>Surtout via</th>
                        </tr>
                      </thead>
                      <tbody>
                        {site.vehicles.map((vehicle) => (
                          <tr key={vehicle.sourceRef} className="border-b border-line/70 last:border-0">
                            <td className={tdCls}>
                              {vehicle.slug ? (
                                <a href={`https://annonces.transakautomontlucon.com/${vehicle.slug}`} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                                  {humanTitle((vehicle.title ?? vehicle.sourceRef).split(' - ')[0])}
                                </a>
                              ) : (
                                <span className="text-muted">{vehicle.sourceRef}</span>
                              )}
                              {vehicle.status && vehicle.status !== 'active' && <span className="ml-2 rounded-full bg-paper px-2 text-xs text-muted">vendu</span>}
                              <span className="ml-2 text-xs text-muted">{vehicle.sourceRef}</span>
                            </td>
                            <td className={tdRight}>{n(vehicle.fiches)}</td>
                            <td className={tdRight}>{n(vehicle.photos)}</td>
                            <td className={`${tdRight} font-semibold`}>{n(vehicle.tel)}</td>
                            <td className={`${tdRight} font-semibold`}>{n(vehicle.mail)}</td>
                            <td className={`${tdCls} text-xs text-muted`}>{vehicle.topSource ? SOURCE_LABEL[vehicle.topSource] : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </section>
  )
}

type DayPoint = { day: string; value: number }
const adsPoints = (days: AdsDay[], pick: (m: AdsMetrics) => number): DayPoint[] => days.map((day) => ({ day: day.day, value: pick(day.metrics) }))

/** Colonnes par jour, une seule série : barres fines, valeur au survol, sans légende. */
function DayBars({ points, format, color = '#c40074' }: { points: DayPoint[]; format: (value: number) => string; color?: string }) {
  const days = points
  const values = days.map((day) => day.value)
  const max = Math.max(1, ...values)
  const width = 600
  const height = 180
  const pad = { left: 8, right: 8, top: 18, bottom: 22 }
  const innerW = width - pad.left - pad.right
  const innerH = height - pad.top - pad.bottom
  const step = innerW / Math.max(1, days.length)
  const bar = Math.max(2, Math.min(18, step * 0.62))
  const every = days.length > 16 ? Math.ceil(days.length / 8) : 1
  const peak = values.indexOf(Math.max(...values))
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-44 w-full" role="img" aria-label="Évolution par jour">
      {[0.5, 1].map((frac) => (
        <line key={frac} x1={pad.left} x2={width - pad.right} y1={pad.top + innerH * (1 - frac)} y2={pad.top + innerH * (1 - frac)} stroke="#e2e7f1" strokeWidth="1" />
      ))}
      <line x1={pad.left} x2={width - pad.right} y1={pad.top + innerH} y2={pad.top + innerH} stroke="#b9c0cd" strokeWidth="1" />
      {days.map((day, index) => {
        const value = values[index]
        const h = (value / max) * innerH
        const x = pad.left + index * step + (step - bar) / 2
        const y = pad.top + innerH - h
        const label = `${formatDay(day.day)} : ${format(value)}`
        return (
          <g key={day.day}>
            <title>{label}</title>
            <rect x={x} y={y} width={bar} height={Math.max(h, value > 0 ? 1.5 : 0)} rx={Math.min(3, bar / 2)} fill={color} />
            {index === peak && value > 0 && (
              <text x={x + bar / 2} y={y - 5} textAnchor="middle" fontSize="11" fill="#3c4049">
                {format(value)}
              </text>
            )}
            {index % every === 0 && (
              <text x={x + bar / 2} y={height - 6} textAnchor="middle" fontSize="10" fill="#8e949d">
                {day.day.slice(8, 10)}/{day.day.slice(5, 7)}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}
