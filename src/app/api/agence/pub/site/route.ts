import { NextResponse, type NextRequest } from 'next/server'
import { getAgencySession } from '@/lib/agency-auth'
import { type AdsPeriod, ADS_PERIODS, periodRange } from '@/lib/meta-ads'
import { siteEventsSummary } from '@/lib/site-events-server'
import { canWriteLeads } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Comportement des visiteurs du site annonces pour l'onglet « Publicité »
 * (administrateurs) : fiches ouvertes, clics appel et e-mail, provenance,
 * véhicules les plus consultés. Mêmes périodes que les chiffres Meta.
 *
 *   GET ?periode=7j|30j|mois|mois_precedent|tout → SiteSummary
 */
export async function GET(request: NextRequest) {
  const session = await getAgencySession()
  if (session.status !== 'ok' || session.user.role !== 'admin') return NextResponse.json({ error: 'Accès refusé.' }, { status: 403 })
  if (!canWriteLeads) return NextResponse.json({ error: 'Supabase non configuré.' }, { status: 503 })
  const raw = request.nextUrl.searchParams.get('periode') ?? '30j'
  const period = (ADS_PERIODS.some((item) => item.key === raw) ? raw : '30j') as AdsPeriod
  const { since, until } = periodRange(period)
  try {
    return NextResponse.json(await siteEventsSummary(since, until))
  } catch (cause) {
    return NextResponse.json({ error: cause instanceof Error ? cause.message : 'Lecture impossible.' }, { status: 500 })
  }
}
