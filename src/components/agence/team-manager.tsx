'use client'

import { useState } from 'react'
import {
  AGENCY_ROLES,
  type AgencyRole,
  type AgencyUser,
  type LoginMode,
  agencyUserName,
  loginLabel,
  loginMode,
  suggestUsername,
} from '@/lib/agency'
import { createBrowserSupabase } from '@/lib/supabase'
import { ErrorBanner, cardCls, describeError, fieldCls, labelCls, primaryBtn, tdCls, tdRight, thCls } from './ui'

type Draft = { firstName: string; lastName: string; login: LoginMode; username: string; password: string; email: string; role: AgencyRole }
const EMPTY: Draft = { firstName: '', lastName: '', login: 'identifiant', username: '', password: '', email: '', role: 'commercial' }

const LOGIN_MODES: { key: LoginMode; label: string }[] = [
  { key: 'identifiant', label: 'Identifiant et mot de passe' },
  { key: 'google', label: 'Compte Google' },
  { key: 'aucune', label: 'Aucune (ventes saisies par un admin)' },
]

/**
 * L'équipe de la section agence. Un commercial se connecte avec un identifiant
 * « prenom.nom » et un mot de passe choisis ici ; la connexion Google reste
 * possible. Sans connexion, un admin saisit ses ventes. La création et la
 * suppression passent par /api/agence/equipe (compte de connexion côté serveur).
 */
