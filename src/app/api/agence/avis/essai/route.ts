import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { isSmtpConfigured, sendMail } from '@/lib/mail'
import { EMAIL_RE, REVIEW_LINK_KEY, reviewMail, reviewPageUrl, reviewPixelUrl } from '@/lib/review-request'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'
import { VENDOR_DOCUMENT_PHRASE, vendorDocuments } from '@/lib/vendor-documents'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Envoi d'essai du mail de demande d'avis, pour contrôler le texte et la page
 * avant d'ouvrir la fonction aux commerciaux.
 *
 *   GET /api/agence/avis/essai?to=a@b.fr[&party=vendor][&prenom=…][&vehicule=…][&commercial=…]
 *
 * Le mail part à l'adresse donnée avec un vrai lien : la page fonctionne comme
 * pour un client (5 étoiles → fiche Google), mais la demande n'est rattachée à
 * aucune vente. Jeton : `Authorization: Bearer <RAPPORT_TOKEN>`.
 *
 * Avec `&sale=<uuid>&documents=1` (version vendeur uniquement) : le mail d'essai
 * porte en pièces jointes le certificat de cession et la carte grise barrée de
 * cette vente, si le garde-fou les laisse passer (lib/vendor-documents) ; sinon
 * rien ne part et la réponse dit pourquoi. `&dry=1` : résultat du garde-fou
 * seul, sans rien envoyer.
 */
function authorized(request: Request): boolean {
  const expected = process.env.RAPPORT_TOKEN
  const header = request.headers.get('authorization') ?? ''
  const given = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!expected || !given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

const failure = (message: string, status = 500) => NextResponse.json({ ok: false, error: message }, { status })

export async function GET(request: Request) {
  if (!authorized(request)) return failure('Jeton invalide', 401)
  if (!canWriteLeads) return failure('Supabase non configuré', 503)
  if (!isSmtpConfigured) return failure('SMTP non configuré', 503)

  const params = new URL(request.url).searchParams
  const party = params.get('party') === 'vendor' ? 'vendor' : 'buyer'
  const withDocuments = params.get('documents') === '1'
  const dry = params.get('dry') === '1'
  const admin = createAdminSupabase()

  // Pièces du vendeur : uniquement dans la version vendeur, et seulement si le garde-fou passe.
  let attachments: Array<{ filename: string; content: Buffer; contentType: string }> | undefined
  let documents: Array<{ id: string; kind: string; version: number }> | null = null
  let phrases: string[] | undefined
  let saleVehicle: string | null = null
  let saleSeller: string | null = null
  if (withDocuments) {
    if (party !== 'vendor') return failure('Les documents de vente ne partent qu’au vendeur', 400)
    const saleId = params.get('sale') ?? ''
    if (!/^[0-9a-f-]{36}$/i.test(saleId)) return failure('Vente à préciser (sale=<identifiant>)', 400)
    const { data: sale } = await admin.from('agency_sales').select('id, plate, draft, vehicle, seller_id').eq('id', saleId).maybeSingle()
    if (!sale) return failure('Vente introuvable', 404)
    const gathered = await vendorDocuments(admin, sale)
    if (!gathered.ok) return NextResponse.json({ ok: false, sent: false, error: 'Documents refusés par le garde-fou : rien n’est envoyé', reasons: gathered.reasons }, { status: 409 })
    const summary = gathered.files.map((file) => ({ kind: file.kind, filename: file.filename, bytes: file.content.length }))
    if (dry) return NextResponse.json({ ok: true, sent: false, documents: summary })
    attachments = gathered.files.map((file) => ({ filename: file.filename, content: file.content, contentType: 'application/pdf' }))
    documents = gathered.files.map((file) => ({ id: file.documentId, kind: file.kind, version: file.version }))
    phrases = gathered.files.map((file) => VENDOR_DOCUMENT_PHRASE[file.kind])
    saleVehicle = (sale.vehicle as string | null)?.trim() || null
    if (sale.seller_id) {
      const { data: seller } = await admin.from('agency_users').select('first_name').eq('id', sale.seller_id).maybeSingle()
      saleSeller = (seller?.first_name as string | null)?.trim() || null
    }
  }

  const to = (params.get('to') ?? '').trim().toLowerCase()
  if (!EMAIL_RE.test(to)) return failure('Adresse e-mail invalide', 400)

  const { data: setting } = await admin.from('agency_settings').select('value').eq('key', REVIEW_LINK_KEY).maybeSingle()
  if (typeof setting?.value !== 'string' || !/^https:\/\//.test(setting.value.trim())) return failure(`Lien de la fiche Google absent : renseigner le réglage ${REVIEW_LINK_KEY}`, 422)

  const { data: created, error } = await admin.from('review_requests').insert({ sale_id: null, party, email: to, documents }).select('id').single()
  if (error || !created) return failure(error?.message ?? 'Enregistrement impossible')

  const mail = reviewMail({
    party,
    vehicle: params.get('vehicule')?.trim() || saleVehicle || 'Peugeot 308 1.5 BlueHDi 130 Allure',
    firstName: party === 'buyer' ? params.get('prenom')?.trim() || null : null,
    sellerName: params.get('commercial')?.trim() || saleSeller,
    link: reviewPageUrl(created.id as string),
    pixel: reviewPixelUrl(created.id as string),
    documents: phrases,
  })
  try {
    const smtp = await sendMail({ to: [to], subject: mail.subject, text: mail.text, html: mail.html, attachments })
    if (!smtp.accepted.length) throw new Error('adresse refusée par le serveur d’envoi')
    return NextResponse.json({ ok: true, to, party, accepted: smtp.accepted.length, response: smtp.response, documents: attachments?.map((file) => ({ filename: file.filename, bytes: file.content.length })) ?? [] })
  } catch (cause) {
    await admin.from('review_requests').delete().eq('id', created.id)
    return failure(`Envoi impossible : ${cause instanceof Error ? cause.message : String(cause)}`, 502)
  }
}
