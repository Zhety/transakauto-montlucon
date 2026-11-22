'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { LOGIN_DOMAIN, type AgencyUser, agencyUserName } from '@/lib/agency'
import { type AgencyPage, agencyHref } from '@/lib/agency-path'
import { createBrowserSupabase } from '@/lib/supabase'

const NAV: { page: AgencyPage; label: string; admin?: boolean }[] = [
  { page: '', label: 'Ventes' },
  { page: 'charges', label: 'Charges', admin: true },
  { page: 'equipe', label: 'Équipe', admin: true },
]

/** En-tête commun : navigation selon le rôle, déconnexion. */
export function AgencyShell({
  user,
  base,
  children,
}: {
  user: AgencyUser
  /** '' sur agence.transakautomontlucon.com, '/agence' sur le domaine principal. */
  base: string
  children: React.ReactNode
}) {
  const router = useRouter()
  const pathname = usePathname()

  async function signOut() {
    await createBrowserSupabase().auth.signOut()
    router.replace(agencyHref(base, 'login'))
    router.refresh()
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-10 border-b border-line bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3">
          <div className="flex items-baseline gap-1">
            <span className="text-[15px] font-semibold tracking-[0.18em]">TRANSAK</span>
            <span className="text-[15px] font-light tracking-[0.18em] text-accent">AUTO</span>
            <span className="ml-2 text-sm text-muted">Agence</span>
          </div>

          <nav className="flex items-center gap-1 text-sm">
            {NAV.filter((item) => !item.admin || user.role === 'admin').map((item) => {
              const href = agencyHref(base, item.page)
              const active = pathname === href || (item.page !== '' && pathname.startsWith(`${href}/`))
              return (
                <Link
                  key={item.page}
                  href={href}
                  className={`rounded-full px-3.5 py-1.5 transition-colors ${
                    active ? 'bg-ink text-white' : 'text-graphite hover:bg-paper hover:text-ink'
                  }`}
                >
                  {item.label}
                </Link>
              )
            })}
          </nav>

          <div className="ml-auto flex items-center gap-3">
            <span className="hidden text-sm text-muted sm:block">{agencyUserName(user)}</span>
            <button
              type="button"
              onClick={() => void signOut()}
              className="rounded-full border border-line px-3.5 py-1.5 text-sm text-graphite transition-colors hover:border-ink hover:text-ink"
            >
              Déconnexion
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-6">{children}</main>
    </div>
  )
}

/** Compte Google connecté, mais adresse inconnue de l'agence. */
export function AccessDenied({ email, base }: { email: string; base: string }) {
  const router = useRouter()
  const label = email.endsWith(`@${LOGIN_DOMAIN}`) ? email.slice(0, -LOGIN_DOMAIN.length - 1) : email

  async function signOut() {
    await createBrowserSupabase().auth.signOut()
    router.replace(agencyHref(base, 'login'))
    router.refresh()
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-16">
      <div className="rounded-2xl border border-line bg-card p-6 shadow-sm">
        <h1 className="text-xl font-semibold tracking-tight">Accès non autorisé</h1>
        <p className="mt-3 text-sm leading-relaxed text-graphite">
          Le compte <strong className="text-ink">{label}</strong> n&apos;est pas déclaré dans l&apos;équipe de
          l&apos;agence. Demandez à un administrateur de l&apos;ajouter, ou connectez-vous avec un autre.
        </p>
        <button
          type="button"
          onClick={() => void signOut()}
          className="mt-6 w-full rounded-full bg-ink px-6 py-2.5 text-sm font-semibold text-white"
        >
          Changer de compte
        </button>
      </div>
    </div>
  )
}
