import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { agencyUserName } from '@/lib/agency'
import { getAgencySession } from '@/lib/agency-auth'
import type { Listing } from '@/lib/listings'
import { metaAdsConfigured } from '@/lib/meta-ads'
import { type SocialChannel, type SocialPost, type SocialPostWithListing, amendSocialPost, buildSocialText, pickPhotos, proposePriceDropPost, publishSocialPost, seedFor } from '@/lib/social'
import { createAdminSupabase } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * File de validation des publications Facebook / Instagram (toute l'équipe de l'agence).
 *
 *   GET  ?count=1                 → { pending }
 *   GET                           → { posts, candidates, vehicles, configured }
 *   POST { action: 'proposer', listingId }            nouveauté
 *   POST { action: 'baisse_prix', listingId, previousPrice }
 *   POST { action: 'texte', id }                      autre variante de texte
 *   POST { action: 'enregistrer', id, text, photos, channels }
 *   POST { action: 'ignorer', id }
 *   POST { action: 'publier', id, text, photos, channels }
 *   POST { action: 'modifier', id, text, photos, channels, apply }   après publication : Facebook corrigé sur place, Instagram supprimé puis republié
 */
const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status })

const LISTING_FIELDS = 'id, title, slug, price, photos, status, brand, model, source_ref, year, mileage, energy, transmission, color, din_power, fees, equipment'

async function teamSession() {
  const session = await getAgencySession()
  return session.status === 'ok' ? session : null
}

async function loadPost(id: string): Promise<SocialPostWithListing | null> {
  const { data } = await createAdminSupabase().from('social_posts').select(`*, listing:listings(${LISTING_FIELDS})`).eq('id', id).maybeSingle()
  return (data as SocialPostWithListing | null) ?? null
}

export async function GET(request: NextRequest) {
  if (!(await teamSession())) return fail('Accès refusé.', 403)
  const admin = createAdminSupabase()
  if (request.nextUrl.searchParams.get('count')) {
    const { count } = await admin.from('social_posts').select('id', { count: 'exact', head: true }).eq('status', 'a_valider')
    return NextResponse.json({ pending: count ?? 0 })
  }
  const [{ data: posts, error }, { data: listings }] = await Promise.all([
    admin.from('social_posts').select(`*, listing:listings(${LISTING_FIELDS})`).order('created_at', { ascending: false }).limit(200),
    admin.from('listings').select('id, title, slug, price, photos, first_seen_at').eq('status', 'active').order('first_seen_at', { ascending: false }),
  ])
  if (error) return fail(error.message, 500)
  const taken = new Set((posts ?? []).filter((post) => post.kind === 'nouveaute').map((post) => post.listing_id as string))
  const candidates = (listings ?? [])
    .filter((listing) => !taken.has(listing.id as string) && (listing.photos as string[]).length > 0)
    .map((listing) => ({ id: listing.id, title: listing.title, slug: listing.slug, price: listing.price, first_seen_at: listing.first_seen_at }))
  const vehicles = (listings ?? [])
    .filter((listing) => (listing.photos as string[]).length > 0)
    .map((listing) => ({ id: listing.id, title: listing.title, slug: listing.slug, price: listing.price, first_seen_at: listing.first_seen_at }))
  return NextResponse.json({ posts: posts ?? [], candidates, vehicles, configured: metaAdsConfigured })
}

const channelSchema = z.enum(['facebook', 'instagram'])
const draftSchema = z.object({
  text: z.string().trim().min(10).max(5000),
  photos: z.array(z.string().url()).min(1).max(10),
  channels: z.array(channelSchema).min(1),
})
const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('proposer'), listingId: z.string().uuid() }),
  z.object({ action: z.literal('baisse_prix'), listingId: z.string().uuid(), previousPrice: z.number().int().positive().max(1_000_000) }),
  z.object({ action: z.literal('texte'), id: z.string().uuid() }),
  z.object({ action: z.literal('enregistrer'), id: z.string().uuid() }).merge(draftSchema),
  z.object({ action: z.literal('ignorer'), id: z.string().uuid() }),
  z.object({ action: z.literal('publier'), id: z.string().uuid() }).merge(draftSchema),
  z.object({ action: z.literal('modifier'), id: z.string().uuid(), apply: z.array(channelSchema).min(1) }).merge(draftSchema),
])

