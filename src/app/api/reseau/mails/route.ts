import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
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
 * Jeton : `Authorization: Bearer <MAILS_RESEAU_TOKEN>`.
 */
const FILTER_KEY = 'mails_reseau_filtre'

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
})
const payload = z.object({
  etape: z.enum(['apercu', 'mails']),
  messages: z.array(message).max(300),
})

export async function POST(request: Request) {
  if (!authorized(request)) return NextResponse.json({ ok: false, error: 'Accès refusé.' }, { status: 401 })
  if (!canWriteLeads) return NextResponse.json({ ok: false, error: 'Base non configurée.' }, { status: 503 })

  const parsed = payload.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ ok: false, error: 'Envoi illisible.' }, { status: 400 })
  const { etape, messages } = parsed.data
  const admin = createAdminSupabase()

  if (messages.length > 0) {
    const rows = messages.map((item) => ({
      gmail_id: item.id,
      received_at: item.date,
      sender: item.from,
      subject: item.subject,
      ...(etape === 'mails' ? { body: item.body ?? '', kind: 'mail' } : { kind: 'apercu' }),
    }))
    // Un aperçu est complété quand le mail entier arrive ; un renvoi ne touche ni à l'état du mail ni à son lead.
    const { error } =
      etape === 'mails'
        ? await admin.from('network_mails').upsert(rows, { onConflict: 'gmail_id' })
        : await admin.from('network_mails').upsert(rows, { onConflict: 'gmail_id', ignoreDuplicates: true })
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  }

  const { data: setting, error } = await admin.from('agency_settings').select('value').eq('key', FILTER_KEY).maybeSingle()
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  const filtre = typeof setting?.value === 'string' && setting.value.trim() ? setting.value.trim() : null
  return NextResponse.json({ ok: true, filtre, recus: messages.length })
}
