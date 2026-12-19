'use client'

import { useEffect, useState } from 'react'
import { createBrowserSupabase } from '@/lib/supabase'

/**
 * Connexion par compte Google. Le retour se fait sur `callback` (/api/agence/callback
 * ou /api/board/callback), qui pose la session puis renvoie vers l'accueil de la
 * section. Cette adresse doit figurer dans Supabase → Authentication → URL Configuration.
 */
export function GoogleLogin({ error, callback = '/api/agence/callback', hint }: { error: string | null; callback?: string; hint?: string }) {
  const [message, setMessage] = useState<string | null>(error)
  const [busy, setBusy] = useState(false)

  // Le message arrive par `?erreur=` : on l'efface de l'adresse une fois affiché,
  // sinon il revient à chaque rechargement ou réouverture de la page.
  useEffect(() => {
    if (!error) return
    const url = new URL(window.location.href)
    if (!url.searchParams.has('erreur')) return
    url.searchParams.delete('erreur')
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
  }, [error])

  async function signIn() {
    setBusy(true)
    setMessage(null)
    const { error: authError } = await createBrowserSupabase().auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}${callback}`,
        // Sans `select_account`, Google reconnecte en silence le dernier compte
        // utilisé : gênant sur un poste partagé.
        queryParams: { prompt: 'select_account' },
      },
    })
    if (authError) {
      setMessage(authError.message)
      setBusy(false)
    }
  }

  return (
    <div>
      {message && (
        <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {message}
        </p>
      )}

      <button
        type="button"
        onClick={() => void signIn()}
        disabled={busy}
        className="flex w-full items-center justify-center gap-3 rounded-full border border-line bg-white px-6 py-2.5 text-sm font-semibold text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-60"
      >
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.6 30.2 0 24 0 14.6 0 6.5 5.4 2.6 13.3l7.8 6C12.3 13.2 17.7 9.5 24 9.5z" />
          <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4 7.1-10 7.1-17.5z" />
          <path fill="#FBBC05" d="M10.4 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.8-6A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.7l7.8-6z" />
          <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.7-3.7-13.6-9l-7.8 6C6.5 42.6 14.6 48 24 48z" />
        </svg>
        {busy ? 'Redirection vers Google…' : 'Continuer avec Google'}
      </button>

      <p className="mt-3 text-center text-xs leading-relaxed text-muted">
        {hint ?? "Pour les comptes déclarés avec une adresse Gmail. Une adresse inconnue n'a accès à rien."}
      </p>
    </div>
  )
}
