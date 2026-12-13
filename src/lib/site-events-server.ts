import { type SiteEventKind, type SiteSource } from '@/lib/site-events'
import { createAdminSupabase } from '@/lib/supabase'

/** Enregistrement et synthèse des événements du site annonces (serveur uniquement). */
export interface SiteEventInput {
  kind: SiteEventKind
  viewId: string
  sourceRef: string | null
  source: SiteSource
  campaign: string | null
  device: 'mobile' | 'ordinateur'
  seconds: number | null
}

export async function recordSiteEvent(input: SiteEventInput): Promise<void> {
  const admin = createAdminSupabase()
  let listingId: string | null = null
  if (input.sourceRef) {
    const { data } = await admin.from('listings').select('id').eq('source_ref', input.sourceRef).maybeSingle()
    listingId = (data?.id as string | undefined) ?? null
  }
  await admin.from('site_events').insert({
    kind: input.kind,
    view_id: input.viewId,
    listing_id: listingId,
    source_ref: input.sourceRef,
    source: input.source,
    campaign: input.campaign,
    device: input.device,
    seconds: input.seconds,
  })
}

export interface SiteTotals {
  fiches: number
  photos: number
  tel: number
  mail: number
  site: number
  contacts: number
  mobile: number
  medianSeconds: number | null
}
export interface SiteSourceRow {
  source: SiteSource
  fiches: number
  contacts: number
}
export interface SiteDay {
  day: string
  fiches: number
  contacts: number
}
export interface SiteVehicle {
  sourceRef: string
  title: string | null
  slug: string | null
  status: string | null
  fiches: number
  photos: number
  tel: number
  mail: number
  topSource: SiteSource | null
}
export interface SiteSummary {
  since: string
  until: string
  firstEventAt: string | null
  totals: SiteTotals
  sources: SiteSourceRow[]
  days: SiteDay[]
  vehicles: SiteVehicle[]
}

type EventRow = { kind: SiteEventKind; view_id: string; source_ref: string | null; source: SiteSource; device: string; seconds: number | null; created_at: string }

const empty = (): SiteTotals => ({ fiches: 0, photos: 0, tel: 0, mail: 0, site: 0, contacts: 0, mobile: 0, medianSeconds: null })

/** Synthèse de la période (dates AAAA-MM-JJ incluses, heure de Paris approchée par UTC). */
export async function siteEventsSummary(since: string, until: string): Promise<SiteSummary> {
  const admin = createAdminSupabase()
  const rows: EventRow[] = []
  const page = 1000
  for (let from = 0; from < 50_000; from += page) {
    const { data, error } = await admin
      .from('site_events')
      .select('kind, view_id, source_ref, source, device, seconds, created_at')
      .gte('created_at', `${since}T00:00:00Z`)
      .lt('created_at', `${nextDay(until)}T00:00:00Z`)
      .order('created_at', { ascending: true })
      .range(from, from + page - 1)
    if (error) throw new Error(error.message)
    rows.push(...((data ?? []) as EventRow[]))
    if (!data || data.length < page) break
  }
  const { data: first } = await admin.from('site_events').select('created_at').order('created_at', { ascending: true }).limit(1).maybeSingle()

  const totals = empty()
  const bySource = new Map<SiteSource, SiteSourceRow>()
  const byDay = new Map<string, SiteDay>()
  const byVehicle = new Map<string, SiteVehicle & { sources: Map<SiteSource, number> }>()
  const durations: number[] = []
  // Une action comptée une fois par page ouverte : plusieurs clics « Appeler » sur la même fiche = un contact.
  const seen = new Set<string>()

  for (const row of rows) {
    const key = `${row.view_id}:${row.kind}`
    if (row.kind !== 'duree' && seen.has(key)) continue
    seen.add(key)
    const day = row.created_at.slice(0, 10)
    const contact = row.kind === 'tel' || row.kind === 'mail'
    const source = bySource.get(row.source) ?? { source: row.source, fiches: 0, contacts: 0 }
    const dayRow = byDay.get(day) ?? { day, fiches: 0, contacts: 0 }
    const vehicle = row.source_ref
      ? (byVehicle.get(row.source_ref) ?? { sourceRef: row.source_ref, title: null, slug: null, status: null, fiches: 0, photos: 0, tel: 0, mail: 0, topSource: null, sources: new Map<SiteSource, number>() })
      : null
    if (row.kind === 'fiche') {
      totals.fiches += 1
      if (row.device === 'mobile') totals.mobile += 1
      source.fiches += 1
      dayRow.fiches += 1
      if (vehicle) {
        vehicle.fiches += 1
        vehicle.sources.set(row.source, (vehicle.sources.get(row.source) ?? 0) + 1)
      }
    } else if (row.kind === 'photos') {
      totals.photos += 1
      if (vehicle) vehicle.photos += 1
    } else if (row.kind === 'site') {
      totals.site += 1
    } else if (row.kind === 'duree') {
      if (row.seconds != null && row.seconds >= 0) durations.push(Math.min(row.seconds, 1800))
    }
    if (contact) {
      totals.contacts += 1
      source.contacts += 1
      dayRow.contacts += 1
      if (row.kind === 'tel') {
        totals.tel += 1
        if (vehicle) vehicle.tel += 1
      } else {
        totals.mail += 1
        if (vehicle) vehicle.mail += 1
      }
    }
    bySource.set(row.source, source)
    byDay.set(day, dayRow)
    if (vehicle) byVehicle.set(vehicle.sourceRef, vehicle)
  }
  if (durations.length) {
    durations.sort((a, b) => a - b)
    totals.medianSeconds = durations[Math.floor(durations.length / 2)]
  }

  // Tous les jours de la période, même vides, pour un graphique régulier.
  const days: SiteDay[] = []
  const firstDay = (first?.created_at as string | undefined)?.slice(0, 10)
  const start = firstDay && firstDay > since ? firstDay : since
  for (let cursor = start; cursor <= until && days.length < 400; cursor = nextDay(cursor)) days.push(byDay.get(cursor) ?? { day: cursor, fiches: 0, contacts: 0 })

  const vehicles = [...byVehicle.values()]
    .sort((a, b) => b.tel + b.mail - (a.tel + a.mail) || b.fiches - a.fiches)
    .slice(0, 40)
    .map(({ sources, ...vehicle }) => ({ ...vehicle, topSource: [...sources.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null }))
  if (vehicles.length) {
    const { data } = await admin
      .from('listings')
      .select('source_ref, title, slug, status')
      .in(
        'source_ref',
        vehicles.map((item) => item.sourceRef),
      )
    const info = new Map((data ?? []).map((row) => [row.source_ref as string, row]))
    for (const vehicle of vehicles) {
      const row = info.get(vehicle.sourceRef)
      if (row) Object.assign(vehicle, { title: row.title as string, slug: row.slug as string, status: row.status as string })
    }
  }

  return {
    since,
    until,
    firstEventAt: (first?.created_at as string | undefined) ?? null,
    totals,
    sources: [...bySource.values()].sort((a, b) => b.fiches - a.fiches),
    days,
    vehicles,
  }
}

function nextDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}
