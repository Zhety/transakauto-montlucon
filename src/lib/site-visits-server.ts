import { createHash } from 'node:crypto'
import { parisToUtc } from './rdv'
import type { SiteSource } from './site-events'
import type { VisitDevice, VisitPeriod, VisitSite, VisitStats } from './site-visits'
import { createAdminSupabase } from './supabase'

/** Enregistrement et synthèse des pages vues (serveur uniquement). */

const paris = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })
/** Jour de Paris, AAAA-MM-JJ. */
export const parisDay = (date: Date = new Date()) => paris.format(date)

const shiftDay = (day: string, days: number) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/**
 * Empreinte du visiteur pour la journée : non réversible, différente chaque
 * jour. Ni l'adresse IP ni le navigateur ne sont enregistrés, seulement ce
 * condensé, qui relie les pages vues par un même visiteur le même jour.
 */
export function visitorOfTheDay(ip: string, userAgent: string, day: string = parisDay()): string {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? 'mesure-audience'
  return createHash('sha256').update(`${secret}|${day}|${ip}|${userAgent}`).digest('hex').slice(0, 20)
}

export interface VisitInput {
  visitor: string
  site: VisitSite
  path: string
  source: SiteSource
  referrerHost: string | null
  campaign: string | null
  device: VisitDevice
  country: string | null
  city: string | null
}

export async function recordVisit(input: VisitInput): Promise<void> {
  await createAdminSupabase().from('site_visits').insert({
    visitor: input.visitor,
    site: input.site,
    path: input.path,
    source: input.source,
    referrer_host: input.referrerHost,
    campaign: input.campaign,
    device: input.device,
    country: input.country,
    city: input.city,
  })
}

/** Premier et dernier jour (de Paris) d'une période. */
export function visitRange(period: VisitPeriod, today: string = parisDay()): { since: string; until: string } {
  if (period === 'hier') return { since: shiftDay(today, -1), until: shiftDay(today, -1) }
  if (period === '7j') return { since: shiftDay(today, -6), until: today }
  if (period === '30j') return { since: shiftDay(today, -29), until: today }
  return { since: today, until: today }
}

/** Bornes d'une période : jours de Paris, et instants correspondants pour la base. */
export function visitWindow(period: VisitPeriod): { since: string; until: string; from: string; to: string } {
  const { since, until } = visitRange(period)
  return { since, until, from: parisToUtc(since, '00:00').toISOString(), to: parisToUtc(shiftDay(until, 1), '00:00').toISOString() }
}

/** Les jours sans visite n'existent pas dans la base : on les ajoute à zéro pour le graphique. */
export function withEveryDay(stats: VisitStats, since: string, until: string): VisitStats & { since: string; until: string } {
  const byDay = new Map(stats.days.map((day) => [day.day, day]))
  const days: VisitStats['days'] = []
  for (let day = since; day <= until; day = shiftDay(day, 1)) days.push(byDay.get(day) ?? { day, visitors: 0, views: 0 })
  return { ...stats, days, since, until }
}

export async function visitStats(period: VisitPeriod): Promise<VisitStats & { since: string; until: string }> {
  const { since, until, from, to } = visitWindow(period)
  const { data, error } = await createAdminSupabase().rpc('site_visit_stats', { p_from: from, p_to: to })
  if (error) throw new Error(error.message)
  return withEveryDay(data as VisitStats, since, until)
}
