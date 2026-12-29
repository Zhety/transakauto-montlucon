import { timingSafeEqual } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { parseBounds, type RankingShare } from '@/lib/ranking'
import { loadOwnRanking } from '@/lib/ranking-server'
import { canWriteLeads } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Chiffres commerciaux de cette agence, donnés aux agences partenaires pour
 * l'onglet « Classement » : par commercial, uniquement des chiffres d'activité
 * (ventes, chiffre d'affaires, garanties, avis, mandats, leads, plaquettes).
 *
 *   GET ?from=AAAA-MM-JJ&to=AAAA-MM-JJ   →  RankingShare
 *
 * Jeton : `Authorization: Bearer <CLASSEMENT_TOKEN>`, le même sur les sites qui se comparent.
 */
function authorized(request: Request): boolean {
  const expected = process.env.CLASSEMENT_TOKEN
  const header = request.headers.get('authorization') ?? ''
  const given = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!expected || !given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function GET(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: 'Accès refusé.' }, { status: 401 })
  if (!canWriteLeads) return NextResponse.json({ error: 'Supabase non configuré.' }, { status: 503 })
  const bounds = parseBounds(request.nextUrl.searchParams.get('from'), request.nextUrl.searchParams.get('to'))
  if (!bounds) return NextResponse.json({ error: 'Période invalide.' }, { status: 400 })
  try {
    const share: RankingShare = { version: 1, ...bounds, ...(await loadOwnRanking(bounds)) }
    return NextResponse.json(share, { headers: { 'cache-control': 'no-store' } })
  } catch (cause) {
    return NextResponse.json({ error: cause instanceof Error ? cause.message : 'Lecture impossible.' }, { status: 500 })
  }
}
