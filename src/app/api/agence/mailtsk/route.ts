import { NextResponse } from 'next/server'
import { z } from 'zod'
import { listingUrl } from '@/lib/listings'
import { priceDroppedSince } from '@/lib/plaquette/edition'
import { type ProspectMail, mailtskSettings } from '@/lib/prospect-mails'
import { SITE } from '@/lib/site'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'
import { brandModel } from '@/lib/vehicle-name'
import { workerAuthorized } from '@/lib/worker-auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Interface de l'agent « mailtsk » du Mac de l'agence (voir `src/lib/prospect-mails.ts`).
 * Jeton des agents locaux (`Authorization: Bearer …`).
 *
 *   GET  ?action=travail     réglages, identité de l'agence, mails reçus à lire, contacts en cours
 *   POST { action: 'contact', mailId, kind, prospectEmail, prospectName, voRef, status, note }
 *        ce que l'agent a lu dans un mail (une ligne par mail, une seule fois)
 *   POST { action: 'plaquette', id }
 *        plaquette du véhicule : la dernière prête si elle existe et que le prix n'a pas baissé depuis,
 *        sinon une demande au service du Mac
 *   POST { action: 'envoyer', id, subject, text, html }
 *        dépose la réponse ; elle part au prochain passage du script de la boîte Gmail, plaquette jointe
 *   POST { action: 'clore', id, status, note }
 *        abandonne un contact (erreur, rien à envoyer)
 *
 * Garde-fous côté site, quoi que demande l'agent : rien ne part si la fonction
 * est éteinte ; tant qu'une adresse d'essai est réglée, la réponse part à cette
 * adresse ; sans adresse d'essai, il faut que l'envoi aux clients soit ouvert ;
 * une seule réponse par personne et par véhicule, même si la personne répond
 * plusieurs fois (adresse + numéro VO, conversation, verrou dans la base) ; jamais de réponse à un mail
 * reçu avant la mise en service.
 */
type Admin = ReturnType<typeof createAdminSupabase>

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const VO = /^[A-Z]{2}\d{4,12}$/

/** Adresse relais de la messagerie du site d'annonces. */
const RELAY = /[a-z0-9._%+-]+@messagerie\.leboncoin\.fr/i
/** États d'un contact qui a reçu, ou va recevoir, la plaquette. */
const SERVED = ['nouveau', 'plaquette', 'a_envoyer', 'envoye']
const ALREADY = 'plaquette déjà envoyée ou en préparation pour cette personne et ce véhicule'

/** Une plaquette en erreur n'est pas redemandée avant ce délai. */
const RETRY_HOURS = 6

const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status })

/**
 * État de la plaquette d'un numéro VO : une édition en préparation, sinon la
 * dernière prête tant que le prix n'a pas baissé depuis, sinon la dernière erreur
 * récente. « aucune » : il faut une édition (première, ou nouvelle après une
 * baisse de prix).
 */
async function plaquetteState(admin: Admin, ref: string): Promise<{ etat: 'prete' | 'en_cours' | 'erreur' | 'aucune'; id?: string; erreur?: string }> {
  const { data } = await admin.from('plaquettes').select('id, status, pdf_path, error, created_at, finished_at, price_eur').eq('ref', ref).order('created_at', { ascending: false }).limit(10)
  const rows = data ?? []
  const open = rows.find((row) => row.status === 'en_attente' || row.status === 'en_cours')
  if (open) return { etat: 'en_cours', id: open.id as string }
  const readyAt = rows.findIndex((row) => row.status === 'prete' && row.pdf_path)
  const ready = readyAt >= 0 ? rows[readyAt] : null
  // Une erreur ne compte que si elle est plus récente que la dernière plaquette prête.
  const failed = rows.slice(0, readyAt >= 0 ? readyAt : rows.length).find((row) => row.status === 'erreur')
  const failure = failed && Date.now() - Date.parse(failed.created_at as string) < RETRY_HOURS * 3_600_000 ? { etat: 'erreur' as const, id: failed.id as string, erreur: (failed.error as string | null) ?? 'erreur inconnue' } : null
  if (ready) {
    const { data: listing } = await admin.from('listings').select('price, price_previous, price_changed_at').eq('source_ref', ref).maybeSingle()
    const dropped = priceDroppedSince(
      { created_at: ready.created_at as string, finished_at: (ready.finished_at as string | null) ?? null, price_eur: (ready.price_eur as number | null) ?? null },
      listing ? { price: (listing.price as number | null) ?? null, pricePrevious: (listing.price_previous as number | null) ?? null, priceChangedAt: (listing.price_changed_at as string | null) ?? null } : null,
    )
    if (!dropped) return { etat: 'prete', id: ready.id as string }
    // Prix baissé depuis cette édition : il en faut une nouvelle (sauf tentative ratée il y a peu).
    return failure ?? { etat: 'aucune' }
  }
  return failure ?? { etat: 'aucune' }
}

