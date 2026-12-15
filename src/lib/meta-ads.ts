
/**
 * Lecture des statistiques publicitaires Meta (Marketing API) pour l'onglet
 * « Publicité » de l'espace agence. Jeton d'un utilisateur système du
 * portefeuille (META_ADS_TOKEN, 60 jours), compte publicitaire
 * META_AD_ACCOUNT_ID. Rien n'est stocké : chaque affichage interroge Meta.
 */
const VERSION = 'v24.0'
const TOKEN = process.env.META_ADS_TOKEN ?? ''
const ACCOUNT = process.env.META_AD_ACCOUNT_ID ?? ''
export const META_TOKEN_EXPIRES = process.env.META_ADS_TOKEN_EXPIRES ?? null

export const metaAdsConfigured = Boolean(TOKEN && ACCOUNT)

export class MetaError extends Error {
  constructor(
    message: string,
    public readonly kind: 'token' | 'config' | 'api',
  ) {
    super(message)
  }
}

export type Json = Record<string, unknown>

/** Appel Graph API signé avec le jeton du serveur (ou `token` : jeton de page). */
export async function graph<T = Json>(method: 'GET' | 'POST' | 'DELETE', path: string, params: Record<string, string> = {}, token = TOKEN): Promise<T> {
  if (!metaAdsConfigured) throw new MetaError('Accès Meta non configuré (jeton ou compte publicitaire absent).', 'config')
  const body = new URLSearchParams({ ...params, access_token: token })
  const url = `https://graph.facebook.com/${VERSION}/${path}${method === 'POST' ? '' : `?${body}`}`
  const response = await fetch(url, {
    method,
    body: method === 'POST' ? body : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(25_000),
  })
  const json = (await response.json().catch(() => ({}))) as { error?: { message?: string; code?: number; error_user_msg?: string } } & T
  if (!response.ok || json.error) {
    const error = json.error ?? {}
    if (error.code === 190) throw new MetaError('Le jeton Meta a expiré ou a été révoqué : il faut en générer un nouveau.', 'token')
    throw new MetaError(error.error_user_msg || error.message || `Meta a répondu ${response.status}`, 'api')
  }
  return json
}

// --- Périodes ------------------------------------------------------------------

export type AdsPeriod = '7j' | '30j' | 'mois' | 'mois_precedent' | 'tout'
export const ADS_PERIODS: { key: AdsPeriod; label: string }[] = [
  { key: '7j', label: '7 derniers jours' },
  { key: '30j', label: '30 derniers jours' },
  { key: 'mois', label: 'Ce mois-ci' },
  { key: 'mois_precedent', label: 'Mois précédent' },
  { key: 'tout', label: 'Depuis le début' },
]

const iso = (date: Date) => date.toISOString().slice(0, 10)

/** Bornes (incluses) d'une période, en jours UTC : Meta agrège par jour du fuseau du compte. */
export function periodRange(period: AdsPeriod): { since: string; until: string } {
  const today = new Date()
  const until = iso(today)
  const shift = (days: number) => iso(new Date(today.getTime() - days * 86_400_000))
  if (period === '7j') return { since: shift(6), until }
  if (period === '30j') return { since: shift(29), until }
  if (period === 'mois') return { since: `${until.slice(0, 7)}-01`, until }
  if (period === 'mois_precedent') {
    const first = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1))
    const last = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0))
    return { since: iso(first), until: iso(last) }
  }
  // Meta ne garde pas plus de 37 mois d'historique.
  return { since: shift(37 * 30), until }
}

// --- Lecture --------------------------------------------------------------------

type Action = { action_type: string; value: string }
type Row = {
  campaign_id?: string
  campaign_name?: string
  date_start?: string
  spend?: string
  impressions?: string
  reach?: string
  inline_link_clicks?: string
  actions?: Action[]
  product_id?: string
}

const num = (value: string | undefined) => Number(value ?? 0) || 0
const action = (row: Row, ...types: string[]) => {
  for (const type of types) {
    const found = row.actions?.find((item) => item.action_type === type)
    if (found) return num(found.value)
  }
  return 0
}

export interface AdsMetrics {
  spend: number
  impressions: number
  reach: number
  clicks: number
  landingPageViews: number
  contentViews: number
  leads: number
}

