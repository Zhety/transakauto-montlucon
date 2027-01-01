import type { AgencyActivity } from './agency-activity'
import type { AgencyUser } from './agency'
import { canWriteLeads, createAdminSupabase } from './supabase'

const fold = (value: string | null | undefined) =>
  (value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '')

/**
 * Leads et plaquettes de toute l'agence, chaque ligne rattachée au commercial
 * de l'espace agence. Le tableau des leads a ses propres comptes (`members`,
 * id = compte Supabase Auth) : on rapproche par la fiche reliée (`agency_users.member_id`),
 * puis par compte Auth (`agency_users.auth_id`), par e-mail de connexion, puis par prénom + nom. Un lead sans commercial affecté
 * revient à l'auteur de sa dernière note. Une plaquette compte pour celui qui l'a
 * demandée ; demandée depuis un compte partagé, pour le commercial du mandat
 * (prénom + nom lus sur la fiche). Lecture avec la clé de service.
 */
export async function loadAgencyActivity(users: AgencyUser[]): Promise<AgencyActivity> {
  if (!canWriteLeads) return { leads: [], plaquettes: [], plaquetteSends: [] }
  const admin = createAdminSupabase()
  const [{ data: members }, auth, { data: leads }, { data: notes }, { data: plaquettes }, { data: sends }] = await Promise.all([
    admin.from('members').select('id, first_name, last_name'),
    admin.auth.admin.listUsers({ perPage: 500 }),
    admin.from('leads').select('id, status, assigned_to, created_at'),
    admin.from('lead_notes').select('lead_id, author_id, created_at').order('created_at', { ascending: false }),
    admin.from('plaquettes').select('requested_by, requested_by_agency, commercial, created_at, status, origin'),
    admin.from('prospect_mails').select('sent_at, trial').eq('status', 'envoye').limit(5000),
  ])

  const emails = new Map((auth.data?.users ?? []).map((user) => [user.id, (user.email ?? '').toLowerCase()]))
  const byMember = new Map(users.filter((user) => user.member_id).map((user) => [user.member_id as string, user.id]))
  const byAuth = new Map(users.filter((user) => user.auth_id).map((user) => [user.auth_id as string, user.id]))
  const byEmail = new Map(users.filter((user) => user.email).map((user) => [(user.email as string).toLowerCase(), user.id]))
  const byName = new Map(users.map((user) => [fold(user.first_name) + fold(user.last_name), user.id]))

  const memberToUser = new Map<string, string>()
  for (const member of members ?? []) {
    const id = member.id as string
    const match = byMember.get(id) ?? byAuth.get(id) ?? byEmail.get(emails.get(id) ?? '') ?? byName.get(fold(member.first_name as string) + fold(member.last_name as string | null))
    if (match) memberToUser.set(id, match)
  }

  // Dernière note par lead (tri décroissant : la première rencontrée est la plus récente).
  const lastAuthor = new Map<string, string>()
  for (const note of notes ?? []) if (note.author_id && !lastAuthor.has(note.lead_id as string)) lastAuthor.set(note.lead_id as string, note.author_id as string)

  return {
    leads: (leads ?? []).map((lead) => {
      const member = (lead.assigned_to as string | null) ?? lastAuthor.get(lead.id as string) ?? null
      return { status: lead.status, user_id: member ? (memberToUser.get(member) ?? null) : null, created_at: lead.created_at as string }
    }),
    plaquettes: (plaquettes ?? []).map((item) => ({
      // Demandée depuis un compte qui n'est celui de personne (compte partagé) : elle compte pour le commercial du mandat.
      // Demandée par l'agent des mails (réponse automatique à un contact) : pour aucun commercial.
      user_id:
        item.origin === 'mailtsk'
          ? null
          : (item.requested_by_agency as string | null) ??
        (item.requested_by ? memberToUser.get(item.requested_by as string) : undefined) ??
        (item.commercial ? byName.get(fold(item.commercial as string)) : undefined) ??
        null,
      created_at: item.created_at as string,
      ready: item.status === 'prete',
    })),
    plaquetteSends: (sends ?? []).filter((item) => item.sent_at).map((item) => ({ sent_at: item.sent_at as string, trial: Boolean(item.trial) })),
  }
}
