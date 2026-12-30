/**
 * Onglet « Classement » : les chiffres commerciaux de chaque commercial, de
 * cette agence et des agences partenaires, visibles par toute l'équipe.
 * Uniquement des chiffres d'activité : ni commission, ni charges, ni rentabilité,
 * aucun nom de client. Module sans import serveur, utilisé côté client.
 */
import { type AgencyAppointment, type AgencySale, type AgencyUser, agencyUserName, computeSale, isSeller, mandateStat, reviewStat } from './agency'
import { type AgencyActivity, leadStats } from './agency-activity'
import { type Bounds, inPeriod } from './agency-period'

/** Chiffres d'un commercial ou d'une agence sur une période. */
export interface RankingFigures {
  /** Ventes validées (brouillons exclus). */
  sales: number
  /** Chiffre d'affaires HT : intermédiation + mise à la route + marge garantie. */
  revenueHt: number
  /** Ventes avec une extension de garantie. */
  warranties: number
  /** Avis Google obtenus, sur deux possibles par vente, et somme des étoiles (pour la note moyenne). */
  reviews: number
  reviewsPossible: number
  starsSum: number
  starsCount: number
  /** Entrées en mandat sur les rendez-vous call center dont l'issue est connue. */
  mandates: number
  mandatesDecided: number
  /** Leads du tableau : reçus, traités, rendez-vous pris. */
  leads: number
  leadsHandled: number
  leadsRdv: number
  /** Plaquettes PDF produites. */
  plaquettes: number
}

export interface RankingSeller extends RankingFigures {
  id: string
  name: string
}

export interface RankingAgency {
  /** Nom court de l'agence (« Montluçon »). */
  agency: string
  sellers: RankingSeller[]
  /** Toute l'agence, y compris ce qui n'est rattaché à aucun commercial de la liste. */
  totals: RankingFigures
}

/** Ce que l'adresse d'échange renvoie à une agence partenaire. */
export interface RankingShare extends RankingAgency {
  version: 1
  from: string
  to: string
}

/** Réponse de l'écran : cette agence d'abord, puis les partenaires qui ont répondu. */
export interface RankingResponse {
  from: string
  to: string
  agencies: (RankingAgency & { own: boolean })[]
  /** Partenaires configurés qui n'ont pas répondu. */
  missing: number
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

/** Bornes `from` / `to` d'une requête, ou null si elles sont absentes ou incohérentes. */
export function parseBounds(from: string | null, to: string | null): Bounds | null {
  if (!from || !to || !ISO_DAY.test(from) || !ISO_DAY.test(to)) return null
  if (Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to)) || from > to) return null
  return { from, to }
}

function saleFigures(sales: AgencySale[]): Pick<RankingFigures, 'sales' | 'revenueHt' | 'warranties' | 'reviews' | 'reviewsPossible' | 'starsSum' | 'starsCount'> {
  const reviews = reviewStat(sales)
  const starsCount = reviews.count
  return {
    sales: sales.length,
    revenueHt: sales.reduce((sum, sale) => sum + computeSale(sale).revenueHt, 0),
    warranties: sales.filter((sale) => Number(sale.warranty_extension) > 0).length,
    reviews: reviews.count,
    reviewsPossible: reviews.total,
    starsSum: reviews.averageStars === null ? 0 : reviews.averageStars * starsCount,
    starsCount: reviews.averageStars === null ? 0 : starsCount,
  }
}

/**
 * Chiffres de l'agence sur la période, avec les mêmes règles que le tableau de
 * bord : brouillons exclus, une vente scindée compte pour celui qui l'a saisie,
 * les commerciaux actifs sans vente figurent à zéro.
 */
