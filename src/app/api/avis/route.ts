import { NextResponse, after } from 'next/server'
import { z } from 'zod'
import { type AgencySale, agencyUserName } from '@/lib/agency'
import { REPORT_RECIPIENTS_KEY } from '@/lib/daily-report'
import { isSmtpConfigured, sendMail } from '@/lib/mail'
import { EMAIL_RE, REVIEW_ALERT_KEY, REVIEW_LINK_KEY, type ReviewRequest, badReviewAlert, partyName } from '@/lib/review-request'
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
 *
 * Note de 1 à 4 : l'agence est prévenue par e-mail, une fois à la note puis une
 * fois au commentaire (réglage `avis_alerte_destinataires`, à défaut les
 * destinataires du point du jour).
 */
const payload = z.object({
  id: z.string().uuid(),
  stars: z.number().int().min(1).max(5),
  comment: z.string().trim().max(2000).optional(),
})

type Admin = ReturnType<typeof createAdminSupabase>

/** Prévient l'agence d'une note de 1 à 4. Ne lève jamais : la note est déjà enregistrée. */
async function alertAgency(admin: Admin, request: Pick<ReviewRequest, 'id' | 'sale_id' | 'party' | 'email'>, stars: number, comment: string | null): Promise<void> {
  try {
    if (!isSmtpConfigured) return
    const { data: settings } = await admin.from('agency_settings').select('key, value').in('key', [REVIEW_ALERT_KEY, REPORT_RECIPIENTS_KEY])
    const setting = (key: string) => {
      const value = settings?.find((item) => item.key === key)?.value
      return typeof value === 'string' ? value : ''
    }
    const to = (setting(REVIEW_ALERT_KEY) || setting(REPORT_RECIPIENTS_KEY))
      .split(',')
      .map((address) => address.trim())
      .filter((address) => EMAIL_RE.test(address))
    if (!to.length) return

    let sale: AgencySale | null = null
    let sellerName: string | null = null
    if (request.sale_id) {
      const { data } = await admin.from('agency_sales').select('*').eq('id', request.sale_id).maybeSingle()
      sale = data as AgencySale | null
      if (sale) {
        const { data: seller } = await admin.from('agency_users').select('first_name, last_name').eq('id', sale.seller_id).maybeSingle()
        sellerName = seller ? agencyUserName(seller as { first_name: string; last_name: string | null }) : null
      }
    }
    const mail = badReviewAlert({ stars, party: request.party, person: sale ? partyName(sale, request.party) : null, email: request.email, vehicle: sale?.vehicle ?? null, sellerName, comment })
    await sendMail({ to, subject: mail.subject, text: mail.text, html: mail.html })
    await admin.from('review_requests').update({ alerted_at: new Date().toISOString() }).eq('id', request.id)
  } catch (cause) {
    console.error('[avis] alerte non envoyée', cause)
  }
}

export async function POST(request: Request) {
  if (!canWriteLeads) return NextResponse.json({ ok: false }, { status: 503 })
  const parsed = payload.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false }, { status: 400 })
  const { id, stars, comment } = parsed.data

  const admin = createAdminSupabase()
  const { data: found } = await admin.from('review_requests').select('id, sale_id, party, email, comment, alerted_at').eq('id', id).maybeSingle()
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

  if (stars < 5) {
    // Alerte à l'agence après la réponse : une fois à la première note de 1 à 4, puis au commentaire.
    if (text || !found.alerted_at) after(() => alertAgency(admin, found as Pick<ReviewRequest, 'id' | 'sale_id' | 'party' | 'email'>, stars, text))
    return NextResponse.json({ ok: true, closed: Boolean(text) })
  }
  const { data: setting } = await admin.from('agency_settings').select('value').eq('key', REVIEW_LINK_KEY).maybeSingle()
  const link = typeof setting?.value === 'string' && /^https:\/\//.test(setting.value.trim()) ? setting.value.trim() : null
  return NextResponse.json({ ok: true, google: link })
}
