import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Pièce jointe d'une réponse prête à partir (`prospect_mails`, état « a_envoyer ») :
 * la plaquette PDF du véhicule. Appelée par le script de la boîte Gmail juste
 * avant l'envoi. Jeton : `Authorization: Bearer <MAILS_RESEAU_TOKEN>`.
 */
function authorized(request: Request): boolean {
  const expected = process.env.MAILS_RESEAU_TOKEN
  const header = request.headers.get('authorization') ?? ''
  const given = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!expected || !given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function GET(request: Request) {
  if (!authorized(request)) return NextResponse.json({ ok: false, error: 'Accès refusé.' }, { status: 401 })
  if (!canWriteLeads) return NextResponse.json({ ok: false, error: 'Base non configurée.' }, { status: 503 })
  const id = new URL(request.url).searchParams.get('id') ?? ''
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ ok: false, error: 'Identifiant invalide.' }, { status: 400 })

  const admin = createAdminSupabase()
  const { data: row } = await admin.from('prospect_mails').select('status, plaquette_id').eq('id', id).maybeSingle()
  if (!row || row.status !== 'a_envoyer' || !row.plaquette_id) return NextResponse.json({ ok: false, error: 'Aucune réponse à envoyer sous cet identifiant.' }, { status: 404 })
  const { data: file } = await admin.from('plaquettes').select('status, pdf_path, pdf_filename').eq('id', row.plaquette_id).maybeSingle()
  if (!file || file.status !== 'prete' || !file.pdf_path) return NextResponse.json({ ok: false, error: 'Plaquette indisponible.' }, { status: 404 })

  const { data: blob, error } = await admin.storage.from('plaquettes').download(file.pdf_path as string)
  if (error || !blob) return NextResponse.json({ ok: false, error: `Téléchargement impossible : ${error?.message ?? 'fichier absent'}` }, { status: 502 })
  const pdf = Buffer.from(await blob.arrayBuffer())
  if (pdf.subarray(0, 5).toString() !== '%PDF-') return NextResponse.json({ ok: false, error: 'Le fichier n’est pas un PDF.' }, { status: 502 })
  const filename = ((file.pdf_filename as string | null) ?? 'plaquette.pdf').replace(/[^A-Za-z0-9._-]/g, '_')
  return new NextResponse(pdf, { headers: { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${filename}"`, 'cache-control': 'no-store' } })
}
