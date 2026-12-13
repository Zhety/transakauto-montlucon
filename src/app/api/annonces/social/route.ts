import { NextResponse } from 'next/server'
import { z } from 'zod'
import { type Listing, cleanDescription } from '@/lib/listings'
import { type SocialPost, styleExamples } from '@/lib/social'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'
import { workerAuthorized } from '@/lib/worker-auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Interface de l'agent local pour la rédaction des publications réseaux.
 * Les propositions naissent avec un texte de modèle ; l'agent (Claude Code sur
 * le Mac) les réécrit en s'inspirant des corrections passées de
 * l'administrateur, tant que celui-ci n'y a pas touché.
 *
 *   GET  ?action=a_rediger   → { posts: [{ id, text, kind, previous_price, new_price, listing }], corrections, published }
 *   POST { id, text, expectedText, note? }   remplace le texte si l'administrateur ne l'a pas modifié entre-temps
 */
const denied = () => NextResponse.json({ ok: false, errors: ['Jeton du service invalide'] }, { status: 401 })
const failure = (message: string, status = 500) => NextResponse.json({ ok: false, errors: [message] }, { status })

const LISTING_FIELDS = 'id, source_ref, slug, title, brand, model, price, mileage, year, energy, transmission, color, din_power, doors, seats, equipment, description'

export async function GET(request: Request) {
  if (!workerAuthorized(request)) return denied()
  if (!canWriteLeads) return failure('Supabase non configuré')
  const action = new URL(request.url).searchParams.get('action')
  if (action !== 'a_rediger') return failure('Action inconnue', 400)
  const admin = createAdminSupabase()
  const [{ data, error }, examples] = await Promise.all([
    admin
      .from('social_posts')
      .select(`id, text, text_source, created_at, kind, previous_price, new_price, listing:listings(${LISTING_FIELDS})`)
      .eq('status', 'a_valider')
      .eq('text_source', 'modele')
      .order('created_at', { ascending: true })
      .limit(5),
    styleExamples(),
  ])
  if (error) return failure(error.message)
  const posts = ((data ?? []) as unknown as (Pick<SocialPost, 'id' | 'text' | 'text_source' | 'created_at' | 'kind' | 'previous_price' | 'new_price'> & { listing: Listing | null })[])
    .filter((post) => post.listing)
    .map((post) => ({ ...post, listing: { ...post.listing!, description: cleanDescription(post.listing!.description) || null } }))
  return NextResponse.json({ ok: true, posts, ...examples })
}

const bodySchema = z.object({ id: z.string().uuid(), text: z.string().trim().min(40).max(2200), expectedText: z.string(), note: z.string().max(500).optional() })

export async function POST(request: Request) {
  if (!workerAuthorized(request)) return denied()
  if (!canWriteLeads) return failure('Supabase non configuré')
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return failure('Requête incomplète', 422)
  const { id, text, expectedText, note } = parsed.data
  const admin = createAdminSupabase()
  const { data: current } = await admin.from('social_posts').select('status, text, text_source').eq('id', id).maybeSingle()
  if (!current) return failure('Publication introuvable', 404)
  // L'administrateur a repris la main (texte modifié, publié ou ignoré) : on ne touche à rien.
  if (current.status !== 'a_valider' || current.text_source !== 'modele' || (current.text as string).trim() !== expectedText.trim()) {
    return NextResponse.json({ ok: true, applied: false })
  }
  const { error } = await admin.from('social_posts').update({ text, proposed_text: text, text_source: 'agent', agent_note: note ?? null }).eq('id', id)
  if (error) return failure(error.message)
  return NextResponse.json({ ok: true, applied: true })
}
