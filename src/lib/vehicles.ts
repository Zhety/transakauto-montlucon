import { type Listing, formatKm, formatPrice, shortTitle } from '@/lib/listings'
import type { HistoryOutput } from '@/lib/plaquette/agent'
import { SITE } from '@/lib/site'

/**
 * Onglet « Véhicules » de l'espace agence : le stock du site annonces, avec
 * l'historique d'entretien lu sur le mandat mytransak (migration 033).
 *
 * La lecture des pièces se fait sur le Mac de l'agence par le service
 * « plaquettes » (Claude Code, abonnement) : le serveur ne fait que stocker le
 * résumé, déjà débarrassé de toute coordonnée du client, et le texte prêt à
 * copier pour un acheteur. Ce module ne contient rien de serveur : les
 * composants client l'utilisent aussi.
 */
export type HistoryStatus = 'a_lire' | 'en_cours' | 'prete' | 'sans_piece' | 'erreur'

export const HISTORY_STATUS_LABELS: Record<HistoryStatus, string> = {
  a_lire: 'À lire',
  en_cours: 'Lecture en cours',
  prete: 'Historique prêt',
  sans_piece: 'Aucune pièce sur le mandat',
  erreur: 'Erreur de lecture',
}

export interface HistoryDocument {
  id: string
  kind: 'controle_technique' | 'entretien' | 'autre'
  label: string
  filename: string
  sentOn: string | null
}

export interface ListingHistory {
  listing_id: string
  source_ref: string
  mandate_id: string | null
  mandate_url: string | null
  status: HistoryStatus
  documents: HistoryDocument[]
  documents_signature: string | null
  history: HistoryOutput | null
  summary_text: string | null
  requested_at: string
  started_at: string | null
  read_at: string | null
  checked_at: string | null
  error: string | null
  agent: string | null
  updated_at: string
}

export interface ListingPriceChange {
  id: number
  listing_id: string
  old_price: number | null
  new_price: number | null
  changed_at: string
}

/** Ce que la liste des véhicules affiche pour chaque voiture. */
/** Vente de l'espace agence rattachée à un numéro VO. */
export type VehicleSale = { id: string; sold_at: string; draft: boolean; seller_name: string | null }

/** Plaquette PDF demandée pour un numéro VO (file `plaquettes`). */
export type VehiclePlaquette = { id: string; created_at: string; status: 'en_attente' | 'en_cours' | 'prete' | 'erreur'; error: string | null; download_url: string | null }

/** Plaquette envoyée par e-mail à un contact d'un site d'annonces (réponse automatique). */
export type VehiclePlaquetteSend = { sent_at: string; trial: boolean; source: string }

export type VehicleRow = Pick<
  Listing,
  'id' | 'source_ref' | 'slug' | 'title' | 'brand' | 'model' | 'price' | 'mileage' | 'year' | 'energy' | 'transmission' | 'color' | 'photos' | 'status' | 'first_seen_at' | 'removed_at'
> & {
  price_previous: number | null
  price_changed_at: string | null
  history_status: HistoryStatus | null
  history_read_at: string | null
  history_items: number
  /** Date de la vente saisie dans l'espace agence avec ce numéro VO, s'il y en a une. */
  sold_at: string | null
  /** Une plaquette PDF prête existe pour ce véhicule. */
  plaquette_ready: boolean
  /** Nombre de plaquettes envoyées par e-mail (réponses aux contacts des sites d'annonces). */
  plaquette_sends: number
}

const favorable = (result: string) => /favorable/i.test(result) && !/d[ée]favorable/i.test(result)

/**
 * Texte de l'historique prêt à coller dans un message à un acheteur (Leboncoin,
 * e-mail…). Faits techniques, dates, kilométrages et montants : jamais de nom,
 * d'adresse ni d'immatriculation (le résumé est déjà nettoyé en amont).
 */
export function historySummaryText(listing: Pick<Listing, 'title'>, history: HistoryOutput | null): string {
  if (!history || (!history.inspection && !history.maintenance)) return ''
  const lines: string[] = [`Historique d'entretien – ${shortTitle(listing)}`, '']

  const inspection = history.inspection
  if (inspection && (inspection.date || inspection.result)) {
    const head = [`Contrôle technique${inspection.date ? ` du ${inspection.date}` : ''} : ${inspection.result || 'réalisé'}`]
    if (inspection.validUntil) head.push(`valable jusqu'au ${inspection.validUntil}`)
    if (inspection.mileage) head.push(`${inspection.mileage} au compteur`)
    lines.push(`${head.join(', ')}.`)
    if (inspection.remarks.length) lines.push(`Points relevés : ${inspection.remarks.join(' ; ')}.`)
    else if (favorable(inspection.result)) lines.push('Aucune défaillance relevée.')
    lines.push('')
  }

  const maintenance = history.maintenance
  if (maintenance && (maintenance.items.length || maintenance.note)) {
    lines.push('Entretien, factures à l’appui :')
    for (const item of maintenance.items) {
      const when = [item.date, item.mileage].filter(Boolean).join(' – ')
      const amount = item.amountEur ? ` – ${formatPrice(item.amountEur)}` : ''
      lines.push(`• ${when ? `${when} : ` : ''}${item.work}${amount}`)
    }
    if (maintenance.note) lines.push(maintenance.note)
    lines.push('')
  }

  lines.push(`Garantie 3 mois incluse, paiement sécurisé, essai sur rendez-vous à l'agence Transakauto de Montluçon. ${SITE.phoneDisplay}`)
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** Ligne courte « 12 345 km · 2019 · Diesel · Automatique ». */
export function vehicleFacts(listing: Pick<Listing, 'mileage' | 'year' | 'energy' | 'transmission'>): string {
  return [listing.mileage != null ? formatKm(listing.mileage) : null, listing.year ? String(listing.year) : null, listing.energy, listing.transmission]
    .filter(Boolean)
    .join(' · ')
}

/** Baisse en pourcentage, arrondie, ou null si rien n'a baissé. */
export function priceDropPercent(previous: number | null | undefined, current: number | null | undefined): number | null {
  if (!previous || !current || current >= previous) return null
  return Math.round(((previous - current) / previous) * 100)
}
