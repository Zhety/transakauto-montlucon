import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { type AgencySale, type AgencyUser, DOCUMENT_KIND_LABEL, documentFilename } from '@/lib/agency'
import { checkResultSchema, saleSnapshot } from '@/lib/agency-documents'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Interface de l'agent « factures » qui tourne sur le Mac de l'agence
 * (dossier agent_tsk_facture). Même jeton que le service plaquettes
 * (PLAQUETTE_WORKER_TOKEN, ou FACTURE_WORKER_TOKEN s'il est défini).
 *
 *   GET  ?action=ping                 signe de vie
 *   GET  ?action=claim                prend la plus ancienne pièce en attente : { document, sale, fileUrl }
 *   POST ?action=done&id=<uuid>       JSON = résultat (checkResultSchema)
 *   POST ?action=fail&id=<uuid>       JSON { error }
 */
function authorized(request: Request): boolean {
  const expected = process.env.FACTURE_WORKER_TOKEN || process.env.PLAQUETTE_WORKER_TOKEN
  const header = request.headers.get('authorization') ?? ''
  const given = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!expected || !given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

const denied = () => NextResponse.json({ ok: false, errors: ['Jeton du service invalide'] }, { status: 401 })
const failure = (message: string, status = 500) => NextResponse.json({ ok: false, errors: [message] }, { status })

/** Les pièces « en cours » depuis plus de 30 min sont rendues à la file (agent interrompu). */
async function releaseStale(admin: ReturnType<typeof createAdminSupabase>) {
  const limit = new Date(Date.now() - 30 * 60 * 1000).toISOString()
  await admin.from('agency_sale_documents').update({ check_status: 'en_attente' }).eq('check_status', 'en_cours').lt('checked_at', limit)
}

export async function GET(request: Request) {
  if (!authorized(request)) return denied()
  if (!canWriteLeads) return failure('Supabase non configuré')

  const action = new URL(request.url).searchParams.get('action')
  const admin = createAdminSupabase()

  const { error: pingError } = await admin
    .from('plaquette_worker')
    .upsert({ id: 'facture', seen_at: new Date().toISOString(), version: request.headers.get('x-worker-version') })
  if (pingError) return failure(pingError.message)
  if (action === 'ping') return NextResponse.json({ ok: true })

  if (action === 'claim') {
    await releaseStale(admin)
    const { data: next, error: nextError } = await admin
      .from('agency_sale_documents')
      .select('id, agency_sales!inner(draft)')
      .eq('check_status', 'en_attente')
      // Une pièce remplacée entre-temps n'est plus lue.
      .is('replaced_at', null)
      // Les pièces d'un brouillon attendent la validation de la vente.
      .eq('agency_sales.draft', false)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle()
    if (nextError) return failure(nextError.message)
    if (!next) return NextResponse.json({ ok: true, document: null })

    // `checked_at` sert ici d'heure de prise : seul le passage en_attente → en_cours gagne.
    const { data: doc, error: claimError } = await admin
      .from('agency_sale_documents')
      .update({ check_status: 'en_cours', checked_at: new Date().toISOString() })
      .eq('id', next.id)
      .eq('check_status', 'en_attente')
      .select('*')
      .maybeSingle()
    if (claimError) return failure(claimError.message)
    if (!doc) return NextResponse.json({ ok: true, document: null })

    const { data: sale } = await admin.from('agency_sales').select('*').eq('id', doc.sale_id).maybeSingle()
    if (!sale) {
      await admin.from('agency_sale_documents').update({ check_status: 'erreur', check_error: 'Vente introuvable' }).eq('id', doc.id)
      return NextResponse.json({ ok: true, document: null })
    }
    const { data: seller } = await admin.from('agency_users').select('first_name, last_name').eq('id', sale.seller_id).maybeSingle()
    const { data: signed, error: signError } = await admin.storage.from('agency-docs').createSignedUrl(doc.storage_path, 900)
    if (signError || !signed) return failure(`Lien du fichier indisponible : ${signError?.message ?? ''}`)

    return NextResponse.json({
      ok: true,
      document: {
        id: doc.id,
        filename: doc.filename,
        sizeBytes: doc.size_bytes,
        kind: doc.kind,
        kindLabel: DOCUMENT_KIND_LABEL[doc.kind as keyof typeof DOCUMENT_KIND_LABEL] ?? 'Autre pièce',
        // Précision laissée par un admin après une mauvaise lecture : l'agent en tient compte.
        hint: doc.check_hint ?? null,
        // Nom normalisé pour la copie conservée sur le Mac, et numéro de dépôt (les versions suivantes ne l'écrasent pas).
        mirrorName: documentFilename(sale as AgencySale, doc.kind, doc.filename),
        version: doc.version ?? 1,
      },
      sale: saleSnapshot(sale as AgencySale, seller as Pick<AgencyUser, 'first_name' | 'last_name'> | null),
      fileUrl: signed.signedUrl,
    })
  }

  return failure('Action inconnue', 400)
}

const failSchema = z.object({ error: z.string().min(1).max(2000) })

export async function POST(request: Request) {
  if (!authorized(request)) return denied()
  if (!canWriteLeads) return failure('Supabase non configuré')

  const url = new URL(request.url)
  const action = url.searchParams.get('action')
  const id = url.searchParams.get('id') ?? ''
  if (!z.string().uuid().safeParse(id).success) return failure('Identifiant invalide', 422)
  const admin = createAdminSupabase()
  const body = await request.json().catch(() => null)

  if (action === 'fail') {
    const parsed = failSchema.safeParse(body)
    if (!parsed.success) return failure('Corps invalide', 422)
    const { error } = await admin
      .from('agency_sale_documents')
      .update({ check_status: 'erreur', check_error: parsed.data.error, checked_at: new Date().toISOString() })
      .eq('id', id)
    if (error) return failure(error.message)
    return NextResponse.json({ ok: true })
  }

  if (action === 'done') {
    const parsed = checkResultSchema.safeParse(body)
    if (!parsed.success) {
      const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')} : ${issue.message}`).slice(0, 4)
      return failure(`Résultat invalide — ${issues.join(' · ')}`, 422)
    }
    const { data: doc } = await admin.from('agency_sale_documents').select('sale_id').eq('id', id).maybeSingle()
    if (!doc) return failure('Pièce introuvable', 404)
    const { data: sale } = await admin.from('agency_sales').select('*').eq('id', doc.sale_id).maybeSingle()

    const { error } = await admin
      .from('agency_sale_documents')
      .update({
        check_status: parsed.data.verdict,
        check_result: parsed.data,
        check_error: null,
        checked_at: new Date().toISOString(),
        checked_sale: sale ? saleSnapshot(sale as AgencySale, null) : null,
      })
      .eq('id', id)
    if (error) return failure(error.message)
    return NextResponse.json({ ok: true })
  }

  return failure('Action inconnue', 400)
}
