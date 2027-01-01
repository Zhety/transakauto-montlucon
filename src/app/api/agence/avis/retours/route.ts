import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { isBounceReaderConfigured, readBounces } from '@/lib/mail-bounces'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Demandes d'avis revenues « non remises ». Appelée toutes les dix minutes par
 * la base (pg_cron), elle lit les avis de non-remise de la boîte d'envoi
 * (`src/lib/mail-bounces.ts`, lecture seule) et marque les demandes d'avis
 * parties à ces adresses : la fenêtre « Avis Google » et la colonne « Avis »
 * disent alors que l'adresse est à corriger.
 *
 *   GET            marque les demandes concernées
 *   GET ?dry=1     compte seulement, sans rien écrire
 *
 * La réponse ne contient que des nombres, jamais d'adresse.
 * Jeton : `Authorization: Bearer <RAPPORT_TOKEN>` (le même que le point du jour).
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

/** Un avis de non-remise est rapproché d'une demande partie au plus ce nombre de jours avant lui. */
const WINDOW_DAYS = 4

export async function GET(request: Request) {
  if (!authorized(request)) return NextResponse.json({ ok: false, error: 'Jeton invalide' }, { status: 401 })
  if (!canWriteLeads) return NextResponse.json({ ok: false, error: 'Base non configurée' }, { status: 503 })
  if (!isBounceReaderConfigured) return NextResponse.json({ ok: false, error: 'Lecture de la boîte d’envoi non configurée' }, { status: 503 })
  const dry = new URL(request.url).searchParams.get('dry') === '1'

  let read: Awaited<ReturnType<typeof readBounces>>
  try {
    read = await readBounces()
  } catch (cause) {
    return NextResponse.json({ ok: false, error: `Boîte d’envoi illisible : ${cause instanceof Error ? cause.message : String(cause)}`.slice(0, 300) }, { status: 502 })
  }

  const admin = createAdminSupabase()
  let matched = 0
  let marked = 0
  for (const bounce of read.bounces) {
    const from = new Date(Date.parse(bounce.at) - WINDOW_DAYS * 86_400_000).toISOString()
    const { data: requests, error } = await admin.from('review_requests').select('id, sale_id, party, bounced_at').ilike('email', bounce.recipient.replace(/[%_\\]/g, '\\$&')).gte('created_at', from).lte('created_at', bounce.at)
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
    for (const row of requests ?? []) {
      matched++
      if (row.bounced_at || dry) continue
      const { data: done } = await admin.from('review_requests').update({ bounced_at: bounce.at, bounce_reason: bounce.reason }).eq('id', row.id).is('bounced_at', null).select('id')
      if (!done?.length) continue
      marked++
      if (!row.sale_id) continue
      // La vente ne retient le retour que s'il concerne sa dernière demande à cette personne.
      const { data: latest } = await admin.from('review_requests').select('id').eq('sale_id', row.sale_id).eq('party', row.party).order('created_at', { ascending: false }).limit(1).maybeSingle()
      if (latest?.id === row.id) await admin.from('agency_sales').update({ [`${row.party}_review_bounced_at`]: bounce.at }).eq('id', row.sale_id)
    }
  }
  return NextResponse.json({ ok: true, dry, avis: read.notices, adresses: read.bounces.length, demandes: matched, marquees: marked })
}
