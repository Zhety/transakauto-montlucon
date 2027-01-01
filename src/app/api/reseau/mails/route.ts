import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { parseNetworkMail } from '@/lib/network-mail'
import { MAILTSK_SINCE_KEY, type ProspectMail, isProspectSender, mailtskSettings } from '@/lib/prospect-mails'
import { SITE } from '@/lib/site'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Porte d'entrée des demandes du site du réseau, reçues par e-mail dans la
 * boîte Gmail de l'agence. Le script installé dans cette boîte
 * (`scripts/gmail-leads.gs`) appelle cette route toutes les cinq minutes :
 *
 *   POST { etape: 'apercu', messages: [{ id, from, subject, date }] }
 *        une seule fois à l'installation : expéditeurs et objets récents, pour
 *        reconnaître les mails du réseau et fixer le filtre ;
 *   POST { etape: 'mails',  messages: [{ id, from, subject, date, body }] }
 *        les mails qui passent le filtre, chacun gardé une seule fois.
 *
 * Réponse : { ok, filtre } — `filtre` est la recherche Gmail à appliquer
 * (réglage `mails_reseau_filtre` de `agency_settings`), null tant qu'elle n'est
 * pas fixée. Le script la retient à la première réception et ne la change plus.
 *
 * À chaque appel, les mails complets pas encore traités deviennent des leads du
 * tableau (`src/lib/network-mail.ts`), datés de la réception du mail : une
 * demande d'estimation crée un lead « estimation », la question d'un acheteur
 * sur une annonce un lead « contact ».
 * Aucun e-mail n'est envoyé : l'agence a déjà le mail d'origine dans sa boîte.
 * Réglage `mails_reseau_depuis` (date ISO) : les mails reçus avant restent en
 * attente, sans lead.
 *
 * Contacts des sites d'annonces (Leboncoin) : ces mails ne deviennent pas des
 * leads, ils sont confiés à l'agent « mailtsk » du Mac (`src/lib/prospect-mails.ts`).
 * Quand le script annonce sa version 2 ou plus, la réponse porte aussi
 * `aEnvoyer` : les réponses prêtes, que le script envoie depuis la boîte de
 * l'agence avec la plaquette PDF en pièce jointe (`/api/reseau/mails/piece`),
 * puis dont il rend compte par
 *   POST { etape: 'envoyes', resultats: [{ id, ok, erreur }] }
 *
 * Jeton : `Authorization: Bearer <MAILS_RESEAU_TOKEN>`.
 */
const FILTER_KEY = 'mails_reseau_filtre'
const SINCE_KEY = 'mails_reseau_depuis'

type Admin = ReturnType<typeof createAdminSupabase>

/** Transforme les mails en attente en leads ; chaque mail n'est pris qu'une fois (passage de « recu » à un autre état). */
async function processPending(admin: Admin, since: string | null): Promise<void> {
  let query = admin.from('network_mails').select('id, sender, subject, body, received_at').eq('kind', 'mail').eq('status', 'recu').order('received_at').limit(50)
  if (since) query = query.gte('received_at', since)
  const { data: pending, error } = await query
  if (error) throw new Error(error.message)

  for (const mail of pending ?? []) {
    // Contact d'un site d'annonces : pas un lead, l'agent du Mac s'en charge.
    if (isProspectSender(mail.sender as string)) {
      await admin.from('network_mails').update({ status: 'agent' }).eq('id', mail.id).eq('status', 'recu')
      continue
    }
    const parsed = parseNetworkMail(mail.subject as string, (mail.body as string | null) ?? '')
    const status = parsed.kind === 'inconnu' ? 'illisible' : 'lead'
    const note = parsed.kind === 'inconnu' ? parsed.reason : null
    const { data: taken } = await admin.from('network_mails').update({ status, note }).eq('id', mail.id).eq('status', 'recu').select('id')
    if (!taken?.length || parsed.kind === 'inconnu') continue

    const { data: lead, error: insertError } = await admin
      .from('leads')
      .insert({ ...parsed.row, created_at: mail.received_at })
      .select('id')
      .single()
    if (insertError || !lead) {
      console.error('[réseau] lead non créé', insertError?.message)
      await admin.from('network_mails').update({ status: 'illisible', note: `Lead non créé : ${insertError?.message ?? 'erreur inconnue'}`.slice(0, 300) }).eq('id', mail.id)
      continue
    }
    await admin.from('network_mails').update({ lead_id: lead.id }).eq('id', mail.id)
  }
}

