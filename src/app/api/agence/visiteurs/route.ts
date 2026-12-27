import { NextResponse, type NextRequest } from 'next/server'
import { getAgencySession } from '@/lib/agency-auth'
import { VISIT_PERIODS, type VisitPeriod } from '@/lib/site-visits'
import { visitStats } from '@/lib/site-visits-server'
import { canWriteLeads } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Onglet « Visiteurs » (administrateurs) : visiteurs, pages vues, provenance
 * et parcours sur le site et les annonces.
 *
 *   GET ?periode=jour|hier|7j|30j → VisitStats
 */
export async function GET(request: NextRequest) {
  const session = await getAgencySession()
  if (session.status !== 'ok' || session.user.role !== 'admin') return NextResponse.json({ error: 'Accès refusé.' }, { status: 403 })
  if (!canWriteLeads) return NextResponse.json({ error: 'Supabase non configuré.' }, { status: 503 })
  const raw = request.nextUrl.searchParams.get('periode') ?? '7j'
  const period = (VISIT_PERIODS.some((item) => item.key === raw) ? raw : '7j') as VisitPeriod
  try {
    return NextResponse.json(await visitStats(period))
  } catch (cause) {
    return NextResponse.json({ error: cause instanceof Error ? cause.message : 'Lecture impossible.' }, { status: 500 })
  }
}