export function buildRanking(agency: string, users: AgencyUser[], allSales: AgencySale[], allAppointments: AgencyAppointment[], activity: AgencyActivity, bounds: Bounds): RankingAgency {
  const sales = allSales.filter((sale) => !sale.draft && inPeriod(sale, bounds))
  const appointments = allAppointments.filter((item) => inPeriod({ sold_at: item.scheduled_at.slice(0, 10) }, bounds))
  const byId = new Map(users.map((user) => [user.id, user]))

  const own = new Map<string, AgencySale[]>()
  for (const sale of sales) {
    own.set(sale.seller_id, [...(own.get(sale.seller_id) ?? []), sale])
    if (sale.split_with && !own.has(sale.split_with)) own.set(sale.split_with, [])
  }
  for (const user of users) if (user.active && isSeller(user) && !own.has(user.id)) own.set(user.id, [])

  const figures = (list: AgencySale[], userId: string | null): RankingFigures => {
    const mandate = mandateStat(appointments.filter((item) => userId === null || item.seller_id === userId))
    const leads = leadStats(activity, bounds, userId)
    return {
      ...saleFigures(list),
      mandates: mandate.count,
      mandatesDecided: mandate.total,
      leads: leads.leads,
      leadsHandled: leads.handled,
      leadsRdv: leads.rdv,
      plaquettes: leads.plaquettes,
    }
  }

  return {
    agency,
    sellers: [...own.entries()].map(([id, list]) => ({ id, name: byId.get(id) ? agencyUserName(byId.get(id)!) : 'Compte retiré', ...figures(list, id) })),
    totals: figures(sales, null),
  }
}

/** Somme de plusieurs lots de chiffres (ligne « Total »). */
export function sumFigures(list: RankingFigures[]): RankingFigures {
  const zero: RankingFigures = { sales: 0, revenueHt: 0, warranties: 0, reviews: 0, reviewsPossible: 0, starsSum: 0, starsCount: 0, mandates: 0, mandatesDecided: 0, leads: 0, leadsHandled: 0, leadsRdv: 0, plaquettes: 0 }
  for (const item of list) for (const key of Object.keys(zero) as (keyof RankingFigures)[]) zero[key] += item[key]
  return zero
}

export type RankingKey = 'sales' | 'revenueHt' | 'averageHt' | 'warranties' | 'reviews' | 'mandates' | 'leadsHandled' | 'leadsRdv' | 'plaquettes'

export const RANKING_KEYS: { key: RankingKey; label: string }[] = [
  { key: 'sales', label: 'Ventes' },
  { key: 'revenueHt', label: 'CA HT' },
  { key: 'averageHt', label: 'Marge HT moyenne' },
  { key: 'warranties', label: 'Garanties' },
  { key: 'reviews', label: 'Avis Google' },
  { key: 'mandates', label: 'Mandats' },
  { key: 'leadsHandled', label: 'Leads traités' },
  { key: 'leadsRdv', label: 'RDV pris' },
  { key: 'plaquettes', label: 'Plaquettes' },
]

/** Marge HT moyenne par vente : le chiffre d'affaires HT divisé par le nombre de ventes (0 sans vente). */
export const averageHt = (row: RankingFigures): number => (row.sales > 0 ? row.revenueHt / row.sales : 0)

/** Valeur d'un critère pour une ligne. */
export const rankingValue = (row: RankingFigures, key: RankingKey): number => (key === 'averageHt' ? averageHt(row) : row[key])

/** Classe du plus grand au plus petit sur le critère ; à égalité, même rang, puis le chiffre d'affaires départage l'ordre. */
export function rankBy<T extends RankingFigures>(rows: T[], key: RankingKey): (T & { rank: number })[] {
  const sorted = [...rows].sort((a, b) => rankingValue(b, key) - rankingValue(a, key) || b.revenueHt - a.revenueHt || b.sales - a.sales)
  let rank = 0
  return sorted.map((row, index) => {
    if (index === 0 || rankingValue(row, key) !== rankingValue(sorted[index - 1], key)) rank = index + 1
    return { ...row, rank }
  })
}
