import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { type AgencySale, type AgencySaleDocument, type AgencyUser } from '@/lib/agency'
import { getAgencySession } from '@/lib/agency-auth'
import { isSmtpConfigured, sendMail } from '@/lib/mail'
import { EMAIL_RE, REVIEW_ACTIVE_KEY, REVIEW_LINK_KEY, type ReviewRequest, partyName, reviewMail, reviewPageUrl, reviewPixelUrl } from '@/lib/review-request'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'
import { VENDOR_DOCUMENT_KINDS, VENDOR_DOCUMENT_PHRASE, vendorDocuments, vendorDocumentsRefusals } from '@/lib/vendor-documents'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Demande d'avis par e-mail (voir `src/lib/review-request.ts`).
 *
 *   GET  ?sale=<id>                    { enabled, requests, vendorBlocked } : la fonction est-elle réglée, les demandes déjà envoyées pour cette vente, et ce qui empêche la demande au vendeur
 *   POST { saleId, party, email }      envoie le mail au vendeur ou à l'acheteur, retient l'adresse sur la vente
 *
 * Une seule demande par adresse et par personne : un second envoi à la même
 * adresse est refusé. Un mail revenu « non remis » est signalé par
 * `/api/agence/avis/retours` ; on corrige alors l'adresse et on renvoie.
 *
 * Qui peut envoyer : un administrateur, le commercial de la vente ou celui avec
 * qui elle est scindée. La vente doit être validée (pas un brouillon) et le nom
 * de la personne renseigné.
 *
 * Vendeur : le mail porte toujours en pièces jointes le certificat de cession et
 * la carte grise barrée. Si le garde-fou (lib/vendor-documents) refuse l'une des
 * deux pièces, rien ne part : pas de demande d'avis au vendeur sans ses documents.
 * Acheteur : demande d'avis seule, jamais de pièce, quel que soit l'état du dossier.
 */
type Admin = ReturnType<typeof createAdminSupabase>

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
  const { data: sale } = await admin.from('agency_sales').select('id, seller_id, split_with, plate, draft').eq('id', saleId).maybeSingle()
  if (!sale) return NextResponse.json({ error: 'Vente inconnue.' }, { status: 404 })
  const team = session.user.role === 'admin' || session.user.role === 'referent'
  if (!team && !canAct(session.user, sale)) return NextResponse.json({ error: 'Accès refusé.' }, { status: 403 })

  const [link, { data: requests, error }, { data: docs, error: docsError }] = await Promise.all([
    googleLink(admin),
    admin.from('review_requests').select('*').eq('sale_id', saleId).order('created_at', { ascending: false }),
    admin.from('agency_sale_documents').select('*').eq('sale_id', saleId).in('kind', VENDOR_DOCUMENT_KINDS),
  ])
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  // Dossier illisible : on ne laisse pas croire que la demande au vendeur est possible.
  const vendorBlocked = docsError ? ['Lecture du dossier impossible'] : vendorDocumentsRefusals(sale, (docs ?? []) as AgencySaleDocument[])
  return NextResponse.json({ enabled: Boolean(link) && isSmtpConfigured, requests: (requests ?? []) as ReviewRequest[], vendorBlocked }, { headers: { 'cache-control': 'no-store' } })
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

  // Une seule demande par adresse : un second envoi n'apporte rien au client, et une adresse fausse reviendrait une fois de plus.
  const { data: already, error: alreadyError } = await admin
    .from('review_requests')
    .select('created_at')
    .eq('sale_id', sale.id)
    .eq('party', party)
    .ilike('email', email.replace(/[%_\\]/g, '\\$&'))
    .order('created_at', { ascending: false })
    .limit(1)
  if (alreadyError) return NextResponse.json({ error: alreadyError.message }, { status: 500 })
  if (already?.length) {
    const sentOn = new Date(already[0].created_at as string).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })
    return NextResponse.json({ error: `Une demande est déjà partie à cette adresse le ${sentOn} : pas de second envoi. Pour relancer, il faut une autre adresse.` }, { status: 409 })
  }

  // Vendeur : ses deux documents partent avec la demande, ou rien ne part.
  let attachments: Array<{ filename: string; content: Buffer; contentType: string }> | undefined
  let documents: Array<{ id: string; kind: string; version: number }> | null = null
  let phrases: string[] | undefined
  if (party === 'vendor') {
    const gathered = await vendorDocuments(admin, sale)
    if (!gathered.ok) {
      return NextResponse.json({ error: `Pas de demande au vendeur tant que ses documents ne sont pas au vert. ${gathered.reasons.join(' · ')}`, reasons: gathered.reasons }, { status: 409 })
    }
    attachments = gathered.files.map((file) => ({ filename: file.filename, content: file.content, contentType: 'application/pdf' }))
    documents = gathered.files.map((file) => ({ id: file.documentId, kind: file.kind, version: file.version }))
    phrases = gathered.files.map((file) => VENDOR_DOCUMENT_PHRASE[file.kind])
  }

  const { data: created, error: insertError } = await admin.from('review_requests').insert({ sale_id: sale.id, party, email, sent_by: session.user.id, documents }).select('*').single()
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
    documents: phrases,
  })
  try {
    const sent = await sendMail({ to: [email], subject: mail.subject, text: mail.text, html: mail.html, attachments })
    if (!sent.accepted.length) throw new Error('adresse refusée par le serveur d’envoi')
  } catch (cause) {
    // Rien n'est parti : la ligne ne doit pas laisser croire le contraire.
    await admin.from('review_requests').delete().eq('id', requestRow.id)
    return NextResponse.json({ error: `Envoi impossible : ${cause instanceof Error ? cause.message : String(cause)}` }, { status: 502 })
  }

  const { data: updated, error: updateError } = await admin
    .from('agency_sales')
    .update({ [`${party}_email`]: email, [`${party}_review_asked_at`]: requestRow.created_at, [`${party}_review_bounced_at`]: null })
    .eq('id', sale.id)
    .select('*')
    .single()
  if (updateError || !updated) return NextResponse.json({ error: updateError?.message ?? 'Mail envoyé, mais la vente n’a pas été mise à jour.' }, { status: 500 })
  return NextResponse.json({ sale: updated as AgencySale, request: requestRow })
}
