import { cookies } from 'next/headers'
import { NextResponse, type NextRequest } from 'next/server'
import { memberForUser } from '@/lib/board-auth'
import { boardBase, boardHref } from '@/lib/board-path'
import { createServerSupabase, isSupabaseConfigured } from '@/lib/supabase'

export const runtime = 'nodejs'

/**
 * Retour de Google après la connexion au tableau des leads : Supabase renvoie
 * un `code` échangé contre une session, posée dans les cookies. Un compte
 * Google qui ne correspond à aucun membre est déconnecté aussitôt, avec un
 * message sur la page de connexion. Sous /api pour ne pas être réécrite par le
 * middleware sur le sous-domaine `leads.`.
 */
export async function GET(request: NextRequest) {
  const base = boardBase(request.headers.get('host'))
  const origin = request.nextUrl.origin
  const code = request.nextUrl.searchParams.get('code')

  const home = new URL(boardHref(base, ''), origin)
  const login = new URL(boardHref(base, 'login'), origin)

  if (!code || !isSupabaseConfigured) {
    login.searchParams.set('erreur', request.nextUrl.searchParams.get('error_description') ?? 'Connexion annulée')
    return NextResponse.redirect(login)
  }

  const supabase = createServerSupabase(await cookies())
  const { data, error } = await supabase.auth.exchangeCodeForSession(code)
  if (error || !data.user) {
    login.searchParams.set('erreur', error?.message ?? 'Connexion refusée')
    return NextResponse.redirect(login)
  }

  const member = await memberForUser(data.user)
  if (!member) {
    await supabase.auth.signOut()
    login.searchParams.set('erreur', `${data.user.email ?? 'Ce compte Google'} n'est rattaché à aucun membre du tableau. Demandez à un administrateur d'ajouter cette adresse dans l'espace agence.`)
    return NextResponse.redirect(login)
  }

  return NextResponse.redirect(home)
}