export function TeamManager({ initialUsers, currentId }: { initialUsers: AgencyUser[]; currentId: string }) {
  const [users, setUsers] = useState(initialUsers)
  const [draft, setDraft] = useState<Draft>(EMPTY)
  const [usernameTouched, setUsernameTouched] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  function setNames(values: Partial<Pick<Draft, 'firstName' | 'lastName'>>) {
    const next = { ...draft, ...values }
    if (!usernameTouched) next.username = suggestUsername(next.firstName, next.lastName)
    setDraft(next)
  }

  async function call(body: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    const response = await fetch('/api/agence/equipe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const json = (await response.json().catch(() => ({}))) as { error?: string; user?: AgencyUser }
    if (!response.ok) {
      setError(json.error ?? `Erreur ${response.status}`)
      return null
    }
    return json
  }

  async function add(event: React.FormEvent) {
    event.preventDefault()
    if (!draft.firstName.trim()) return setError('Indiquez le prénom.')
    if (draft.login === 'identifiant' && draft.password.length < 8) return setError('Mot de passe : 8 caractères minimum.')
    setSaving(true)
    setError(null)
    const result = await call({
      action: 'create',
      firstName: draft.firstName,
      lastName: draft.lastName,
      role: draft.role,
      login: draft.login,
      username: draft.username,
      password: draft.password,
      email: draft.email,
    })
    setSaving(false)
    if (!result?.user) return
    setUsers((list) => [...list, result.user as AgencyUser].sort((a, b) => a.first_name.localeCompare(b.first_name)))
    setDraft(EMPTY)
    setUsernameTouched(false)
  }

  async function patch(user: AgencyUser, values: Partial<Pick<AgencyUser, 'role' | 'active'>>) {
    setError(null)
    const previous = users
    setUsers((list) => list.map((item) => (item.id === user.id ? { ...item, ...values } : item)))
    const { data, error: dbError } = await createBrowserSupabase().from('agency_users').update(values).eq('id', user.id).select('id')
    if (dbError || !data?.length) {
      setUsers(previous)
      setError(describeError(dbError ?? 'la base n\'a rien modifié'))
    }
  }

  async function changePassword(user: AgencyUser) {
    const password = window.prompt(`Nouveau mot de passe de ${agencyUserName(user)} (8 caractères minimum) :`)
    if (password === null) return
    setError(null)
    const result = await call({ action: 'password', id: user.id, password })
    if (result) window.alert(`Mot de passe de ${agencyUserName(user)} modifié.`)
  }

  async function remove(user: AgencyUser) {
    if (!window.confirm(`Retirer ${agencyUserName(user)} de l'équipe ? Si des ventes lui sont rattachées, préférez « Désactiver ».`)) return
    setError(null)
    const result = await call({ action: 'delete', id: user.id })
    if (result) setUsers((list) => list.filter((item) => item.id !== user.id))
  }

  return (
    <div className="space-y-6">
      <ErrorBanner message={error} onClose={() => setError(null)} />

      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Équipe</h1>
        <p className="text-sm text-muted">
          Chaque commercial se connecte avec son identifiant (prenom.nom) et le mot de passe que vous lui donnez. Vous pouvez le
          changer à tout moment.
        </p>
      </div>

      <form onSubmit={add} className={cardCls}>
        <h2 className="text-lg font-semibold tracking-tight">Ajouter un commercial</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className={labelCls} htmlFor="firstName">
              Prénom
            </label>
            <input id="firstName" required className={fieldCls} value={draft.firstName} onChange={(e) => setNames({ firstName: e.target.value })} />
          </div>
          <div>
            <label className={labelCls} htmlFor="lastName">
              Nom
            </label>
            <input id="lastName" className={fieldCls} value={draft.lastName} onChange={(e) => setNames({ lastName: e.target.value })} />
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
          <div>
            <label className={labelCls} htmlFor="login">
              Connexion
            </label>
            <select id="login" className={fieldCls} value={draft.login} onChange={(e) => setDraft({ ...draft, login: e.target.value as LoginMode })}>
              {LOGIN_MODES.map((mode) => (
                <option key={mode.key} value={mode.key}>
                  {mode.label}
                </option>
              ))}
            </select>
          </div>
          {draft.login === 'identifiant' && (
            <>
              <div>
                <label className={labelCls} htmlFor="username">
                  Identifiant
                </label>
                <input
                  id="username"
                  required
                  autoCapitalize="none"
                  className={fieldCls}
                  placeholder="prenom.nom"
                  value={draft.username}
                  onChange={(e) => {
                    setUsernameTouched(true)
                    setDraft({ ...draft, username: e.target.value.toLowerCase().replace(/\s+/g, '.') })
                  }}
                />
              </div>
              <div>
                <label className={labelCls} htmlFor="password">
                  Mot de passe
                </label>
                <input
                  id="password"
                  type="text"
                  required
                  minLength={8}
                  autoComplete="off"
                  className={fieldCls}
                  placeholder="8 caractères minimum"
                  value={draft.password}
                  onChange={(e) => setDraft({ ...draft, password: e.target.value })}
                />
              </div>
            </>
          )}
          {draft.login === 'google' && (
            <div>
              <label className={labelCls} htmlFor="email">
                Adresse Gmail
              </label>
              <input id="email" type="email" required className={fieldCls} placeholder="prenom@gmail.com" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
            </div>
          )}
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
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-line">
                <th className={thCls}>Nom</th>
                <th className={thCls}>Connexion</th>
                <th className={thCls}>Rôle</th>
                <th className={thCls}>Accès</th>
                <th className={thCls} />
              </tr>
            </thead>
            <tbody>
              {users.map((user) => {
                const self = user.id === currentId
                const mode = loginMode(user)
                return (
                  <tr key={user.id} className={`border-b border-line/70 last:border-0 ${user.active ? '' : 'opacity-60'}`}>
                    <td className={`${tdCls} font-medium`}>
                      {agencyUserName(user)}
                      {self && <span className="ml-2 text-xs text-muted">(vous)</span>}
                    </td>
                    <td className={`${tdCls} text-muted`}>
                      {mode === 'aucune' ? <span className="italic">Aucune</span> : loginLabel(user)}
                      {mode === 'google' && <span className="ml-1.5 text-xs">(Google)</span>}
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
                        {!user.active ? 'Désactivé' : mode === 'aucune' ? 'Sans connexion' : 'Actif'}
                      </span>
                    </td>
                    <td className={`${tdRight} whitespace-nowrap`}>
                      {!self && (
                        <>
                          {mode === 'identifiant' && (
                            <button type="button" onClick={() => void changePassword(user)} className="text-graphite underline-offset-2 hover:underline">
                              Mot de passe
                            </button>
                          )}
                          <button type="button" onClick={() => void patch(user, { active: !user.active })} className="ml-3 text-graphite underline-offset-2 hover:underline">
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
