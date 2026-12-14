import type { Bounds } from './agency-period'
import type { LeadStatus } from './leads-board'

/**
 * Activité des commerciaux hors ventes : leads du tableau `leads.` et plaquettes PDF,
 * ramenés à l'identifiant `agency_users` du commercial (voir loadAgencyActivity).
 */
export type ActivityLead = { status: LeadStatus; user_id: string | null; created_at: string }
export type ActivityPlaquette = { user_id: string | null; created_at: string; ready: boolean }
export type AgencyActivity = { leads: ActivityLead[]; plaquettes: ActivityPlaquette[] }

export const EMPTY_ACTIVITY: AgencyActivity = { leads: [], plaquettes: [] }

export type LeadStats = {
  /** Leads reçus (affectés au commercial, ou tous pour l'agence). */
  leads: number
  /** Leads sortis de « À traiter ». */
  handled: number
  /** Réponses obtenues : RDV pris, RDV refusé, ou rappel convenu. */
  answered: number
  rdv: number
  noRdv: number
  callback: number
  /** « Ne répond pas ». */
  noAnswer: number
  /** Encore « À traiter ». */
  pending: number
  /** Plaquettes PDF produites (prêtes). */
  plaquettes: number
  /** Plaquettes demandées mais pas encore prêtes (ou en erreur). */
  plaquettesPending: number
}

const dayOf = (iso: string) => iso.slice(0, 10)
export const inBounds = (iso: string, bounds: Bounds) => dayOf(iso) >= bounds.from && dayOf(iso) <= bounds.to

/** Statistiques d'un commercial (`userId`) ou de toute l'agence (`null`) sur une période. */
export function leadStats(activity: AgencyActivity, bounds: Bounds, userId: string | null): LeadStats {
  const leads = activity.leads.filter((lead) => inBounds(lead.created_at, bounds) && (userId === null || lead.user_id === userId))
  const plaquettes = activity.plaquettes.filter((item) => inBounds(item.created_at, bounds) && (userId === null || item.user_id === userId))
  const count = (status: LeadStatus) => leads.filter((lead) => lead.status === status).length
  const rdv = count('oui_rdv')
  const noRdv = count('non_rdv')
  const callback = count('a_rappeler')
  const pending = count('a_traiter')
  return {
    leads: leads.length,
    handled: leads.length - pending,
    answered: rdv + noRdv + callback,
    rdv,
    noRdv,
    callback,
    noAnswer: count('ne_repond_pas'),
    pending,
    plaquettes: plaquettes.filter((item) => item.ready).length,
    plaquettesPending: plaquettes.filter((item) => !item.ready).length,
  }
}

/** Taux de réponse : réponses / leads traités. */
export function answerRate(stats: LeadStats): number | null {
  return stats.handled ? stats.answered / stats.handled : null
}
