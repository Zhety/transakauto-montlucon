import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { isSmtpConfigured, sendMail } from '@/lib/mail'
import { EMAIL_RE, REVIEW_LINK_KEY, reviewMail, reviewPageUrl, reviewPixelUrl } from '@/lib/review-request'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'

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
  const to = (params.get('to') ?? '').trim().toLowerCase()
  if (!EMAIL_RE.test(to)) return failure('Adresse e-mail invalide', 400)
  const party = params.get('party') === 'vendor' ? 'vendor' : 'buyer'

  const admin = createAdminSupabase()
  const { data: setting } = await admin.from('agency_settings').select('value').eq('key', REVIEW_LINK_KEY).maybeSingle()
  if (typeof setting?.value !== 'string' || !/^https:\/\//.test(setting.value.trim())) return failure(`Lien de la fiche Google absent : renseigner le réglage ${REVIEW_LINK_KEY}`, 422)

  const { data: created, error } = await admin.from('review_requests').insert({ sale_id: null, party, email: to }).select('id').single()
  if (error || !created) return failure(error?.message ?? 'Enregistrement impossible')

  const mail = reviewMail({
    party,
    vehicle: params.get('vehicule')?.trim() || 'Peugeot 308 1.5 BlueHDi 130 Allure',
    firstName: party === 'buyer' ? params.get('prenom')?.trim() || null : null,
    sellerName: params.get('commercial')?.trim() || null,
    link: reviewPageUrl(created.id as string),
    pixel: reviewPixelUrl(created.id as string),
  })
  try {
    const smtp = await sendMail({ to: [to], subject: mail.subject, text: mail.text, html: mail.html })
    if (!smtp.accepted.length) throw new Error('adresse refusée par le serveur d’envoi')
    return NextResponse.json({ ok: true, to, party, accepted: smtp.accepted.length, response: smtp.response })
  } catch (cause) {
    await admin.from('review_requests').delete().eq('id', created.id)
    return failure(`Envoi impossible : ${cause instanceof Error ? cause.message : String(cause)}`, 502)
  }
}
