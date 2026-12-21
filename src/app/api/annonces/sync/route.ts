import { revalidatePath } from 'next/cache'
import { NextResponse } from 'next/server'
import { type Listing, listingSlug, syncPayloadSchema, type ListingInput } from '@/lib/listings'
import { proposePriceDropPost, proposeSocialPosts } from '@/lib/social'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'
import { workerAuthorized } from '@/lib/worker-auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Interface de l'agent « annonces » qui tourne sur le Mac de l'agence
 * (dossier agent_tsk_annonces). Même jeton que les autres agents
 * (ANNONCES_WORKER_TOKEN, sinon FACTURE_WORKER_TOKEN, sinon PLAQUETTE_WORKER_TOKEN).
 *
 *   GET  ?action=ping    signe de vie
 *   POST                 JSON { listings: [...], complete: true } : instantané de l'inventaire
 */
const denied = () => NextResponse.json({ ok: false, errors: ['Jeton du service invalide'] }, { status: 401 })
const failure = (message: string, status = 500) => NextResponse.json({ ok: false, errors: [message] }, { status })

async function heartbeat(admin: ReturnType<typeof createAdminSupabase>, request: Request) {
  await admin.from('plaquette_worker').upsert({ id: 'annonces', seen_at: new Date().toISOString(), version: request.headers.get('x-worker-version') })
}

export async function GET(request: Request) {
  if (!workerAuthorized(request)) return denied()
  if (!canWriteLeads) return failure('Supabase non configuré')
  const admin = createAdminSupabase()
  await heartbeat(admin, request)
  const action = new URL(request.url).searchParams.get('action')
  if (action === 'ping') return NextResponse.json({ ok: true })
  return failure('Action inconnue', 400)
}

function toRow(input: ListingInput, now: string) {
  return {
    source_ref: input.sourceRef,
    source_url: input.sourceUrl,
    slug: listingSlug(input.title, input.sourceRef),
    title: input.title,
    brand: input.brand ?? null,
    model: input.model ?? null,
    price: input.price ?? null,
    fees: input.fees ?? null,
    total_price: input.totalPrice ?? null,
    mileage: input.mileage ?? null,
    year: input.year ?? null,
    first_registration: input.firstRegistration ?? null,
    energy: input.energy ?? null,
    transmission: input.transmission ?? null,
    color: input.color ?? null,
    fiscal_power: input.fiscalPower ?? null,
    din_power: input.dinPower ?? null,
    doors: input.doors ?? null,
    seats: input.seats ?? null,
    description: input.description ?? null,
    equipment: input.equipment ?? [],
    photos: input.photos ?? [],
    region: input.region ?? null,
    raw: input.raw ?? null,
    status: 'active' as const,
    removed_at: null,
    last_seen_at: now,
  }
}

