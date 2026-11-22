'use client'

import { useState } from 'react'
import { AGENCY_ROLES, type AgencyRole, type AgencyUser, agencyUserName } from '@/lib/agency'
import { createBrowserSupabase } from '@/lib/supabase'
import { ErrorBanner, cardCls, describeError, fieldCls, labelCls, primaryBtn, tdCls, tdRight, thCls } from './ui'

type Draft = { firstName: string; lastName: string; email: string; role: AgencyRole }
const EMPTY: Draft = { firstName: '', lastName: '', email: '', role: 'commercial' }

/**
 * L'équipe de la section agence. Pas de mot de passe : la personne se connecte
 * avec le compte Google de l'adresse saisie ici. L'adresse est facultative :
 * sans adresse, le commercial ne se connecte pas et un admin saisit ses ventes.
 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export function TeamManager({ initialUsers, currentId }: { initialUsers: AgencyUser[]; currentId: string }) {
  const [users, setUsers] = useState(initialUsers)
  const [draft, setDraft] = useState<Draft>(EMPTY)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function add(event: React.FormEvent) {
    event.preventDefault()
    const email = draft.email.trim().toLowerCase() || null
    if (!draft.firstName.trim()) return setError('Indiquez le prénom.')
    if (email && !EMAIL_RE.test(email)) return setError('Adresse e-mail invalide.')
    setSaving(true)
    setError(null)
    const { data, error: dbError } = await createBrowserSupabase()
      .from('agency_users')
      .insert({ email, first_name: draft.firstName.trim(), last_name: draft.lastName.trim() || null, role: draft.role })
      .select('*')
      .single()
    setSaving(false)
    if (dbError || !data) return setError(describeError(dbError ?? 'la base n\'a rien enregistré'))
    setUsers((list) => [...list, data as AgencyUser].sort((a, b) => a.first_name.localeCompare(b.first_name)))
    setDraft(EMPTY)
  }

  async function patch(user: AgencyUser, values: Partial<Pick<AgencyUser, 'role' | 'active' | 'email'>>) {
    setError(null)
    const previous = users
    setUsers((list) => list.map((item) => (item.id === user.id ? { ...item, ...values } : item)))
    const { data, error: dbError } = await createBrowserSupabase().from('agency_users').update(values).eq('id', user.id).select('id')
    if (dbError || !data?.length) {
      setUsers(previous)
      setError(describeError(dbError ?? 'la base n\'a rien modifié'))
    }
  }

  function askEmail(user: AgencyUser) {
    const input = window.prompt(`Adresse Gmail de ${agencyUserName(user)} (vide pour retirer l'accès) :`, user.email ?? '')
    if (input === null) return
    const email = input.trim().toLowerCase() || null
    if (email && !EMAIL_RE.test(email)) return setError('Adresse e-mail invalide.')
    void patch(user, { email })
  }

  async function remove(user: AgencyUser) {
    if (!window.confirm(`Retirer ${agencyUserName(user)} de l'équipe ? Si des ventes lui sont rattachées, préférez « Désactiver ».`)) return
    setError(null)
    const previous = users
    setUsers((list) => list.filter((item) => item.id !== user.id))
    const { data, error: dbError } = await createBrowserSupabase().from('agency_users').delete().eq('id', user.id).select('id')
    if (dbError || !data?.length) {
      setUsers(previous)
      setError(describeError(dbError ?? 'la base n\'a rien supprimé'))
    }
  }

  return (
    <div className="space-y-6">
      <ErrorBanner message={error} onClose={() => setError(null)} />

      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Équipe</h1>
        <p className="text-sm text-muted">
          Chaque personne se connecte avec le compte Google de l&apos;adresse indiquée. Aucun mot de passe à transmettre. Sans
          adresse, le commercial ne se connecte pas : vous saisissez ses ventes à sa place.
        </p>
      </div>

      <form onSubmit={add} className={cardCls}>
        <h2 className="text-lg font-semibold tracking-tight">Ajouter un commercial</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className={labelCls} htmlFor="firstName">
              Prénom
            </label>
            <input id="firstName" required className={fieldCls} value={draft.firstName} onChange={(e) => setDraft({ ...draft, firstName: e.target.value })} />
          </div>
          <div>
            <label className={labelCls} htmlFor="lastName">
              Nom
            </label>
            <input id="lastName" className={fieldCls} value={draft.lastName} onChange={(e) => setDraft({ ...draft, lastName: e.target.value })} />
          </div>
          <div>
            <label className={labelCls} htmlFor="email">
              Adresse Gmail <span className="font-normal text-muted">(facultatif)</span>
            </label>
            <input id="email" type="email" className={fieldCls} placeholder="prenom@gmail.com" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
          </div>
          <div>
            <label className={labelCls} htmlFor="role">
              Rôle
            </label>
            <select id="role" className={fieldCls} value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value as AgencyRole })}>
              {AGENCY_ROLES.map((role) => (
                <option key={role.key} value={role.key}>
                  {role.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="mt-4 flex justify-end">
          <button type="submit" disabled={saving} className={primaryBtn}>
            {saving ? 'Enregistrement…' : 'Ajouter'}
          </button>
        </div>
      </form>

      <section className={cardCls}>
        <h2 className="text-lg font-semibold tracking-tight">Membres</h2>
        <div className="-mx-5 mt-3 overflow-x-auto px-5">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-line">
                <th className={thCls}>Nom</th>
                <th className={thCls}>Adresse</th>
                <th className={thCls}>Rôle</th>
                <th className={thCls}>Accès</th>
                <th className={thCls} />
              </tr>
            </thead>
            <tbody>
              {users.map((user) => {
                const self = user.id === currentId
                return (
                  <tr key={user.id} className={`border-b border-line/70 last:border-0 ${user.active ? '' : 'opacity-60'}`}>
                    <td className={`${tdCls} font-medium`}>
                      {agencyUserName(user)}
                      {self && <span className="ml-2 text-xs text-muted">(vous)</span>}
                    </td>
                    <td className={`${tdCls} text-muted`}>
                      {user.email ?? <span className="italic">Aucune</span>}
                      {!self && (
                        <button type="button" onClick={() => askEmail(user)} className="ml-2 text-xs text-graphite underline-offset-2 hover:underline">
                          {user.email ? 'Modifier' : 'Ajouter'}
                        </button>
                      )}
                    </td>
                    <td className={tdCls}>
                      <select
                        value={user.role}
                        disabled={self}
                        onChange={(e) => void patch(user, { role: e.target.value as AgencyRole })}
                        className="rounded-lg border border-line bg-white px-2 py-1 text-sm disabled:opacity-60"
                        aria-label={`Rôle de ${agencyUserName(user)}`}
                      >
                        {AGENCY_ROLES.map((role) => (
                          <option key={role.key} value={role.key}>
                            {role.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className={tdCls}>
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${user.active ? 'bg-emerald-50 text-emerald-700' : 'bg-paper text-muted'}`}>
                        {!user.active ? 'Désactivé' : user.email ? 'Actif' : 'Sans connexion'}
                      </span>
                    </td>
                    <td className={`${tdRight} whitespace-nowrap`}>
                      {!self && (
                        <>
                          <button type="button" onClick={() => void patch(user, { active: !user.active })} className="text-graphite underline-offset-2 hover:underline">
                            {user.active ? 'Désactiver' : 'Réactiver'}
                          </button>
                          <button type="button" onClick={() => void remove(user)} className="ml-3 text-red-600 underline-offset-2 hover:underline">
                            Retirer
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
