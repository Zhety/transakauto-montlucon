import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { type AgencySale, type DocumentKind, documentFilename } from '@/lib/agency'
import { getAgencySession } from '@/lib/agency-auth'
import { DOCUMENT_MAX_BYTES } from '@/lib/agency-documents'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status })
const BUCKET = 'agency-docs'

/**
 * Pièces du dossier de vente (bucket privé `agency-docs`). Le navigateur
 * convertit photos et PDF en un seul PDF, puis l'envoie directement au
 * stockage avec un lien signé : le fichier ne transite pas par Vercel.
 *
 *   POST   ?action=prepare  JSON { saleId, kind, size }         → { path, token, filename }
 *   POST   ?action=commit   JSON { saleId, kind, path, original } enregistre la pièce ; celle du même type passe en historique
 *   GET    ?id=<doc>                                             redirige vers un lien signé (aperçu)
 *   DELETE ?id=<doc>                                             retire la pièce (une pièce typée reste en historique)
 *
 * Historique : une pièce typée remplacée ou retirée n'est jamais effacée. Elle
 * garde son fichier, reçoit `replaced_at` (et `replaced_by`), et le nouveau
 * dépôt porte le numéro de version suivant. À partir de la version 2, la page
 * Contrôles signale la pièce aux administrateurs.
 */
const KINDS: [DocumentKind, ...DocumentKind[]] = ['bon_reservation', 'attestation_vente', 'infos_vente', 'cession', 'carte_grise', 'controle_technique', 'garantie', 'autre']

const prepareSchema = z.object({
  saleId: z.string().uuid(),
  kind: z.enum(KINDS),
  size: z.number().int().positive().max(DOCUMENT_MAX_BYTES),
})

const commitSchema = z.object({
  saleId: z.string().uuid(),
  kind: z.enum(KINDS),
  path: z.string().min(1).max(300),
  original: z.string().max(200).optional(),
})

async function allowed(saleId: string) {
  const session = await getAgencySession()
  if (session.status !== 'ok') return null
  const { data } = await createAdminSupabase().from('agency_sales').select('*').eq('id', saleId).maybeSingle()
  if (!data) return null
  const sale = data as AgencySale
  if (session.user.role === 'admin' || sale.seller_id === session.user.id) return { user: session.user, sale }
  return null
}

export async function POST(request: NextRequest) {
  if (!canWriteLeads) return fail('Clé de service Supabase absente.', 500)
  const action = request.nextUrl.searchParams.get('action')
  const body = await request.json().catch(() => null)
  const admin = createAdminSupabase()

  if (action === 'prepare') {
    const parsed = prepareSchema.safeParse(body)
    if (!parsed.success) return fail('Requête incomplète (fichier de 20 Mo max).')
    const access = await allowed(parsed.data.saleId)
    if (!access) return fail('Accès refusé.', 403)
    const path = `ventes/${parsed.data.saleId}/${parsed.data.kind}-${crypto.randomUUID()}.pdf`
    const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(path)
    if (error || !data) return fail(`Dépôt impossible : ${error?.message ?? 'lien indisponible'}`, 500)
    return NextResponse.json({ path: data.path, token: data.token, filename: documentFilename(access.sale, parsed.data.kind) })
  }

  if (action === 'commit') {
    const parsed = commitSchema.safeParse(body)
    if (!parsed.success) return fail('Requête incomplète.')
    const { saleId, kind, path, original } = parsed.data
    const access = await allowed(saleId)
    if (!access) return fail('Accès refusé.', 403)
    if (!path.startsWith(`ventes/${saleId}/${kind}-`) || !path.endsWith('.pdf')) return fail('Chemin inattendu.')

    // Le fichier doit bien être arrivé dans le stockage.
    const folder = path.slice(0, path.lastIndexOf('/'))
    const name = path.slice(path.lastIndexOf('/') + 1)
    const { data: listed } = await admin.storage.from(BUCKET).list(folder, { search: name, limit: 5 })
    const object = listed?.find((item) => item.name === name)
    if (!object) return fail('Le fichier n\'est pas arrivé dans le stockage, réessayez.', 409)
    const size = Number((object.metadata as { size?: number } | null)?.size ?? 0)

    const filename = documentFilename(access.sale, kind, original)
    const now = new Date().toISOString()
    // Une seule pièce courante par type : les précédentes passent en historique, le fichier reste.
    let version = 1
    const previousIds: string[] = []
    if (kind !== 'autre') {
      const { data: previous } = await admin.from('agency_sale_documents').select('id, version, replaced_at').eq('sale_id', saleId).eq('kind', kind)
      for (const doc of previous ?? []) {
        version = Math.max(version, Number(doc.version) + 1)
        if (!doc.replaced_at) previousIds.push(doc.id)
      }
      if (previousIds.length) await admin.from('agency_sale_documents').update({ replaced_at: now }).in('id', previousIds)
    }

    const { data, error } = await admin
      .from('agency_sale_documents')
      .insert({ sale_id: saleId, uploaded_by: access.user.id, kind, filename, storage_path: path, size_bytes: size, version })
      .select('*')
      .single()
    if (error || !data) {
      if (previousIds.length) await admin.from('agency_sale_documents').update({ replaced_at: null }).in('id', previousIds)
      await admin.storage.from(BUCKET).remove([path])
      return fail(error?.message ?? 'Pièce non enregistrée.', 500)
    }
    let replaced: unknown[] = []
    if (previousIds.length) {
      const { data: archived } = await admin.from('agency_sale_documents').update({ replaced_by: data.id }).in('id', previousIds).select('*')
      replaced = archived ?? []
    }
    return NextResponse.json({ document: data, replaced })
  }

  return fail('Action inconnue.')
}

async function findDocument(request: NextRequest) {
  const id = request.nextUrl.searchParams.get('id') ?? ''
  if (!z.string().uuid().safeParse(id).success) return null
  const { data } = await createAdminSupabase().from('agency_sale_documents').select('*').eq('id', id).maybeSingle()
  return data
}

export async function GET(request: NextRequest) {
  if (!canWriteLeads) return fail('Clé de service Supabase absente.', 500)
  const doc = await findDocument(request)
  if (!doc) return fail('Pièce introuvable.', 404)
  if (!(await allowed(doc.sale_id))) return fail('Accès refusé.', 403)

  const { data, error } = await createAdminSupabase().storage.from(BUCKET).createSignedUrl(doc.storage_path, 600)
  if (error || !data) return fail('Lien indisponible.', 500)
  return NextResponse.redirect(data.signedUrl, { headers: { 'Cache-Control': 'no-store' } })
}

export async function DELETE(request: NextRequest) {
  if (!canWriteLeads) return fail('Clé de service Supabase absente.', 500)
  const doc = await findDocument(request)
  if (!doc) return fail('Pièce introuvable.', 404)
  if (!(await allowed(doc.sale_id))) return fail('Accès refusé.', 403)

  const admin = createAdminSupabase()
  // Pièce typée courante : retirée mais conservée en historique (le prochain dépôt sera signalé).
  if (doc.kind !== 'autre' && !doc.replaced_at) {
    const { data, error } = await admin.from('agency_sale_documents').update({ replaced_at: new Date().toISOString() }).eq('id', doc.id).select('*').single()
    if (error || !data) return fail(error?.message ?? 'Retrait impossible.', 500)
    return NextResponse.json({ ok: true, document: data })
  }
  const { error } = await admin.from('agency_sale_documents').delete().eq('id', doc.id)
  if (error) return fail(error.message, 500)
  await admin.storage.from(BUCKET).remove([doc.storage_path])
  return NextResponse.json({ ok: true, document: null })
}