export async function POST(request: Request) {
  if (!workerAuthorized(request)) return denied()
  if (!canWriteLeads) return failure('Supabase non configuré')

  const body = await request.json().catch(() => null)
  const parsed = syncPayloadSchema.safeParse(body)
  if (!parsed.success) return failure(`Instantané invalide : ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}`, 422)

  const admin = createAdminSupabase()
  await heartbeat(admin, request)
  const now = new Date().toISOString()
  const rows = parsed.data.listings.map((input) => toRow(input, now))

  // Première synchronisation (table vide) : on reprend le stock existant sans
  // proposer de publication pour chaque voiture. Seules les entrées et baisses
  // de prix constatées ensuite donnent une proposition.
  const { count: knownTotal } = await admin.from('listings').select('id', { count: 'exact', head: true })
  const initialImport = !knownTotal

  // Les slugs sont dérivés du titre : si le titre d'une annonce change, le
  // slug stocké reste celui de la première publication (liens stables).
  const refs = rows.map((row) => row.source_ref)
  const { data: existing, error: existingError } = refs.length
    ? await admin.from('listings').select('id, source_ref, slug, first_seen_at, price').in('source_ref', refs)
    : { data: [], error: null }
  if (existingError) return failure(existingError.message)
  const known = new Map((existing ?? []).map((row) => [row.source_ref as string, row]))
  const upserts = rows.map((row) => {
    const prior = known.get(row.source_ref)
    return prior ? { ...row, slug: prior.slug as string } : row
  })

  let upserted = 0
  for (let i = 0; i < upserts.length; i += 50) {
    const chunk = upserts.slice(i, i + 50)
    const { error } = await admin.from('listings').upsert(chunk, { onConflict: 'source_ref' })
    if (error) return failure(`Enregistrement : ${error.message}`)
    upserted += chunk.length
  }

  let removed = 0
  if (parsed.data.complete) {
    const query = admin
      .from('listings')
      .update({ status: 'removed', removed_at: now })
      .eq('status', 'active')
      .select('id')
    const { data: gone, error: removeError } = await (refs.length
      ? query.not('source_ref', 'in', `(${refs.map((ref) => `"${ref}"`).join(',')})`)
      : query)
    if (removeError) return failure(`Retrait : ${removeError.message}`)
    removed = gone?.length ?? 0
  }

  // Nouvelles annonces : proposition de publication Facebook / Instagram, à
  // valider dans l'espace agence (jamais envoyée automatiquement), et lecture
  // de l'historique d'entretien sur le mandat par le service du Mac.
  const fresh = upserts.filter((row) => !known.has(row.source_ref)).map((row) => row.source_ref)
  let proposed = 0
  if (fresh.length) {
    const { data: created } = await admin.from('listings').select('*').in('source_ref', fresh)
    const createdListings = (created ?? []) as Listing[]
    proposed = initialImport ? 0 : await proposeSocialPosts(createdListings).catch(() => 0)
    await admin
      .from('listing_histories')
      .upsert(
        createdListings.map((listing) => ({ listing_id: listing.id, source_ref: listing.source_ref })),
        { onConflict: 'listing_id', ignoreDuplicates: true },
      )
  }

  // Changements de prix : journal complet, badge « baisse » sur l'annonce et
  // proposition de publication « baisse de prix » (à valider elle aussi).
  const changes = upserts
    .map((row) => ({ row, prior: known.get(row.source_ref) }))
    .filter(({ row, prior }) => prior && prior.price != null && row.price != null && row.price !== prior.price)
  let priceDrops = 0
  if (changes.length) {
    await admin.from('listing_price_changes').insert(changes.map(({ row, prior }) => ({ listing_id: prior!.id as string, old_price: prior!.price as number, new_price: row.price, changed_at: now })))
    const drops = changes.filter(({ row, prior }) => (row.price as number) < (prior!.price as number))
    if (drops.length) {
      const { data: dropped } = await admin.from('listings').select('*').in('source_ref', drops.map(({ row }) => row.source_ref))
      for (const listing of (dropped ?? []) as Listing[]) {
        const prior = known.get(listing.source_ref)!
        await admin.from('listings').update({ price_previous: prior.price as number, price_changed_at: now }).eq('id', listing.id)
        const postId = await proposePriceDropPost(listing, prior.price as number).catch(() => null)
        if (postId) priceDrops++
      }
    }
  }
  // Annonce retirée avant validation : la proposition n'a plus lieu d'être.
  if (removed) {
    const { data: gone } = await admin.from('listings').select('id').eq('status', 'removed').gte('removed_at', now)
    const ids = (gone ?? []).map((row) => row.id as string)
    if (ids.length) await admin.from('social_posts').update({ status: 'ignore', decided_at: now, decided_by: 'Annonce retirée' }).eq('status', 'a_valider').in('listing_id', ids)
  }

  revalidatePath('/annonces', 'layout')

  return NextResponse.json({ ok: true, upserted, created: upserts.length - known.size, removed, proposed, priceDrops })
}
