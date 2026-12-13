import { NextResponse } from 'next/server'
import { z } from 'zod'
import { historySchema } from '@/lib/plaquette/agent'
import { sanitizeHistory } from '@/lib/plaquette/content'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'
import { type HistoryStatus, historySummaryText } from '@/lib/vehicles'
import { workerAuthorized } from '@/lib/worker-auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Interface du service « plaquettes » du Mac pour l'historique d'entretien des
 * véhicules du stock. Le serveur distribue le travail et range le résultat ;
 * la lecture des pièces (mytransak + Claude Code) se fait entièrement sur le Mac.
 *
 *   GET  ?action=claim                 → { job } : le prochain véhicule à lire (ou à revérifier), ou null
 *   POST ?action=done&id=<listing_id>  JSON { mandateId, mandateUrl, signature, documents, unchanged?, history? }
 *   POST ?action=fail&id=<listing_id>  JSON { error }
 *
 * Rythme : une annonce nouvelle est lue dès son arrivée ; ensuite les pièces
 * du mandat sont revérifiées toutes les RECHECK_HOURS (relecture seulement si
 * une pièce a été ajoutée ou remplacée). Une erreur est retentée après RETRY_HOURS.
 */
const RECHECK_HOURS = 12
const RETRY_HOURS = 3
/** Une lecture bloquée depuis plus longtemps est redonnée. */
const STALE_MINUTES = 45

const denied = () => NextResponse.json({ ok: false, errors: ['Jeton du service invalide'] }, { status: 401 })
const failure = (message: string, status = 500) => NextResponse.json({ ok: false, errors: [message] }, { status })

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()

export async function GET(request: Request) {
  if (!workerAuthorized(request)) return denied()
  if (!canWriteLeads) return failure('Supabase non configuré')
  const action = new URL(request.url).searchParams.get('action')
  const admin = createAdminSupabase()
  if (action === 'ping') return NextResponse.json({ ok: true })
  if (action !== 'claim') return failure('Action inconnue', 400)

  type Row = { listing_id: string; source_ref: string; status: HistoryStatus; documents_signature: string | null }
  // Jointure interne : seuls les véhicules encore en ligne sont lus.
  const base = () => admin.from('listing_histories').select('listing_id, source_ref, status, documents_signature, listing:listings!inner(status)').eq('listing.status', 'active')
  const first = async (query: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Row | null> => {
    const { data, error } = await query
    if (error) throw new Error(error.message)
    return ((data as Row[] | null) ?? [])[0] ?? null
  }

  try {
    const candidate =
      (await first(base().eq('status', 'a_lire').order('requested_at', { ascending: true }).limit(1))) ??
      (await first(base().eq('status', 'en_cours').lt('started_at', hoursAgo(STALE_MINUTES / 60)).order('started_at', { ascending: true }).limit(1))) ??
      (await first(base().eq('status', 'erreur').or(`checked_at.is.null,checked_at.lt.${hoursAgo(RETRY_HOURS)}`).order('requested_at', { ascending: true }).limit(1))) ??
      (await first(base().in('status', ['prete', 'sans_piece']).or(`checked_at.is.null,checked_at.lt.${hoursAgo(RECHECK_HOURS)}`).order('checked_at', { ascending: true, nullsFirst: true }).limit(1)))
    if (!candidate) return NextResponse.json({ ok: true, job: null })

    const previous = candidate.status
    const { data: claimed, error } = await admin
      .from('listing_histories')
      .update({ status: 'en_cours', started_at: new Date().toISOString() })
      .eq('listing_id', candidate.listing_id)
      .eq('status', previous)
      .select('listing_id, source_ref, documents_signature')
      .maybeSingle()
    if (error) return failure(error.message)
    if (!claimed) return NextResponse.json({ ok: true, job: null })
    return NextResponse.json({
      ok: true,
      job: { listingId: claimed.listing_id, sourceRef: claimed.source_ref, previousStatus: previous, knownSignature: previous === 'prete' || previous === 'sans_piece' ? claimed.documents_signature : null },
    })
  } catch (cause) {
    return failure(cause instanceof Error ? cause.message : 'Lecture impossible')
  }
}

const documentSchema = z.object({
  id: z.string().max(80),
  kind: z.enum(['controle_technique', 'entretien', 'autre']),
  label: z.string().max(120),
  filename: z.string().max(200),
  sentOn: z.string().max(20).nullable(),
})

const doneSchema = z.object({
  mandateId: z.string().max(20),
  mandateUrl: z.string().url(),
  signature: z.string().max(40),
  documents: z.array(documentSchema).max(50),
  unchanged: z.boolean().optional(),
  // Le schéma zod v4 de la plaquette est revalidé côté serveur.
  history: z.unknown().nullable().optional(),
  agent: z.string().max(60).nullable().optional(),
})

export async function POST(request: Request) {
  if (!workerAuthorized(request)) return denied()
  if (!canWriteLeads) return failure('Supabase non configuré')
  const url = new URL(request.url)
  const action = url.searchParams.get('action')
  const id = url.searchParams.get('id') ?? ''
  if (!z.string().uuid().safeParse(id).success) return failure('Identifiant de véhicule invalide', 422)
  const admin = createAdminSupabase()
  const now = new Date().toISOString()

  if (action === 'fail') {
    const parsed = z.object({ error: z.string().min(1).max(2000) }).safeParse(await request.json().catch(() => null))
    if (!parsed.success) return failure('Corps invalide', 422)
    const { error } = await admin.from('listing_histories').update({ status: 'erreur', error: parsed.data.error, checked_at: now }).eq('listing_id', id)
    if (error) return failure(error.message)
    return NextResponse.json({ ok: true })
  }

  if (action !== 'done') return failure('Action inconnue', 400)
  const parsed = doneSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return failure(`Corps invalide : ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}`, 422)
  const body = parsed.data

  const { data: current } = await admin.from('listing_histories').select('status, history, summary_text').eq('listing_id', id).maybeSingle()
  if (!current) return failure('Véhicule inconnu', 404)

  const base = { mandate_id: body.mandateId, mandate_url: body.mandateUrl, documents: body.documents, documents_signature: body.signature, checked_at: now, error: null, agent: body.agent ?? null }

  if (body.unchanged) {
    // Pièces inchangées : on garde le résumé existant et on note la vérification.
    const status: HistoryStatus = current.history ? 'prete' : 'sans_piece'
    const { error } = await admin.from('listing_histories').update({ ...base, status }).eq('listing_id', id)
    if (error) return failure(error.message)
    return NextResponse.json({ ok: true, status })
  }

  if (!body.documents.length) {
    const { error } = await admin.from('listing_histories').update({ ...base, status: 'sans_piece', history: null, summary_text: null, read_at: now }).eq('listing_id', id)
    if (error) return failure(error.message)
    return NextResponse.json({ ok: true, status: 'sans_piece' })
  }

  const validated = historySchema.nullable().safeParse(body.history ?? null)
  if (!validated.success) return failure('Historique illisible', 422)
  // Deuxième passage du nettoyage côté serveur : aucune coordonnée ne doit rester.
  const history = sanitizeHistory(validated.data)
  const { data: listing } = await admin.from('listings').select('title').eq('id', id).maybeSingle()
  const summary = history && listing ? historySummaryText({ title: listing.title as string }, history) : null
  const status: HistoryStatus = history ? 'prete' : 'sans_piece'
  const { error } = await admin.from('listing_histories').update({ ...base, status, history, summary_text: summary, read_at: now }).eq('listing_id', id)
  if (error) return failure(error.message)
  return NextResponse.json({ ok: true, status })
}
