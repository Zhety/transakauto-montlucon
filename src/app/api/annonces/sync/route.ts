import { timingSafeEqual } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { NextResponse } from 'next/server'
import { type Listing, listingSlug, syncPayloadSchema, type ListingInput } from '@/lib/listings'
import { proposeSocialPosts } from '@/lib/social'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'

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
function authorized(request: Request): boolean {
  const expected = process.env.ANNONCES_WORKER_TOKEN || process.env.FACTURE_WORKER_TOKEN || process.env.PLAQUETTE_WORKER_TOKEN
  const header = request.headers.get('authorization') ?? ''
  const given = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!expected || !given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

const denied = () => NextResponse.json({ ok: false, errors: ['Jeton du service invalide'] }, { status: 401 })
const failure = (message: string, status = 500) => NextResponse.json({ ok: false, errors: [message] }, { status })

async function heartbeat(admin: ReturnType<typeof createAdminSupabase>, request: Request) {
  await admin.from('plaquette_worker').upsert({ id: 'annonces', seen_at: new Date().toISOString(), version: request.headers.get('x-worker-version') })
}

export async function GET(request: Request) {
  if (!authorized(request)) return denied()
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
  if (!authorized(request)) return denied()
  if (!canWriteLeads) return failure('Supabase non configuré')

  const body = await request.json().catch(() => null)
  const parsed = syncPayloadSchema.safeParse(body)
  if (!parsed.success) return failure(`Instantané invalide : ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}`, 422)

  const admin = createAdminSupabase()
  await heartbeat(admin, request)
  const now = new Date().toISOString()
  const rows = parsed.data.listings.map((input) => toRow(input, now))

  // Les slugs sont dérivés du titre : si le titre d'une annonce change, le
  // slug stocké reste celui de la première publication (liens stables).
  const refs = rows.map((row) => row.source_ref)
  const { data: existing, error: existingError } = refs.length
    ? await admin.from('listings').select('source_ref, slug, first_seen_at').in('source_ref', refs)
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
  // valider dans l'espace agence (jamais envoyée automatiquement).
  const fresh = upserts.filter((row) => !known.has(row.source_ref)).map((row) => row.source_ref)
  let proposed = 0
  if (fresh.length) {
    const { data: created } = await admin.from('listings').select('*').in('source_ref', fresh)
    proposed = await proposeSocialPosts((created ?? []) as Listing[]).catch(() => 0)
  }
  // Annonce retirée avant validation : la proposition n'a plus lieu d'être.
  if (removed) {
    const { data: gone } = await admin.from('listings').select('id').eq('status', 'removed').gte('removed_at', now)
    const ids = (gone ?? []).map((row) => row.id as string)
    if (ids.length) await admin.from('social_posts').update({ status: 'ignore', decided_at: now, decided_by: 'Annonce retirée' }).eq('status', 'a_valider').in('listing_id', ids)
  }

  revalidatePath('/annonces', 'layout')

  return NextResponse.json({ ok: true, upserted, created: upserts.length - known.size, removed, proposed })
}
