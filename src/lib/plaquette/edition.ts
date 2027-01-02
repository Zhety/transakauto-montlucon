import type { createAdminSupabase } from '@/lib/supabase'

type Admin = ReturnType<typeof createAdminSupabase>

/**
 * Règles communes à toutes les demandes de plaquette (tableau des leads, fiche
 * du véhicule, réponse automatique aux contacts des sites d'annonces) :
 *
 *  - les frais d'intermédiation sont ceux de l'annonce du véhicule, personne ne
 *    les saisit ; si l'annonce n'est pas connue du site, la plaquette reprend
 *    ceux de la fiche du mandat ;
 *  - une plaquette déjà faite n'est rééditée que si le prix du véhicule a baissé
 *    depuis sa dernière édition.
 *
 * Serveur uniquement.
 */
export interface EditionVehicle {
  ref: string
  title: string | null
  price: number | null
  fees: number | null
  pricePrevious: number | null
  priceChangedAt: string | null
  mandateUrl: string | null
}

export interface EditionLast {
  id: string
  created_at: string
  finished_at: string | null
  price_eur: number | null
  pdf_path: string
  pdf_filename: string | null
}

const LISTING = 'id, source_ref, title, price, fees, price_previous, price_changed_at'
const LAST = 'id, created_at, finished_at, price_eur, pdf_path, pdf_filename, url'

/** Le numéro de mandat d'un lien mytransak, exactement (12 ne doit pas prendre 123). */
const sameMandate = (url: string, mandateId: string) => new RegExp(`/mandat/${mandateId}(?!\\d)`).test(url)

/** Véhicule d'une demande, retrouvé par son numéro VO ou, à défaut, par le numéro du mandat. */
export async function editionVehicle(admin: Admin, by: { ref?: string | null; mandateId?: string | null }): Promise<EditionVehicle | null> {
  let ref = by.ref ?? null
  let mandateUrl: string | null = null
  if (!ref && by.mandateId) {
    const { data: history } = await admin.from('listing_histories').select('source_ref, mandate_url').eq('mandate_id', by.mandateId).limit(1).maybeSingle()
    ref = (history?.source_ref as string | null | undefined) ?? null
    mandateUrl = (history?.mandate_url as string | null | undefined) ?? null
    if (!ref) {
      // Mandat jamais lu par le service de l'historique : une plaquette déjà faite avec ce lien donne le numéro VO.
      const { data: rows } = await admin.from('plaquettes').select('ref, url').ilike('url', `%/mandat/${by.mandateId}%`).not('ref', 'is', null).order('created_at', { ascending: false }).limit(20)
      ref = ((rows ?? []).find((row) => sameMandate(row.url as string, by.mandateId!))?.ref as string | undefined) ?? null
    }
  }
  if (!ref) return null
  const { data: listing } = await admin.from('listings').select(LISTING).eq('source_ref', ref).maybeSingle()
  if (!listing) return null
  if (!mandateUrl) {
    const { data: history } = await admin.from('listing_histories').select('mandate_url').eq('listing_id', listing.id as string).maybeSingle()
    mandateUrl = (history?.mandate_url as string | null | undefined) ?? null
  }
  return {
    ref,
    title: (listing.title as string | null) ?? null,
    price: (listing.price as number | null) ?? null,
    fees: (listing.fees as number | null) ?? null,
    pricePrevious: (listing.price_previous as number | null) ?? null,
    priceChangedAt: (listing.price_changed_at as string | null) ?? null,
    mandateUrl,
  }
}

/** Dernière plaquette prête du véhicule, par numéro VO ou par numéro de mandat. */
export async function lastEdition(admin: Admin, by: { ref?: string | null; mandateId?: string | null }): Promise<EditionLast | null> {
  const found: (EditionLast & { url?: string })[] = []
  if (by.ref) {
    const { data } = await admin.from('plaquettes').select(LAST).eq('ref', by.ref).eq('status', 'prete').not('pdf_path', 'is', null).order('created_at', { ascending: false }).limit(1)
    found.push(...((data ?? []) as unknown as EditionLast[]))
  }
  if (by.mandateId) {
    const { data } = await admin.from('plaquettes').select(LAST).ilike('url', `%/mandat/${by.mandateId}%`).eq('status', 'prete').not('pdf_path', 'is', null).order('created_at', { ascending: false }).limit(20)
    const match = ((data ?? []) as unknown as (EditionLast & { url: string })[]).find((row) => sameMandate(row.url, by.mandateId!))
    if (match) found.push(match)
  }
  found.sort((a, b) => b.created_at.localeCompare(a.created_at))
  return found[0] ?? null
}

/**
 * Le prix du véhicule a-t-il baissé depuis cette édition ? Le prix est noté sur
 * chaque demande ; pour les plaquettes plus anciennes, on se fie à la dernière
 * baisse relevée sur l'annonce.
 */
export function priceDroppedSince(last: Pick<EditionLast, 'created_at' | 'finished_at' | 'price_eur'>, vehicle: Pick<EditionVehicle, 'price' | 'pricePrevious' | 'priceChangedAt'> | null): boolean {
  if (!vehicle || vehicle.price == null) return false
  if (last.price_eur != null) return vehicle.price < last.price_eur
  if (!vehicle.priceChangedAt || vehicle.pricePrevious == null) return false
  return Date.parse(vehicle.priceChangedAt) > Date.parse(last.finished_at ?? last.created_at) && vehicle.price < vehicle.pricePrevious
}

/** Phrase affichée quand la demande est refusée parce que la plaquette est à jour. */
export function upToDateMessage(last: Pick<EditionLast, 'created_at' | 'finished_at'>): string {
  const day = new Date(last.finished_at ?? last.created_at).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' })
  return `La plaquette de ce véhicule est déjà faite (édition du ${day}) et son prix n’a pas baissé depuis : pas de nouvelle édition.`
}
