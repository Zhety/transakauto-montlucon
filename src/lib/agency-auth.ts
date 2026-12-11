import { cookies, headers } from 'next/headers'
import { type AgencyUser, REVIEW_STATUSES } from './agency'
import { agencyBase } from './agency-path'
import { createAdminSupabase, createServerSupabase, isSupabaseConfigured } from './supabase'

export type AgencySession =
  /** Personne connectée. */
  | { status: 'anonymous' }
  /** Compte Google connecté mais adresse absente de l'équipe. */
  | { status: 'unknown'; email: string }
  | { status: 'ok'; email: string; user: AgencyUser }

/**
 * Qui ouvre la section agence ? L'accès dépend de l'adresse e-mail du compte
 * Google, rapprochée de `agency_users`. Lecture avec la clé de service : le
 * rôle décide de ce qui s'affiche, il doit être fiable.
 */
export async function getAgencySession(): Promise<AgencySession> {
  if (!isSupabaseConfigured) return { status: 'anonymous' }

  const supabase = createServerSupabase(await cookies())
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const email = user?.email?.trim().toLowerCase()
  if (!user || !email) return { status: 'anonymous' }

  const { data } = await createAdminSupabase()
    .from('agency_users')
    .select('*')
    .eq('email', email)
    .eq('active', true)
    .maybeSingle()

  if (!data) return { status: 'unknown', email }
  return { status: 'ok', email, user: data as AgencyUser }
}

/** Base des liens pour la requête en cours — composants serveur uniquement. */
export async function currentAgencyBase(): Promise<string> {
  return agencyBase((await headers()).get('host'))
}

/** Pièces en attente de contrôle visuel (écart, illisible, erreur, non vues) : pastille du menu des admins. */
export async function countAlerts(): Promise<number> {
  if (!isSupabaseConfigured) return 0
  const { count } = await createAdminSupabase()
    .from('agency_sale_documents')
    .select('id', { count: 'exact', head: true })
    .is('reviewed_at', null)
    .is('replaced_at', null)
    .or(`check_status.in.(${REVIEW_STATUSES.join(',')}),version.gt.1`)
  return count ?? 0
}
