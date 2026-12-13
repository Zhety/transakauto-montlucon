import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getAgencySession } from '@/lib/agency-auth'
import { type AdsPeriod, ADS_PERIODS, MetaError, fetchAdsOverview, metaAdsConfigured, setCampaignStatus } from '@/lib/meta-ads'
import { createAdminSupabase } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Statistiques publicitaires Meta pour l'onglet « Publicité » (administrateurs).
 *
 *   GET  ?periode=7j|30j|mois|mois_precedent|tout   → AdsOverview + titres des voitures
 *   POST { campaignId, status: 'ACTIVE' | 'PAUSED' } active ou met en pause une campagne
 */
const fail = (message: string, status = 400, kind?: string) => NextResponse.json({ error: message, kind }, { status })

async function admin() {
  const session = await getAgencySession()
  return session.status === 'ok' && session.user.role === 'admin'
}

const describe = (cause: unknown) => (cause instanceof MetaError ? fail(cause.message, cause.kind === 'token' ? 503 : 502, cause.kind) : fail(cause instanceof Error ? cause.message : 'Erreur Meta.', 502))

export async function GET(request: NextRequest) {
  if (!(await admin())) return fail('Accès refusé.', 403)
  if (!metaAdsConfigured) return fail('Accès Meta non configuré sur le serveur (META_ADS_TOKEN, META_AD_ACCOUNT_ID).', 503, 'config')
  const raw = request.nextUrl.searchParams.get('periode') ?? '30j'
  const period = (ADS_PERIODS.some((item) => item.key === raw) ? raw : '30j') as AdsPeriod
  try {
    const overview = await fetchAdsOverview(period)
    // Titres des voitures du site pour les références du catalogue (vehicle_id = référence réseau).
    const refs = overview.vehicles.map((item) => item.vehicleId)
    const titles: Record<string, { title: string; slug: string; status: string }> = {}
    if (refs.length) {
      const { data } = await createAdminSupabase().from('listings').select('source_ref, title, slug, status').in('source_ref', refs)
      for (const row of data ?? []) titles[row.source_ref as string] = { title: row.title as string, slug: row.slug as string, status: row.status as string }
    }
    return NextResponse.json({ ...overview, titles })
  } catch (cause) {
    return describe(cause)
  }
}

const statusSchema = z.object({ campaignId: z.string().regex(/^\d{5,30}$/), status: z.enum(['ACTIVE', 'PAUSED']) })

export async function POST(request: NextRequest) {
  if (!(await admin())) return fail('Accès refusé.', 403)
  const parsed = statusSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return fail('Requête incomplète.')
  try {
    await setCampaignStatus(parsed.data.campaignId, parsed.data.status)
    return NextResponse.json({ ok: true })
  } catch (cause) {
    return describe(cause)
  }
}