/**
 * Ce que le mail montre du véhicule : marque et modèle, première photo, lien de
 * l'annonce sur le site de l'agence tant qu'elle est en ligne, quatre repères.
 * Jamais de prix.
 */
async function vehicleCard(admin: Admin, ref: string) {
  const { data } = await admin.from('listings').select('title, slug, photos, year, mileage, energy, transmission, status').eq('source_ref', ref).maybeSingle()
  if (!data?.title) return null
  const photo = ((data.photos as string[] | null) ?? []).find((url) => /^https:\/\//.test(url)) ?? null
  return {
    nom: brandModel(data.title as string),
    photo,
    url: data.status === 'active' && data.slug ? listingUrl({ slug: data.slug as string }) : null,
    annee: (data.year as number | null) ?? null,
    km: (data.mileage as number | null) ?? null,
    energie: (data.energy as string | null) ?? null,
    boite: (data.transmission as string | null) ?? null,
  }
}

export async function GET(request: Request) {
  if (!workerAuthorized(request)) return fail('Jeton du service invalide', 401)
  if (!canWriteLeads) return fail('Base non configurée', 503)
  if (new URL(request.url).searchParams.get('action') !== 'travail') return fail('Action inconnue')
  const admin = createAdminSupabase()

  await admin.from('plaquette_worker').upsert({ id: 'mailtsk', seen_at: new Date().toISOString(), version: request.headers.get('x-agent-version') })

  const settings = await mailtskSettings(admin)
  const [{ data: handed, error }, { data: open, error: openError }] = await Promise.all([
    admin.from('network_mails').select('id, sender, subject, body, reply_to, received_at').eq('status', 'agent').order('received_at').limit(200),
    admin.from('prospect_mails').select('*').in('status', ['nouveau', 'plaquette']).order('received_at').limit(50),
  ])
  if (error || openError) return fail((error ?? openError)!.message, 500)

  // Les mails déjà lus ont leur ligne : on ne rend que les autres.
  const ids = (handed ?? []).map((mail) => mail.id as number)
  const { data: known } = ids.length ? await admin.from('prospect_mails').select('mail_id').in('mail_id', ids) : { data: [] }
  const seen = new Set((known ?? []).map((row) => row.mail_id as number))
  const mails = (handed ?? [])
    .filter((mail) => !seen.has(mail.id as number))
    .slice(0, 25)
    .map((mail) => ({
      id: mail.id as number,
      sender: mail.sender as string,
      subject: mail.subject as string,
      body: (mail.body as string | null) ?? '',
      replyTo: (mail.reply_to as string | null) ?? null,
      receivedAt: mail.received_at as string,
      // Reçu avant la mise en service : à lire, mais sans réponse.
      ancien: !settings.since || (mail.received_at as string) < settings.since,
    }))

  const suivis = []
  for (const row of (open ?? []) as ProspectMail[]) {
    const card = row.vo_ref ? await vehicleCard(admin, row.vo_ref) : null
    suivis.push({
      id: row.id,
      status: row.status,
      voRef: row.vo_ref,
      prospectEmail: row.prospect_email,
      prospectName: row.prospect_name,
      receivedAt: row.received_at,
      vehicule: card?.nom ?? null,
      fiche: card,
      plaquette: row.vo_ref ? await plaquetteState(admin, row.vo_ref) : { etat: 'aucune' as const },
    })
  }

  return NextResponse.json({
    ok: true,
    agence: { nom: SITE.name, ville: SITE.address.city, telephone: SITE.phoneDisplay, email: SITE.email, adresse: `${SITE.address.street}, ${SITE.address.postalCode} ${SITE.address.city}`, site: SITE.url },
    reglages: { actif: settings.active, essai: settings.trial, envoiClients: settings.live, depuis: settings.since },
    mails,
    suivis,
  })
}

const body = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('contact'),
    mailId: z.number().int().positive(),
    kind: z.string().trim().max(40).nullable().optional(),
    prospectEmail: z.string().trim().toLowerCase().max(200).nullable().optional(),
    prospectName: z.string().trim().max(120).nullable().optional(),
    voRef: z.string().trim().toUpperCase().max(20).nullable().optional(),
    status: z.enum(['nouveau', 'ignore', 'erreur']),
    note: z.string().trim().max(400).nullable().optional(),
  }),
  z.object({ action: z.literal('plaquette'), id: z.string().uuid() }),
  z.object({ action: z.literal('envoyer'), id: z.string().uuid(), subject: z.string().trim().min(5).max(200), text: z.string().min(20).max(20_000), html: z.string().min(20).max(60_000) }),
  z.object({ action: z.literal('clore'), id: z.string().uuid(), status: z.enum(['erreur', 'ignore']), note: z.string().trim().max(400) }),
])

