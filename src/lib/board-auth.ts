import { cookies } from 'next/headers'
import type { Member } from './leads-board'
import { createAdminSupabase, createServerSupabase, isSupabaseConfigured } from './supabase'

const MEMBER_COLUMNS = 'id, first_name, last_name, role'

/**
 * Fiche `members` d'un compte Supabase Auth : son compte historique (e-mail +
 * mot de passe, `members.id`), sinon la fiche reliée à son compte de l'espace
 * agence (identifiant « prenom.nom » via `agency_users.auth_id`, ou adresse
 * Google via `agency_users.email`). Même règle que `public.member_id()` en base.
 */
export async function memberForUser(user: { id: string; email?: string | null }): Promise<Member | null> {
  const admin = createAdminSupabase()
  const { data: direct } = await admin.from('members').select(MEMBER_COLUMNS).eq('id', user.id).maybeSingle()
  if (direct) return direct as Member

  const email = (user.email ?? '').trim().toLowerCase()
  const filter = email ? `auth_id.eq.${user.id},email.eq.${email}` : `auth_id.eq.${user.id}`
  const { data: links } = await admin.from('agency_users').select('member_id, auth_id').eq('active', true).not('member_id', 'is', null).or(filter)
  const link = (links ?? []).sort((a, b) => Number(b.auth_id === user.id) - Number(a.auth_id === user.id))[0]
  if (!link?.member_id) return null

  const { data: member } = await admin.from('members').select(MEMBER_COLUMNS).eq('id', link.member_id as string).maybeSingle()
  return (member as Member | null) ?? null
}

/**
 * Identifie l'utilisateur connecté au tableau et sa fiche `members`. Le rôle est
 * lu avec la clé de service, pour ne pas dépendre des règles RLS : c'est lui qui
 * décide de l'accès à la gestion des utilisateurs, il doit être fiable.
 */
export async function getCurrentMember(): Promise<{ email: string; member: Member } | null> {
  if (!isSupabaseConfigured) return null

  const supabase = createServerSupabase(await cookies())
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  const member = await memberForUser(user)
  if (!member) return null

  return { email: user.email ?? '', member }
}
