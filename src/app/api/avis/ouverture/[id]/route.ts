import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Image transparente d'un pixel. */
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')

/**
 * Image invisible du mail de demande d'avis : son chargement compte une
 * ouverture du mail. Indicatif : certaines messageries chargent les images
 * d'avance ou ne les chargent pas du tout.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (canWriteLeads && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    await createAdminSupabase()
      .rpc('review_request_opened', { request_id: id, what: 'mail' })
      .then(() => undefined, () => undefined)
  }
  return new Response(GIF, { headers: { 'Content-Type': 'image/gif', 'Content-Length': String(GIF.length), 'Cache-Control': 'no-store, max-age=0' } })
}
