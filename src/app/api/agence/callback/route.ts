import { cookies } from 'next/headers'
import { NextResponse, type NextRequest } from 'next/server'
import { agencyBase, agencyHref } from '@/lib/agency-path'
import { createServerSupabase, isSupabaseConfigured } from '@/lib/supabase'

export const runtime = 'nodejs'

/**
 * Retour de Google après la connexion : Supabase renvoie ici un `code` que l'on
 * échange contre une session, posée dans les cookies. Sous /api pour ne pas
 * être réécrite par le middleware sur le sous-domaine `agence.`.
 */
export async function GET(request: NextRequest) {
  const host = request.headers.get('host')
  const base = agencyBase(host)
  const origin = request.nextUrl.origin
  const code = request.nextUrl.searchParams.get('code')

  const home = new URL(agencyHref(base, ''), origin)
  const login = new URL(agencyHref(base, 'login'), origin)

  if (!code || !isSupabaseConfigured) {
    login.searchParams.set('erreur', request.nextUrl.searchParams.get('error_description') ?? 'Connexion annulée')
    return NextResponse.redirect(login)
  }

  const supabase = createServerSupabase(await cookies())
  const { error } = await supabase.auth.exchangeCodeForSession(code)
  if (error) {
    login.searchParams.set('erreur', error.message)
    return NextResponse.redirect(login)
  }

  return NextResponse.redirect(home)
}