const metricsOf = (row: Row): AdsMetrics => ({
  spend: num(row.spend),
  impressions: num(row.impressions),
  reach: num(row.reach),
  clicks: num(row.inline_link_clicks),
  landingPageViews: action(row, 'landing_page_view'),
  contentViews: action(row, 'offsite_conversion.fb_pixel_view_content', 'view_content'),
  leads: action(row, 'onsite_conversion.lead_grouped', 'lead'),
})

export const emptyMetrics = (): AdsMetrics => ({ spend: 0, impressions: 0, reach: 0, clicks: 0, landingPageViews: 0, contentViews: 0, leads: 0 })

export function addMetrics(into: AdsMetrics, more: AdsMetrics): AdsMetrics {
  for (const key of Object.keys(into) as (keyof AdsMetrics)[]) into[key] += more[key]
  return into
}

export interface AdsCampaign {
  id: string
  name: string
  objective: string
  /** Statut réglé par l'agence (ACTIVE / PAUSED). */
  status: string
  /** Statut réel (diffusion, en pause, en examen, rejetée…). */
  effectiveStatus: string
  dailyBudget: number | null
  startedAt: string | null
  /** La campagne ou une de ses publicités a un souci (ensemble/publicité en pause, rejet…). */
  note: string | null
  metrics: AdsMetrics
}

export interface AdsDay {
  day: string
  metrics: AdsMetrics
}

export interface AdsVehicle {
  /** Référence réseau (retailer_id du catalogue), ex. VO45702095. */
  vehicleId: string
  /** Titre tel que Meta le renvoie, pour les véhicules disparus de la base. */
  name: string
  impressions: number
  clicks: number
  spend: number
}

export interface AdsOverview {
  period: AdsPeriod
  since: string
  until: string
  total: AdsMetrics
  campaigns: AdsCampaign[]
  days: AdsDay[]
  vehicles: AdsVehicle[]
  tokenExpires: string | null
}

const INSIGHT_FIELDS = 'spend,impressions,reach,inline_link_clicks,actions'

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: 'en diffusion',
  PAUSED: 'en pause',
  PENDING_REVIEW: 'en examen',
  IN_PROCESS: 'en traitement',
  DISAPPROVED: 'refusée',
  WITH_ISSUES: 'avec problème',
  CAMPAIGN_PAUSED: 'campagne en pause',
  ADSET_PAUSED: 'ensemble en pause',
  ARCHIVED: 'archivée',
  DELETED: 'supprimée',
}
export const statusLabel = (status: string) => STATUS_LABEL[status] ?? status.toLowerCase()

