import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { type AgencySale, type AgencyUser } from '@/lib/agency'
import { getAgencySession } from '@/lib/agency-auth'
import { isSmtpConfigured, sendMail } from '@/lib/mail'
import { EMAIL_RE, REVIEW_ACTIVE_KEY, REVIEW_LINK_KEY, type ReviewRequest, partyName, reviewMail, reviewPageUrl, reviewPixelUrl } from '@/lib/review-request'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Demande d'avis par e-mail (voir `src/lib/review-request.ts`).
 *
 *   GET  ?sale=<id>                    { enabled, requests } : la fonction est-elle réglée, et les demandes déjà envoyées pour cette vente
 *   POST { saleId, party, email }      envoie le mail au vendeur ou à l'acheteur, retient l'adresse sur la vente
 *
 * Qui peut envoyer : un administrateur, le commercial de la vente ou celui avec
 * qui elle est scindée. La vente doit être validée (pas un brouillon) et le nom
 * de la personne renseigné ; les pièces du dossier n'ont pas besoin d'être au vert.
 */
type Admin = ReturnType<typeof createAdminSupabase>

/** Au moins ce délai entre deux envois à la même personne (double clic, relance trop rapprochée). */
const RESEND_MINUTES = 10

/** Lien de la fiche Google, et envoi ouvert ou non aux commerciaux (réglage posé une fois le mail validé). */
async function googleLink(admin: Admin): Promise<string | null> {
  const { data } = await admin.from('agency_settings').select('key, value').in('key', [REVIEW_LINK_KEY, REVIEW_ACTIVE_KEY])
  const setting = (key: string) => {
    const value = data?.find((item) => item.key === key)?.value
    return typeof value === 'string' ? value.trim() : ''
  }
  const link = setting(REVIEW_LINK_KEY)
  return setting(REVIEW_ACTIVE_KEY) === 'oui' && /^https:\/\//.test(link) ? link : null
}

const canAct = (user: AgencyUser, sale: Pick<AgencySale, 'seller_id' | 'split_with'>) => user.role === 'admin' || sale.seller_id === user.id || sale.split_with === user.id

export async function GET(request: NextRequest) {
  const session = await getAgencySession()
  if (session.status !== 'ok') return NextResponse.json({ error: 'Accès refusé.' }, { status: 403 })
  if (!canWriteLeads) return NextResponse.json({ error: 'Supabase non configuré.' }, { status: 503 })
  const saleId = request.nextUrl.searchParams.get('sale') ?? ''
  if (!z.string().uuid().safeParse(saleId).success) return NextResponse.json({ error: 'Vente inconnue.' }, { status: 400 })

  const admin = createAdminSupabase()
  const { data: sale } = await admin.from('agency_sales').select('id, seller_id, split_with').eq('id', saleId).maybeSingle()
  if (!sale) return NextResponse.json({ error: 'Vente inconnue.' }, { status: 404 })
  const team = session.user.role === 'admin' || session.user.role === 'referent'
  if (!team && !canAct(session.user, sale)) return NextResponse.json({ error: 'Accès refusé.' }, { status: 403 })

  const [link, { data: requests, error }] = await Promise.all([googleLink(admin), admin.from('review_requests').select('*').eq('sale_id', saleId).order('created_at', { ascending: false })])
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ enabled: Boolean(link) && isSmtpConfigured, requests: (requests ?? []) as ReviewRequest[] }, { headers: { 'cache-control': 'no-store' } })
}

const payload = z.object({
  saleId: z.string().uuid(),
  party: z.enum(['vendor', 'buyer']),
  email: z.string().trim().toLowerCase().max(160).regex(EMAIL_RE),
})

export async function POST(request: Request) {
  const session = await getAgencySession()
  if (session.status !== 'ok') return NextResponse.json({ error: 'Accès refusé.' }, { status: 403 })
  if (!canWriteLeads) return NextResponse.json({ error: 'Supabase non configuré.' }, { status: 503 })
  const parsed = payload.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Adresse e-mail invalide.' }, { status: 400 })
  const { saleId, party, email } = parsed.data

  const admin = createAdminSupabase()
  const { data: found } = await admin.from('agency_sales').select('*').eq('id', saleId).maybeSingle()
  const sale = found as AgencySale | null
  if (!sale) return NextResponse.json({ error: 'Vente inconnue.' }, { status: 404 })
  if (!canAct(session.user, sale)) return NextResponse.json({ error: 'Seul le commercial de la vente ou un administrateur peut envoyer la demande.' }, { status: 403 })
  if (sale.draft) return NextResponse.json({ error: 'La vente est encore un brouillon : validez-la d’abord.' }, { status: 409 })
  if (!partyName(sale, party)) return NextResponse.json({ error: party === 'vendor' ? 'Renseignez d’abord le vendeur sur la vente.' : 'Renseignez d’abord l’acheteur sur la vente.' }, { status: 409 })

  const link = await googleLink(admin)
  if (!link || !isSmtpConfigured) return NextResponse.json({ error: 'La demande d’avis n’est pas encore activée.' }, { status: 503 })

  const last = party === 'vendor' ? sale.vendor_review_asked_at : sale.buyer_review_asked_at
  if (last && Date.now() - new Date(last).getTime() < RESEND_MINUTES * 60_000) {
    return NextResponse.json({ error: `Une demande vient d’être envoyée : attendez ${RESEND_MINUTES} minutes avant de relancer.` }, { status: 429 })
  }

  const { data: created, error: insertError } = await admin.from('review_requests').insert({ sale_id: sale.id, party, email, sent_by: session.user.id }).select('*').single()
  if (insertError || !created) return NextResponse.json({ error: insertError?.message ?? 'Enregistrement impossible.' }, { status: 500 })
  const requestRow = created as ReviewRequest

  const { data: seller } = await admin.from('agency_users').select('first_name').eq('id', sale.seller_id).maybeSingle()
  const mail = reviewMail({
    party,
    vehicle: sale.vehicle,
    firstName: party === 'buyer' ? sale.buyer_first_name?.trim() || null : null,
    sellerName: (seller?.first_name as string | undefined) ?? session.user.first_name,
    link: reviewPageUrl(requestRow.id),
    pixel: reviewPixelUrl(requestRow.id),
  })
  try {
    const sent = await sendMail({ to: [email], subject: mail.subject, text: mail.text, html: mail.html })
    if (!sent.accepted.length) throw new Error('adresse refusée par le serveur d’envoi')
  } catch (cause) {
    // Rien n'est parti : la ligne ne doit pas laisser croire le contraire.
    await admin.from('review_requests').delete().eq('id', requestRow.id)
    return NextResponse.json({ error: `Envoi impossible : ${cause instanceof Error ? cause.message : String(cause)}` }, { status: 502 })
  }

  const { data: updated, error: updateError } = await admin
    .from('agency_sales')
    .update({ [`${party}_email`]: email, [`${party}_review_asked_at`]: requestRow.created_at })
    .eq('id', sale.id)
    .select('*')
    .single()
  if (updateError || !updated) return NextResponse.json({ error: updateError?.message ?? 'Mail envoyé, mais la vente n’a pas été mise à jour.' }, { status: 500 })
  return NextResponse.json({ sale: updated as AgencySale, request: requestRow })
}