export async function POST(request: NextRequest) {
  const session = await teamSession()
  if (!session) return fail('Accès refusé.', 403)
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return fail('Requête incomplète.')
  const body = parsed.data
  const admin = createAdminSupabase()
  const who = agencyUserName(session.user)
  const now = new Date().toISOString()

  if (body.action === 'proposer') {
    const { data: listing } = await admin.from('listings').select('*').eq('id', body.listingId).maybeSingle()
    if (!listing) return fail('Annonce introuvable.', 404)
    const typed = listing as Listing
    const seed = seedFor(typed, Date.now() % 1000)
    const text = buildSocialText(typed, seed)
    const row = { listing_id: typed.id, kind: 'nouveaute', status: 'a_valider', text, proposed_text: text, text_source: 'modele', text_edited_at: null, agent_note: null, photos: pickPhotos(typed.photos), seed, error: null, decided_at: null, decided_by: null, new_price: typed.price }
    const { data: existing } = await admin.from('social_posts').select('id').eq('listing_id', typed.id).eq('kind', 'nouveaute').maybeSingle()
    const { data, error } = existing
      ? await admin.from('social_posts').update(row).eq('id', existing.id as string).select('id').single()
      : await admin.from('social_posts').insert(row).select('id').single()
    if (error) return fail(error.message, 500)
    return NextResponse.json({ post: await loadPost(data.id as string) })
  }

  if (body.action === 'baisse_prix') {
    const { data: listing } = await admin.from('listings').select('*').eq('id', body.listingId).maybeSingle()
    if (!listing) return fail('Annonce introuvable.', 404)
    const typed = listing as Listing
    if (!typed.price) return fail('Cette annonce n’a pas de prix.')
    if (body.previousPrice <= typed.price) return fail('L’ancien prix doit être supérieur au prix actuel.')
    try {
      const id = await proposePriceDropPost(typed, body.previousPrice, Date.now() % 1000)
      if (!id) return fail('Publication impossible pour cette annonce (photos manquantes).')
      return NextResponse.json({ post: await loadPost(id) })
    } catch (cause) {
      return fail(cause instanceof Error ? cause.message : 'Proposition impossible.', 500)
    }
  }

  const post = await loadPost(body.id)
  if (!post) return fail('Publication introuvable.', 404)

  if (body.action === 'texte') {
    const seed = seedFor(post.listing as unknown as Listing, (post.seed % 1000) + 1 + Math.floor(Math.random() * 50))
    const { data: listing } = await admin.from('listings').select('*').eq('id', post.listing_id).single()
    const text = buildSocialText(listing as Listing, seed, post.kind, post.previous_price)
    const { error } = await admin.from('social_posts').update({ text, seed, proposed_text: text, text_source: 'modele', text_edited_at: null }).eq('id', post.id)
    if (error) return fail(error.message, 500)
    return NextResponse.json({ post: { ...post, text, seed, proposed_text: text, text_source: 'modele' as const, text_edited_at: null } })
  }

  if (body.action === 'ignorer') {
    const { error } = await admin.from('social_posts').update({ status: 'ignore', decided_at: now, decided_by: who, error: null }).eq('id', post.id)
    if (error) return fail(error.message, 500)
    return NextResponse.json({ post: await loadPost(post.id) })
  }

  // Les photos doivent être celles de l'annonce : pas d'URL étrangère.
  const allowed = new Set(post.listing.photos)
  const photos = body.photos.filter((url) => allowed.has(url))
  if (!photos.length) return fail('Choisissez au moins une photo de l’annonce.')
  const channels = Array.from(new Set(body.channels)) as SocialChannel[]

  // Un texte retouché par l'administrateur est mémorisé comme tel : l'agent local
  // compare ensuite proposition et version finale pour s'en inspirer.
  const edited = body.text.trim() !== post.text.trim() || post.text_source === 'admin'
  const textPatch = edited ? { text: body.text, text_source: 'admin', text_edited_at: now } : { text: body.text }

  if (body.action === 'enregistrer') {
    const { error } = await admin.from('social_posts').update({ ...textPatch, photos, channels }).eq('id', post.id)
    if (error) return fail(error.message, 500)
    return NextResponse.json({ post: await loadPost(post.id) })
  }

  // Modification après publication : on applique canal par canal, puis on garde la version en ligne.
  if (body.action === 'modifier') {
    if (post.status !== 'publie' && !post.facebook_post_id && !post.instagram_media_id) return fail('Cette publication n’est pas encore en ligne : publiez-la.')
    if (!metaAdsConfigured) return fail('Accès Meta non configuré sur le serveur (META_ADS_TOKEN).', 503)
    const apply = Array.from(new Set(body.apply)) as SocialChannel[]
    const result = await amendSocialPost(post, { text: body.text, photos, apply })
    const failures = Object.entries(result.errors)
    const patch: Partial<SocialPost> = {
      ...(textPatch as Partial<SocialPost>),
      photos,
      channels: Array.from(new Set([...post.channels, ...apply])) as SocialChannel[],
      facebook_post_id: result.facebook?.id ?? post.facebook_post_id,
      facebook_url: result.facebook?.url ?? post.facebook_url,
      instagram_media_id: result.instagram?.id ?? post.instagram_media_id,
      instagram_url: result.instagram?.url ?? post.instagram_url,
      amended_at: now,
      amendments: (post.amendments ?? 0) + 1,
      decided_by: who,
      error: failures.length ? failures.map(([channel, message]) => `${channel === 'facebook' ? 'Facebook' : 'Instagram'} : ${message}`).join('\n') : null,
      status: failures.length ? 'erreur' : 'publie',
      published_at: post.published_at ?? now,
    }
    const { error } = await admin.from('social_posts').update(patch).eq('id', post.id)
    if (error) return fail(error.message, 500)
    return NextResponse.json({ post: await loadPost(post.id) })
  }

  // Publication : on enregistre d'abord le brouillon, puis on envoie.
  if (post.status === 'publie') return fail('Déjà publiée.')
  if (!metaAdsConfigured) return fail('Accès Meta non configuré sur le serveur (META_ADS_TOKEN).', 503)
  await admin.from('social_posts').update({ ...textPatch, photos, channels }).eq('id', post.id)
  const result = await publishSocialPost({ ...post, text: body.text, photos, channels })
  const failures = Object.entries(result.errors)
  const patch: Partial<SocialPost> = {
    facebook_post_id: result.facebook?.id ?? post.facebook_post_id,
    facebook_url: result.facebook?.url ?? post.facebook_url,
    instagram_media_id: result.instagram?.id ?? post.instagram_media_id,
    instagram_url: result.instagram?.url ?? post.instagram_url,
    decided_at: now,
    decided_by: who,
    error: failures.length ? failures.map(([channel, message]) => `${channel === 'facebook' ? 'Facebook' : 'Instagram'} : ${message}`).join('\n') : null,
    status: failures.length ? 'erreur' : 'publie',
    published_at: failures.length ? post.published_at : now,
  }
  const { error } = await admin.from('social_posts').update(patch).eq('id', post.id)
  if (error) return fail(error.message, 500)
  return NextResponse.json({ post: await loadPost(post.id) })
}
