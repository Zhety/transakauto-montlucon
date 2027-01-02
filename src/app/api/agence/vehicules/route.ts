import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getAgencySession } from '@/lib/agency-auth'
import type { Listing } from '@/lib/listings'
import { lastEdition, priceDroppedSince, upToDateMessage } from '@/lib/plaquette/edition'
import { proposePriceDropPost } from '@/lib/social'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Actions de la fiche véhicule de l'espace agence (toute l'équipe) :
 *
 *   GET                                                     numéros VO du stock (et retirés < 180 j) pour le formulaire de vente
 *   POST { action: 'relire', listingId }                    relance la lecture des pièces du mandat sur le Mac
 *   POST { action: 'baisse_prix', listingId, previousPrice } prépare une publication « baisse de prix » à valider
 *   POST { action: 'plaquette', listingId }                 dépose une demande de plaquette PDF (produite par le service du Mac) ;
 *                                                           refusée si une plaquette existe et que le prix n'a pas baissé depuis
 */
const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status })

const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('relire'), listingId: z.string().uuid() }),
  z.object({ action: z.literal('baisse_prix'), listingId: z.string().uuid(), previousPrice: z.number().int().positive().max(1_000_000) }),
  z.object({ action: z.literal('plaquette'), listingId: z.string().uuid() }),
])

export async function GET() {
  const session = await getAgencySession()
  if (session.status !== 'ok') return fail('Accès refusé.', 403)
  if (!canWriteLeads) return NextResponse.json({ stock: [] })
  const since = new Date(Date.now() - 180 * 86_400_000).toISOString()
  const { data } = await createAdminSupabase()
    .from('listings')
    .select('source_ref, title, status, brand, model, year, mileage, first_registration')
    .or(`status.eq.active,removed_at.gte.${since}`)
    .order('status')
    .order('source_ref', { ascending: false })
  return NextResponse.json({ stock: data ?? [] })
}

export async function POST(request: NextRequest) {
  const session = await getAgencySession()
  if (session.status !== 'ok') return fail('Accès refusé.', 403)
  if (!canWriteLeads) return fail('Supabase non configuré.', 503)
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return fail('Requête incomplète.')
  const body = parsed.data
  const admin = createAdminSupabase()

  const { data: listing } = await admin.from('listings').select('*').eq('id', body.listingId).maybeSingle()
  if (!listing) return fail('Véhicule introuvable.', 404)
  const typed = listing as Listing

  if (body.action === 'relire') {
    const { data: current } = await admin.from('listing_histories').select('status').eq('listing_id', typed.id).maybeSingle()
    if (current?.status === 'en_cours') return NextResponse.json({ ok: true, status: 'en_cours' })
    const { error } = await admin
      .from('listing_histories')
      .upsert({ listing_id: typed.id, source_ref: typed.source_ref, status: 'a_lire', requested_at: new Date().toISOString(), documents_signature: null, error: null }, { onConflict: 'listing_id' })
    if (error) return fail(error.message, 500)
    return NextResponse.json({ ok: true, status: 'a_lire' })
  }

  if (body.action === 'plaquette') {
    const { data: open } = await admin.from('plaquettes').select('id').eq('ref', typed.source_ref).in('status', ['en_attente', 'en_cours']).limit(1)
    if (open?.length) return NextResponse.json({ ok: true, status: 'en_cours' })
    // Garde-fou : une plaquette déjà faite n'est rééditée que si le prix a baissé depuis.
    const last = await lastEdition(admin, { ref: typed.source_ref })
    const tracked = listing as { price_previous?: number | null; price_changed_at?: string | null }
    if (last && !priceDroppedSince(last, { price: typed.price ?? null, pricePrevious: tracked.price_previous ?? null, priceChangedAt: tracked.price_changed_at ?? null })) return fail(upToDateMessage(last), 409)
    // Lien du mandat s'il est connu (lecture de l'historique) ; sinon le numéro VO, que le service du Mac résout lui-même.
    const { data: history } = await admin.from('listing_histories').select('mandate_url').eq('listing_id', typed.id).maybeSingle()
    const { data: row, error } = await admin
      .from('plaquettes')
      .insert({ url: history?.mandate_url ?? typed.source_ref, ref: typed.source_ref, title: typed.title, status: 'en_attente', requested_by_agency: session.user.id, ...(typed.fees != null ? { road_fees_eur: typed.fees } : {}), ...(typed.price != null ? { price_eur: typed.price } : {}) })
      .select('id')
      .single()
    if (error) return fail(error.message, 500)
    return NextResponse.json({ ok: true, status: 'en_attente', id: row.id })
  }

  if (!typed.price) return fail('Cette annonce n’a pas de prix.')
  if (body.previousPrice <= typed.price) return fail('L’ancien prix doit être supérieur au prix actuel.')
  try {
    const id = await proposePriceDropPost(typed, body.previousPrice, Date.now() % 1000)
    if (!id) return fail('Publication impossible pour cette annonce (photos ou prix manquants).')
    return NextResponse.json({ ok: true, postId: id })
  } catch (cause) {
    return fail(cause instanceof Error ? cause.message : 'Proposition impossible.', 500)
  }
}