export async function fetchAdsOverview(period: AdsPeriod): Promise<AdsOverview> {
  const { since, until } = periodRange(period)
  const timeRange = JSON.stringify({ since, until })

  const [campaignsRes, campaignInsights, dayInsights] = await Promise.all([
    graph<{ data: { id: string; name: string; objective: string; status: string; effective_status: string; daily_budget?: string; start_time?: string }[] }>(
      'GET',
      `${ACCOUNT}/campaigns`,
      { fields: 'id,name,objective,status,effective_status,daily_budget,start_time', limit: '50' },
    ),
    graph<{ data: Row[] }>('GET', `${ACCOUNT}/insights`, { level: 'campaign', time_range: timeRange, fields: `campaign_id,campaign_name,${INSIGHT_FIELDS}`, limit: '50' }),
    graph<{ data: Row[] }>('GET', `${ACCOUNT}/insights`, { level: 'account', time_range: timeRange, time_increment: '1', fields: INSIGHT_FIELDS, limit: '400' }),
  ])

  const byCampaign = new Map(campaignInsights.data.map((row) => [row.campaign_id ?? '', metricsOf(row)]))
  const live = campaignsRes.data.filter((campaign) => !['ARCHIVED', 'DELETED'].includes(campaign.effective_status))

  // Sous-éléments en pause : une campagne « active » dont l'ensemble ou la publicité est en pause ne diffuse pas.
  const notes = await Promise.all(
    live.map(async (campaign) => {
      if (campaign.status !== 'ACTIVE') return null
      const [adsets, ads] = await Promise.all([
        graph<{ data: { effective_status: string }[] }>('GET', `${campaign.id}/adsets`, { fields: 'effective_status', limit: '50' }),
        graph<{ data: { effective_status: string }[] }>('GET', `${campaign.id}/ads`, { fields: 'effective_status', limit: '50' }),
      ])
      const states = [...adsets.data, ...ads.data].map((item) => item.effective_status)
      if (!states.length) return 'aucune publicité'
      if (states.every((state) => state === 'ACTIVE')) return null
      if (states.some((state) => state === 'DISAPPROVED')) return 'publicité refusée par Meta'
      if (states.some((state) => state === 'PENDING_REVIEW' || state === 'IN_PROCESS')) return 'publicité en cours d\'examen'
      if (states.some((state) => state === 'PAUSED' || state === 'ADSET_PAUSED')) return 'ensemble ou publicité en pause : rien ne diffuse'
      return statusLabel(states[0])
    }),
  )

  const campaigns: AdsCampaign[] = live.map((campaign, index) => ({
    id: campaign.id,
    name: campaign.name,
    objective: campaign.objective,
    status: campaign.status,
    effectiveStatus: campaign.effective_status,
    dailyBudget: campaign.daily_budget ? Number(campaign.daily_budget) / 100 : null,
    startedAt: campaign.start_time ?? null,
    note: notes[index],
    metrics: byCampaign.get(campaign.id) ?? emptyMetrics(),
  }))

  const days: AdsDay[] = dayInsights.data.map((row) => ({ day: row.date_start ?? '', metrics: metricsOf(row) })).filter((item) => item.day)
  const total = days.reduce((sum, item) => addMetrics(sum, item.metrics), emptyMetrics())

  // Voitures les plus vues : répartition par produit des campagnes catalogue.
  const catalogIds = campaigns.filter((campaign) => campaign.objective === 'OUTCOME_SALES').map((campaign) => campaign.id)
  let vehicles: AdsVehicle[] = []
  if (catalogIds.length) {
    const products = await graph<{ data: Row[] }>('GET', `${ACCOUNT}/insights`, {
      level: 'campaign',
      time_range: timeRange,
      breakdowns: 'product_id',
      fields: 'impressions,inline_link_clicks,spend',
      filtering: JSON.stringify([{ field: 'campaign.id', operator: 'IN', value: catalogIds }]),
      limit: '500',
    }).catch(() => ({ data: [] as Row[] }))
    const merged = new Map<string, AdsVehicle>()
    for (const row of products.data) {
      // Meta renvoie « retailer_id, titre du produit » dans la ventilation product_id.
      const [rawId = '', ...rest] = (row.product_id ?? '').split(',')
      const id = rawId.trim()
      if (!id) continue
      const item = merged.get(id) ?? { vehicleId: id, name: rest.join(',').trim(), impressions: 0, clicks: 0, spend: 0 }
      item.impressions += num(row.impressions)
      item.clicks += num(row.inline_link_clicks)
      item.spend += num(row.spend)
      merged.set(id, item)
    }
    vehicles = [...merged.values()].sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, 30)
  }

  return { period, since, until, total, campaigns, days, vehicles, tokenExpires: META_TOKEN_EXPIRES }
}

/**
 * Active ou met en pause une campagne. À l'activation, ses ensembles et
 * publicités en pause repartent aussi : une campagne « active » avec une
 * publicité en pause ne diffuse rien, ce qui prête à confusion.
 */
export async function setCampaignStatus(campaignId: string, status: 'ACTIVE' | 'PAUSED'): Promise<void> {
  await graph('POST', campaignId, { status })
  if (status !== 'ACTIVE') return
  const [adsets, ads] = await Promise.all([
    graph<{ data: { id: string; status: string }[] }>('GET', `${campaignId}/adsets`, { fields: 'id,status', limit: '50' }),
    graph<{ data: { id: string; status: string }[] }>('GET', `${campaignId}/ads`, { fields: 'id,status', limit: '50' }),
  ])
  await Promise.all([...adsets.data, ...ads.data].filter((item) => item.status === 'PAUSED').map((item) => graph('POST', item.id, { status: 'ACTIVE' })))
}