function authorized(request: Request): boolean {
  const expected = process.env.MAILS_RESEAU_TOKEN
  const header = request.headers.get('authorization') ?? ''
  const given = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!expected || !given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

const message = z.object({
  id: z.string().min(1).max(200),
  from: z.string().max(400),
  subject: z.string().max(1000),
  date: z.string().datetime(),
  body: z.string().max(60_000).optional(),
  replyTo: z.string().max(400).optional(),
})
const payload = z.object({
  etape: z.enum(['apercu', 'mails', 'envoyes']),
  /** Version du script de la boîte Gmail : à partir de 2, il sait envoyer les réponses prêtes. */
  version: z.number().int().min(1).max(99).optional(),
  messages: z.array(message).max(300).default([]),
  resultats: z.array(z.object({ id: z.string().uuid(), ok: z.boolean(), erreur: z.string().max(400).optional() })).max(50).optional(),
})

/** Réponses rendues au script à chaque passage, au plus. */
const SEND_BATCH = 5

export async function POST(request: Request) {
  if (!authorized(request)) return NextResponse.json({ ok: false, error: 'Accès refusé.' }, { status: 401 })
  if (!canWriteLeads) return NextResponse.json({ ok: false, error: 'Base non configurée.' }, { status: 503 })

  const parsed = payload.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: 'Envoi illisible.' }, { status: 400 })
  const { etape, messages } = parsed.data
  const version = parsed.data.version ?? 1
  const admin = createAdminSupabase()

  // Compte rendu des envois faits par le script.
  for (const result of etape === 'envoyes' ? (parsed.data.resultats ?? []) : []) {
    await admin
      .from('prospect_mails')
      .update(result.ok ? { status: 'envoye', sent_at: new Date().toISOString(), send_error: null } : { send_error: (result.erreur ?? 'envoi refusé').slice(0, 400) })
      .eq('id', result.id)
      .eq('status', 'a_envoyer')
  }

  if (messages.length > 0) {
    const rows = messages.map((item) => ({
      gmail_id: item.id,
      received_at: item.date,
      sender: item.from,
      subject: item.subject,
      ...(etape === 'mails' ? { body: item.body ?? '', kind: 'mail', reply_to: item.replyTo?.trim() || null } : { kind: 'apercu' }),
    }))
    // Un aperçu est complété quand le mail entier arrive ; un renvoi ne touche ni à l'état du mail ni à son lead.
    const { error } =
      etape === 'mails'
        ? await admin.from('network_mails').upsert(rows, { onConflict: 'gmail_id' })
        : await admin.from('network_mails').upsert(rows, { onConflict: 'gmail_id', ignoreDuplicates: true })
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  }

  const { data: settings, error } = await admin.from('agency_settings').select('key, value').in('key', [FILTER_KEY, SINCE_KEY])
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  const setting = (key: string) => {
    const value = settings?.find((item) => item.key === key)?.value
    return typeof value === 'string' && value.trim() ? value.trim() : null
  }

  try {
    await processPending(admin, setting(SINCE_KEY))
  } catch (cause) {
    // Les mails sont enregistrés : le traitement sera repris au prochain passage.
    console.error('[réseau] traitement des mails', cause)
  }

  // Réponses prêtes (plaquette jointe) : seulement pour un script qui sait les envoyer.
  let aEnvoyer: Array<{ id: string; to: string; subject: string; text: string; html: string; nom: string; pieces: Array<{ nom: string; url: string }> }> = []
  if (version >= 2) {
    const prospects = await mailtskSettings(admin)
    // Première connexion d'un script qui sait répondre : la mise en service date de cet instant, les mails plus anciens restent sans réponse.
    if (!prospects.since) await admin.from('agency_settings').upsert({ key: MAILTSK_SINCE_KEY, value: new Date().toISOString() }, { onConflict: 'key', ignoreDuplicates: true })
    if (prospects.active) {
      const { data: ready } = await admin.from('prospect_mails').select('*').eq('status', 'a_envoyer').order('queued_at').limit(SEND_BATCH)
      const rows = ((ready ?? []) as ProspectMail[]).filter((row) => row.recipient && row.subject && row.body_text && row.body_html && row.plaquette_id)
      const ids = rows.map((row) => row.plaquette_id as string)
      const { data: files } = ids.length ? await admin.from('plaquettes').select('id, pdf_filename, pdf_path, status').in('id', ids) : { data: [] }
      const origin = new URL(request.url).origin
      aEnvoyer = rows.flatMap((row) => {
        const file = (files ?? []).find((item) => item.id === row.plaquette_id)
        // Sans plaquette prête, le mail ne part pas : il n'a pas d'autre objet.
        if (!file || file.status !== 'prete' || !file.pdf_path) return []
        return [{ id: row.id, to: row.recipient!, subject: row.subject!, text: row.body_text!, html: row.body_html!, nom: SITE.name, pieces: [{ nom: (file.pdf_filename as string | null) ?? 'plaquette.pdf', url: `${origin}/api/reseau/mails/piece?id=${row.id}` }] }]
      })
    }
  }
  return NextResponse.json({ ok: true, filtre: setting(FILTER_KEY), recus: messages.length, aEnvoyer })
}
