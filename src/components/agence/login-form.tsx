'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { loginToEmail } from '@/lib/agency'
import { agencyHref } from '@/lib/agency-path'
import { createBrowserSupabase } from '@/lib/supabase'
import { fieldCls, labelCls } from './ui'

/** Connexion par identifiant « prenom.nom » et mot de passe. */
export function LoginForm({ base }: { base: string }) {
  const router = useRouter()
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setSubmitting(true)
    setError(null)
    const { error: authError } = await createBrowserSupabase().auth.signInWithPassword({
      email: loginToEmail(login),
      password,
    })
    if (authError) {
      // Volontairement vague : ne pas révéler si l'identifiant existe.
      setError('Identifiant ou mot de passe incorrect.')
      setSubmitting(false)
      return
    }
    router.replace(agencyHref(base, ''))
    router.refresh()
  }

  return (
    <form onSubmit={submit}>
      {error && (
        <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </p>
      )}
      <label className={labelCls} htmlFor="login">
        Identifiant
      </label>
      <input
        id="login"
        autoComplete="username"
        autoCapitalize="none"
        required
        placeholder="prenom.nom"
        className={fieldCls}
        value={login}
        onChange={(event) => setLogin(event.target.value)}
      />
      <label className={`mt-4 ${labelCls}`} htmlFor="password">
        Mot de passe
      </label>
      <input
        id="password"
        type="password"
        autoComplete="current-password"
        required
        className={fieldCls}
        value={password}
        onChange={(event) => setPassword(event.target.value)}
      />
      <button
        type="submit"
        disabled={submitting}
        className="mt-6 w-full rounded-full bg-accent px-6 py-2.5 text-sm font-semibold text-white transition-transform hover:-translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
      >
        {submitting ? 'Connexion…' : 'Se connecter'}
      </button>
    </form>
  )
}
