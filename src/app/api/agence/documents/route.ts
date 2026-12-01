import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getAgencySession } from '@/lib/agency-auth'
import { DOCUMENT_MAX_BYTES, safeFilename } from '@/lib/agency-documents'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status })

/**
 * Justificatifs d'une vente (bucket privé `agency-docs`).
 *
 *   POST   multipart { saleId, file }   dépose un PDF sur une vente (la sienne, ou n'importe laquelle pour un admin)
 *   GET    ?id=<doc>                    redirige vers un lien signé (aperçu dans le navigateur)
 *   DELETE ?id=<doc>                    retire la pièce
 */
async function allowed(saleId: string) {
  const session = await getAgencySession()
  if (session.status !== 'ok') return null
  if (session.user.role === 'admin') return session.user
  const { data } = await createAdminSupabase().from('agency_sales').select('seller_id').eq('id', saleId).maybeSingle()
  return data?.seller_id === session.user.id ? session.user : null
}

export async function POST(request: NextRequest) {
  if (!canWriteLeads) return fail('Clé de service Supabase absente.', 500)
  const form = await request.formData().catch(() => null)
  const saleId = String(form?.get('saleId') ?? '')
  const file = form?.get('file')
  if (!z.string().uuid().safeParse(saleId).success || !(file instanceof File)) return fail('Requête incomplète.')
  if (file.size === 0 || file.size > DOCUMENT_MAX_BYTES) return fail('Le fichier doit faire moins de 20 Mo.')

  const user = await allowed(saleId)
  if (!user) return fail('Accès refusé.', 403)

  const bytes = Buffer.from(await file.arrayBuffer())
  if (bytes.subarray(0, 5).toString() !== '%PDF-') return fail('Seuls les PDF sont acceptés.')

  const admin = createAdminSupabase()
  const filename = safeFilename(file.name)
  const path = `ventes/${saleId}/${crypto.randomUUID()}-${filename}`
  const { error: uploadError } = await admin.storage.from('agency-docs').upload(path, bytes, { contentType: 'application/pdf' })
  if (uploadError) return fail(`Dépôt impossible : ${uploadError.message}`, 500)

  const { data, error } = await admin
    .from('agency_sale_documents')
    .insert({ sale_id: saleId, uploaded_by: user.id, filename, storage_path: path, size_bytes: bytes.length })
    .select('*')
    .single()
  if (error || !data) {
    await admin.storage.from('agency-docs').remove([path])
    return fail(error?.message ?? 'Pièce non enregistrée.', 500)
  }
  return NextResponse.json({ document: data })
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

  const { data, error } = await createAdminSupabase().storage.from('agency-docs').createSignedUrl(doc.storage_path, 600)
  if (error || !data) return fail('Lien indisponible.', 500)
  return NextResponse.redirect(data.signedUrl, { headers: { 'Cache-Control': 'no-store' } })
}

export async function DELETE(request: NextRequest) {
  if (!canWriteLeads) return fail('Clé de service Supabase absente.', 500)
  const doc = await findDocument(request)
  if (!doc) return fail('Pièce introuvable.', 404)
  if (!(await allowed(doc.sale_id))) return fail('Accès refusé.', 403)

  const admin = createAdminSupabase()
  const { error } = await admin.from('agency_sale_documents').delete().eq('id', doc.id)
  if (error) return fail(error.message, 500)
  await admin.storage.from('agency-docs').remove([doc.storage_path])
  return NextResponse.json({ ok: true })
}
