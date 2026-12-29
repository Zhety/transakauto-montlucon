import { NextResponse, type NextRequest } from 'next/server'
import { getAgencySession } from '@/lib/agency-auth'
import { parseBounds, type RankingResponse } from '@/lib/ranking'
import { loadOwnRanking, loadPartnerRankings } from '@/lib/ranking-server'
import { canWriteLeads } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Onglet « Classement », ouvert à toute l'équipe : chiffres commerciaux de
 * chaque commercial de cette agence et des agences partenaires.
 *
 *   GET ?from=AAAA-MM-JJ&to=AAAA-MM-JJ   →  RankingResponse
 */
export async function GET(request: NextRequest) {
  const session = await getAgencySession()
  if (session.status !== 'ok') return NextResponse.json({ error: 'Accès refusé.' }, { status: 403 })
  if (!canWriteLeads) return NextResponse.json({ error: 'Supabase non configuré.' }, { status: 503 })
  const bounds = parseBounds(request.nextUrl.searchParams.get('from'), request.nextUrl.searchParams.get('to'))
  if (!bounds) return NextResponse.json({ error: 'Période invalide.' }, { status: 400 })
  try {
    const [own, others] = await Promise.all([loadOwnRanking(bounds), loadPartnerRankings(bounds)])
    const body: RankingResponse = { ...bounds, agencies: [{ ...own, own: true }, ...others.agencies.map((agency) => ({ ...agency, own: false }))], missing: others.missing }
    return NextResponse.json(body, { headers: { 'cache-control': 'no-store' } })
  } catch (cause) {
    return NextResponse.json({ error: cause instanceof Error ? cause.message : 'Lecture impossible.' }, { status: 500 })
  }
}
