import { z } from 'zod'
import type { AgencyAppointment, AgencySale, AgencyUser } from './agency'
import { loadAgencyActivity } from './agency-activity-server'
import type { Bounds } from './agency-period'
import { type RankingAgency, type RankingShare, buildRanking } from './ranking'
import { SITE } from './site'
import { createAdminSupabase } from './supabase'

/**
 * Classement entre agences. Chaque site calcule ses propres chiffres avec sa
 * clé de service, et les donne aux agences partenaires par une adresse protégée
 * par un jeton commun :
 *
 *   CLASSEMENT_TOKEN        même valeur sur tous les sites qui se comparent
 *   CLASSEMENT_PARTENAIRES  adresses des autres sites, séparées par des virgules
 *                           (ex. https://agence.exemple.com)
 */
export const SHARE_PATH = '/api/agence/classement/partage'

/** Nom court de l'agence dans le classement : le nom du site sans l'enseigne. */
const AGENCY_LABEL = SITE.name.replace(/^transakauto\s+/i, '')

/** Chiffres de cette agence sur la période (lecture avec la clé de service : l'écran est ouvert à toute l'équipe). */
export async function loadOwnRanking(bounds: Bounds): Promise<RankingAgency> {
  const admin = createAdminSupabase()
  const [{ data: users, error: usersError }, { data: sales, error: salesError }, { data: appointments, error: appointmentsError }] = await Promise.all([
    admin.from('agency_users').select('*').order('first_name'),
    admin.from('agency_sales').select('*').eq('draft', false).gte('sold_at', bounds.from).lte('sold_at', bounds.to).limit(5000),
    admin.from('agency_appointments').select('*').gte('scheduled_at', `${bounds.from}T00:00:00`).lte('scheduled_at', `${bounds.to}T23:59:59.999`).limit(5000),
  ])
  const error = usersError ?? salesError ?? appointmentsError
  if (error) throw new Error(error.message)
  const team = (users ?? []) as AgencyUser[]
  const activity = await loadAgencyActivity(team)
  return buildRanking(AGENCY_LABEL, team, (sales ?? []) as AgencySale[], (appointments ?? []) as AgencyAppointment[], activity, bounds)
}

const count = z.number().finite().min(0)
const figuresShape = {
  sales: count,
  revenueHt: z.number().finite(),
  warranties: count,
  reviews: count,
  reviewsPossible: count,
  starsSum: count,
  starsCount: count,
  mandates: count,
  mandatesDecided: count,
  leads: count,
  leadsHandled: count,
  leadsRdv: count,
  plaquettes: count,
}
const shareSchema = z.object({
  version: z.literal(1),
  from: z.string(),
  to: z.string(),
  agency: z.string().min(1).max(60),
  sellers: z.array(z.object({ id: z.string().min(1).max(80), name: z.string().min(1).max(120), ...figuresShape })).max(200),
  totals: z.object(figuresShape),
})

function partners(): string[] {
  return (process.env.CLASSEMENT_PARTENAIRES ?? '')
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter((item) => /^https:\/\//.test(item))
}

/** Chiffres des agences partenaires ; une agence qui ne répond pas est comptée dans `missing`, sans bloquer l'écran. */
export async function loadPartnerRankings(bounds: Bounds): Promise<{ agencies: RankingAgency[]; missing: number }> {
  const token = process.env.CLASSEMENT_TOKEN
  const urls = partners()
  if (!token || urls.length === 0) return { agencies: [], missing: 0 }
  const results = await Promise.all(
    urls.map(async (base): Promise<RankingAgency | null> => {
      try {
        const response = await fetch(`${base}${SHARE_PATH}?from=${bounds.from}&to=${bounds.to}`, {
          headers: { authorization: `Bearer ${token}` },
          cache: 'no-store',
          signal: AbortSignal.timeout(9000),
        })
        if (!response.ok) return null
        const share: RankingShare = shareSchema.parse(await response.json())
        return { agency: share.agency, sellers: share.sellers, totals: share.totals }
      } catch {
        return null
      }
    }),
  )
  const agencies = results.filter((item): item is RankingAgency => item !== null)
  return { agencies, missing: urls.length - agencies.length }
}
