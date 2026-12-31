import { NextResponse } from 'next/server'
import { z } from 'zod'
import { REVIEW_LINK_KEY } from '@/lib/review-request'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Page publique d'avis (`/avis/<id>`), ouverte depuis le mail de demande d'avis.
 *
 *   POST { id, stars }             note choisie ; à 5 étoiles la réponse donne le lien de la fiche Google
 *   POST { id, stars, comment }    de 1 à 4 étoiles : commentaire gardé dans l'espace agence, rien n'est publié
 *
 * L'identifiant de la demande (un UUID tiré au hasard, connu du seul destinataire
 * du mail) tient lieu de jeton. Une fois le commentaire envoyé, la demande est close.
 */
const payload = z.object({
  id: z.string().uuid(),
  stars: z.number().int().min(1).max(5),
  comment: z.string().trim().max(2000).optional(),
})

export async function POST(request: Request) {
  if (!canWriteLeads) return NextResponse.json({ ok: false }, { status: 503 })
  const parsed = payload.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false }, { status: 400 })
  const { id, stars, comment } = parsed.data

  const admin = createAdminSupabase()
  const { data: found } = await admin.from('review_requests').select('id, sale_id, party, comment').eq('id', id).maybeSingle()
  if (!found) return NextResponse.json({ ok: false }, { status: 404 })
  if (found.comment) return NextResponse.json({ ok: true, closed: true })

  const now = new Date().toISOString()
  const text = stars < 5 ? comment || null : null
  const { error } = await admin
    .from('review_requests')
    .update({ stars, rated_at: now, google_at: stars === 5 ? now : null, ...(text ? { comment: text, comment_at: now } : {}) })
    .eq('id', id)
  if (error) return NextResponse.json({ ok: false }, { status: 500 })
  // Une demande d'essai n'a pas de vente : rien à reporter.
  if (found.sale_id) await admin.from('agency_sales').update({ [`${found.party}_feedback_stars`]: stars }).eq('id', found.sale_id)

  if (stars < 5) return NextResponse.json({ ok: true, closed: Boolean(text) })
  const { data: setting } = await admin.from('agency_settings').select('value').eq('key', REVIEW_LINK_KEY).maybeSingle()
  const link = typeof setting?.value === 'string' && /^https:\/\//.test(setting.value.trim()) ? setting.value.trim() : null
  return NextResponse.json({ ok: true, google: link })
}
