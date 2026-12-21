import { NextResponse } from 'next/server'
import { buyerRequestSchema, type BuyerRequestVehicle } from '@/lib/buyer-request'
import { formatPrice, listingName, listingUrl } from '@/lib/listings'
import { fetchListingByRef } from '@/lib/listings-data'
import { sendBuyerRequestEmail } from '@/lib/mail'
import { SITE } from '@/lib/site'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Demande faite depuis une fiche véhicule : « Réserver ce véhicule » ou
 * « Plaquette PDF de ce véhicule ». Le visiteur laisse ses coordonnées,
 * l'agence reçoit un e-mail et traite à la main (rappel pour la réservation,
 * envoi de la plaquette par e-mail et SMS). Aucun envoi automatique au
 * visiteur.
 *
 *   POST { kind, sourceRef, firstName, lastName, email, phone, consent }  → { ok }
 */
export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ ok: false, errors: ['Requête invalide'] }, { status: 400 })
  }

  const parsed = buyerRequestSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ ok: false, errors: parsed.error.issues.map((issue) => issue.message) }, { status: 422 })
  }
  const demand = parsed.data

  // Robot : on répond « ok » pour ne pas lui indiquer ce qui l'a démasqué.
  if (demand.website) return NextResponse.json({ ok: true })

  // Le nom et le prix viennent de la base, jamais du navigateur. Une base
  // indisponible ne doit pas faire perdre la demande : la référence suffit à
  // l'agence pour retrouver la voiture.
  let vehicle: BuyerRequestVehicle = { name: `Véhicule réf. ${demand.sourceRef}`, ref: demand.sourceRef, price: null, url: null }
  try {
    const listing = await fetchListingByRef(demand.sourceRef)
    if (listing) {
      vehicle = { name: listingName(listing), ref: listing.source_ref, price: listing.price == null ? null : formatPrice(listing.price), url: listingUrl(listing) }
    }
  } catch (error) {
    console.error('[demande acheteur] lecture de l’annonce échouée', error)
  }

  // Le mail est le seul canal : s'il ne part pas, le visiteur doit le savoir
  // et pouvoir appeler.
  const mail = await sendBuyerRequestEmail(demand, vehicle)
  if (!mail.sent) {
    return NextResponse.json({ ok: false, errors: [`L'envoi a échoué. Appelez l'agence au ${SITE.phoneDisplay}.`] }, { status: 502 })
  }
  return NextResponse.json({ ok: true })
}