export async function POST(request: Request) {
  if (!workerAuthorized(request)) return fail('Jeton du service invalide', 401)
  if (!canWriteLeads) return fail('Base non configurée', 503)
  const parsed = body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return fail('Requête illisible', 422)
  const input = parsed.data
  const admin = createAdminSupabase()
  const settings = await mailtskSettings(admin)

  if (input.action === 'contact') {
    const { data: mail } = await admin.from('network_mails').select('id, received_at, status, sender').eq('id', input.mailId).maybeSingle()
    if (!mail || mail.status !== 'agent') return fail('Mail inconnu', 404)
    const email = input.prospectEmail && EMAIL.test(input.prospectEmail) ? input.prospectEmail : null
    const ref = input.voRef && VO.test(input.voRef) ? input.voRef : null
    // Adresse relais du site d'annonces : une par conversation (une personne, une annonce).
    const conversation = RELAY.exec((mail.sender as string | null) ?? '')?.[0].toLowerCase() ?? null
    let status: ProspectMail['status'] = input.status
    let note = input.note ?? null
    if (!settings.since || (mail.received_at as string) < settings.since) {
      status = 'ancien'
    } else if (status === 'nouveau' && (!email || !ref)) {
      status = 'erreur'
      note = [!email ? 'adresse du prospect introuvable dans le mail' : null, !ref ? 'numéro VO introuvable dans le mail' : null, note].filter(Boolean).join(' · ')
    } else if (status === 'nouveau') {
      // Une seule réponse par personne et par véhicule : chaque réponse de la personne sur le site d'annonces arrive
      // comme un nouveau mail, elle ne déclenche pas d'autre envoi. Deux clés : son adresse avec le numéro VO, et la conversation.
      const [{ data: byPerson }, { data: byConversation }] = await Promise.all([
        admin.from('prospect_mails').select('id').eq('prospect_email', email!).eq('vo_ref', ref!).in('status', SERVED).limit(1),
        conversation ? admin.from('prospect_mails').select('id').eq('conversation', conversation).in('status', SERVED).limit(1) : Promise.resolve({ data: [] as { id: string }[] }),
      ])
      if (byPerson?.length || byConversation?.length) {
        status = 'ignore'
        note = ALREADY
      }
    }
    const line = { mail_id: input.mailId, received_at: mail.received_at, kind: input.kind ?? null, prospect_email: email, prospect_name: input.prospectName || null, vo_ref: ref, conversation }
    const save = (state: ProspectMail['status'], remark: string | null) =>
      admin.from('prospect_mails').upsert({ ...line, status: state, note: remark }, { onConflict: 'mail_id', ignoreDuplicates: true }).select('id, status').maybeSingle()
    let { data: row, error } = await save(status, note)
    // Verrou de la base (deux mails de la même personne lus au même instant) : le second est classé sans réponse.
    if (error?.code === '23505' && status === 'nouveau') ({ data: row, error } = await save('ignore', ALREADY))
    if (error) return fail(error.message, 500)
    return NextResponse.json({ ok: true, id: row?.id ?? null, status: row?.status ?? 'deja_lu' })
  }

  const { data: found } = await admin.from('prospect_mails').select('*').eq('id', input.id).maybeSingle()
  const row = found as ProspectMail | null
  if (!row) return fail('Contact inconnu', 404)

  if (input.action === 'clore') {
    if (row.status !== 'nouveau' && row.status !== 'plaquette') return fail('Ce contact n’est plus en cours', 409)
    const { error } = await admin.from('prospect_mails').update({ status: input.status, note: input.note }).eq('id', row.id)
    if (error) return fail(error.message, 500)
    return NextResponse.json({ ok: true })
  }

  if (row.status !== 'nouveau' && row.status !== 'plaquette') return fail('Ce contact n’est plus en cours', 409)
  if (!row.vo_ref || !row.prospect_email) return fail('Contact incomplet', 409)
  if (!settings.active) return fail('La réponse automatique est éteinte', 409)

  if (input.action === 'plaquette') {
    let state = await plaquetteState(admin, row.vo_ref)
    if (state.etat === 'aucune') {
      // Comme la demande faite depuis la fiche du véhicule : lien du mandat s'il est connu, sinon le numéro VO que le service du Mac résout.
      // Frais : ceux de l'annonce (identiques à ceux de la fiche du mandat, que la plaquette reprend quand rien n'est saisi).
      const { data: listing } = await admin.from('listings').select('id, title, fees, price').eq('source_ref', row.vo_ref).maybeSingle()
      const { data: history } = listing ? await admin.from('listing_histories').select('mandate_url').eq('listing_id', listing.id).maybeSingle() : { data: null }
      const { data: created, error } = await admin
        .from('plaquettes')
        .insert({ url: (history?.mandate_url as string | null | undefined) ?? row.vo_ref, ref: row.vo_ref, title: (listing?.title as string | undefined) ?? null, status: 'en_attente', origin: 'mailtsk', ...(listing?.fees != null ? { road_fees_eur: listing.fees } : {}), ...(listing?.price != null ? { price_eur: listing.price } : {}) })
        .select('id')
        .single()
      if (error || !created) return fail(error?.message ?? 'Demande de plaquette impossible', 500)
      state = { etat: 'en_cours', id: created.id as string }
    }
    if (state.id) await admin.from('prospect_mails').update({ status: 'plaquette', plaquette_id: state.id }).eq('id', row.id)
    return NextResponse.json({ ok: true, plaquette: state })
  }

  // action === 'envoyer'
  const state = await plaquetteState(admin, row.vo_ref)
  if (state.etat !== 'prete' || !state.id) return fail('La plaquette n’est pas prête', 409)
  const recipient = settings.trial ?? (settings.live ? row.prospect_email : null)
  if (!recipient) return fail('L’envoi aux clients n’est pas ouvert et aucune adresse d’essai n’est réglée', 409)
  const { data: queued, error } = await admin
    .from('prospect_mails')
    .update({ status: 'a_envoyer', plaquette_id: state.id, recipient, trial: Boolean(settings.trial), subject: input.subject, body_text: input.text, body_html: input.html, queued_at: new Date().toISOString(), send_error: null })
    .eq('id', row.id)
    .in('status', ['nouveau', 'plaquette'])
    .select('id')
  if (error) return fail(error.message, 500)
  if (!queued?.length) return fail('Ce contact n’est plus en cours', 409)
  return NextResponse.json({ ok: true, essai: Boolean(settings.trial) })
}
