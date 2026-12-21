import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { type AgencyRole, USERNAME_RE, loginEmail } from '@/lib/agency'
import { getAgencySession } from '@/lib/agency-auth'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'

export const runtime = 'nodejs'

const PASSWORD_MIN = 8

const payload = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create'),
    firstName: z.string().trim().min(1),
    lastName: z.string().trim(),
    role: z.enum(['admin', 'referent', 'commercial']),
    login: z.enum(['identifiant', 'google', 'aucune']),
    username: z.string().trim().toLowerCase().optional(),
    password: z.string().optional(),
    email: z.string().trim().toLowerCase().optional(),
  }),
  z.object({ action: z.literal('password'), id: z.string().uuid(), password: z.string() }),
  z.object({ action: z.literal('delete'), id: z.string().uuid() }),
])

const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status })

/**
 * Gestion de l'équipe réservée aux administrateurs. Passe par le serveur parce
 * que créer ou supprimer un compte de connexion (identifiant + mot de passe)
 * demande la clé de service de Supabase Auth, jamais exposée au navigateur.
 */
/**
 * Fiche `members` du tableau des leads pour un nouveau membre de l'agence : la
 * fiche existante au même prénom + nom, sinon une fiche créée. La personne ouvre
 * ainsi le tableau avec son identifiant ou son adresse Google (`member_id()` en base).
 */
async function boardMemberId(admin: ReturnType<typeof createAdminSupabase>, firstName: string, lastName: string | null, role: AgencyRole): Promise<string | null> {
  const fold = (value: string | null) => (value ?? '').trim().toLowerCase()
  const { data: members } = await admin.from('members').select('id, first_name, last_name')
  const found = (members ?? []).find((member) => fold(member.first_name as string) === fold(firstName) && fold(member.last_name as string | null) === fold(lastName))
  if (found) return found.id as string
  const { data: created } = await admin.from('members').insert({ first_name: firstName, last_name: lastName, role: role === 'admin' ? 'admin' : 'commercial' }).select('id').single()
  return (created?.id as string | undefined) ?? null
}

export async function POST(request: NextRequest) {
  const session = await getAgencySession()
  if (session.status !== 'ok' || session.user.role !== 'admin') return fail('Réservé aux administrateurs.', 403)
  if (!canWriteLeads) return fail('Clé de service Supabase absente.', 500)

  const parsed = payload.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return fail('Requête incomplète.')
  const body = parsed.data
  const admin = createAdminSupabase()

  if (body.action === 'create') {
    const member_id = await boardMemberId(admin, body.firstName, body.lastName || null, body.role as AgencyRole)
    const names = { first_name: body.firstName, last_name: body.lastName || null, role: body.role as AgencyRole, member_id }

    if (body.login === 'identifiant') {
      const username = body.username ?? ''
      if (!USERNAME_RE.test(username)) return fail('Identifiant invalide : lettres, chiffres, points ou tirets (ex. prenom.nom).')
      if (!body.password || body.password.length < PASSWORD_MIN) return fail(`Mot de passe : ${PASSWORD_MIN} caractères minimum.`)
      const email = loginEmail(username)

      const { data: existing } = await admin.from('agency_users').select('id').or(`username.eq.${username},email.eq.${email}`).maybeSingle()
      if (existing) return fail('Cet identifiant est déjà pris.')

      const { data: created, error: authError } = await admin.auth.admin.createUser({
        email,
        password: body.password,
        email_confirm: true,
        user_metadata: { username, agency: true },
      })
      if (authError || !created.user) return fail(authError?.message ?? 'Compte de connexion non créé.')

      const { data, error } = await admin
        .from('agency_users')
        .insert({ ...names, email, username, auth_id: created.user.id })
        .select('*')
        .single()
      if (error || !data) {
        await admin.auth.admin.deleteUser(created.user.id)
        return fail(error?.message ?? 'Membre non enregistré.')
      }
      return NextResponse.json({ user: data })
    }

    const email = body.login === 'google' ? body.email ?? '' : null
    if (body.login === 'google' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email ?? '')) return fail('Adresse e-mail invalide.')
    const { data, error } = await admin.from('agency_users').insert({ ...names, email }).select('*').single()
    if (error || !data) return fail(error?.code === '23505' ? 'Cette adresse est déjà déclarée.' : error?.message ?? 'Membre non enregistré.')
    return NextResponse.json({ user: data })
  }

  const { data: user } = await admin.from('agency_users').select('id, auth_id').eq('id', body.id).maybeSingle()
  if (!user) return fail('Membre introuvable.', 404)
  if (user.id === session.user.id) return fail('Impossible sur votre propre compte.')

  if (body.action === 'password') {
    if (!user.auth_id) return fail("Ce membre n'a pas d'identifiant.")
    if (body.password.length < PASSWORD_MIN) return fail(`Mot de passe : ${PASSWORD_MIN} caractères minimum.`)
    const { error } = await admin.auth.admin.updateUserById(user.auth_id, { password: body.password })
    if (error) return fail(error.message)
    return NextResponse.json({ ok: true })
  }

  const { error } = await admin.from('agency_users').delete().eq('id', user.id)
  if (error) return fail(error.code === '23503' ? 'Des ventes sont rattachées à ce membre : désactivez-le plutôt.' : error.message)
  if (user.auth_id) await admin.auth.admin.deleteUser(user.auth_id)
  return NextResponse.json({ ok: true })
}
