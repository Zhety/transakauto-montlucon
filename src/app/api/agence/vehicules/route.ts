import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getAgencySession } from '@/lib/agency-auth'
import type { Listing } from '@/lib/listings'
import { proposePriceDropPost } from '@/lib/social'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Actions de la fiche véhicule de l'espace agence (toute l'équipe) :
 *
 *   POST { action: 'relire', listingId }                    relance la lecture des pièces du mandat sur le Mac
 *   POST { action: 'baisse_prix', listingId, previousPrice } prépare une publication « baisse de prix » à valider
 */
const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status })

const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('relire'), listingId: z.string().uuid() }),
  z.object({ action: z.literal('baisse_prix'), listingId: z.string().uuid(), previousPrice: z.number().int().positive().max(1_000_000) }),
])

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
