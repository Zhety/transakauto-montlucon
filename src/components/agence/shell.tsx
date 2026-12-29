'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { LOGIN_DOMAIN, type AgencyUser, agencyUserName, ROLE_LABEL, seesTeam } from '@/lib/agency'
import { type AgencyPage, agencyHref } from '@/lib/agency-path'
import { createBrowserSupabase } from '@/lib/supabase'
import { CloseButton, IconX } from './ui'

/** `admin` : administrateur seul ; `team` : administrateur ou référent ; `commercial` : tous sauf eux. */
type NavItem = { page: AgencyPage; label: string; admin?: boolean; team?: boolean; commercial?: boolean; icon: React.ReactNode }

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }

const NAV: NavItem[] = [
  {
    page: '',
    label: 'Finances',
    commercial: true,
    icon: (
      <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden="true">
        <circle cx="10" cy="10" r="7" /><path d="M10 3v7h7M10 10l-5 5" />
      </svg>
    ),
  },
  {
    page: '',
    label: 'Tableau de bord',
    team: true,
    icon: (
      <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden="true">
        <circle cx="10" cy="10" r="7" /><path d="M10 3v7h7M10 10l-5 5" />
      </svg>
    ),
  },
  {
    page: 'ventes',
    label: 'Ventes',
    icon: (
      <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden="true">
        <path d="M3 16h14M5 13V9m4 4V5m4 8v-3m4 3V7" />
      </svg>
    ),
  },
  {
    page: 'vehicules',
    label: 'Véhicules',
    icon: (
      <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden="true">
        <path d="M3 12l1.5-4.5A2 2 0 016.4 6h7.2a2 2 0 011.9 1.5L17 12v4H3v-4zM3 12h14M6 16v1.5M14 16v1.5" /><circle cx="6.5" cy="13.5" r="0.6" fill="currentColor" /><circle cx="13.5" cy="13.5" r="0.6" fill="currentColor" />
      </svg>
    ),
  },
  {
    page: 'objectifs',
    label: 'Objectifs',
    icon: (
      <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden="true">
        <circle cx="10" cy="10" r="7" /><circle cx="10" cy="10" r="3.5" /><path d="M10 10h.01" />
      </svg>
    ),
  },
  {
    page: 'classement',
    label: 'Classement',
    icon: (
      <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden="true">
        <path d="M6 3.5h8v4a4 4 0 01-8 0v-4zM6 5H3.5a2.5 2.5 0 002.7 2.5M14 5h2.5a2.5 2.5 0 01-2.7 2.5M10 11.5v3M7 17h6M8 14.5h4" />
      </svg>
    ),
  },
  {
    page: 'prospection',
    label: 'Prospection',
    commercial: true,
    icon: (
      <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden="true">
        <path d="M4 4h3l1.5 3.5L6.7 9a9 9 0 004.3 4.3l1.5-1.8L16 13v3a1 1 0 01-1 1A12 12 0 013 5a1 1 0 011-1z" />
      </svg>
    ),
  },
  {
    page: 'prospection',
    label: 'Retour call center',
    team: true,
    icon: (
      <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden="true">
        <path d="M4 4h3l1.5 3.5L6.7 9a9 9 0 004.3 4.3l1.5-1.8L16 13v3a1 1 0 01-1 1A12 12 0 013 5a1 1 0 011-1z" />
      </svg>
    ),
  },
  {
    page: 'alertes',
    label: 'Contrôles',
    team: true,
    icon: (
      <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden="true">
        <path d="M10 3l7.5 13H2.5L10 3zM10 8v3.5M10 14h.01" />
      </svg>
    ),
  },
  {
    page: 'pub',
    label: 'Publicité',
    admin: true,
    icon: (
      <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden="true">
        <path d="M3 8v4h3l6 4V4L6 8H3zM14.5 7.5a3.5 3.5 0 010 5M16.5 5.5a6 6 0 010 9" />
      </svg>
    ),
  },
  {
    page: 'visiteurs',
    label: 'Visiteurs',
    admin: true,
    icon: (
      <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden="true">
        <path d="M1.5 10S4.5 4.5 10 4.5 18.5 10 18.5 10 15.5 15.5 10 15.5 1.5 10 1.5 10z" /><circle cx="10" cy="10" r="2.5" />
      </svg>
    ),
  },
  {
    page: 'publications',
    label: 'Réseaux sociaux',
    icon: (
      <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden="true">
        <rect x="3" y="3" width="14" height="14" rx="4" /><circle cx="10" cy="10" r="3.2" /><circle cx="14.2" cy="5.8" r="0.6" fill="currentColor" />
      </svg>
    ),
  },
  {
    page: 'commissions',
    label: 'Commissions',
    team: true,
    icon: (
      <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden="true">
        <circle cx="10" cy="10" r="7" /><path d="M12.5 7.5a2.5 2 0 00-2.5-1c-1.4 0-2.5.8-2.5 1.8s1 1.5 2.5 1.7 2.5.7 2.5 1.7-1.1 1.8-2.5 1.8a2.6 2 0 01-2.5-1M10 5v1.5M10 13.5V15" />
      </svg>
    ),
  },
  {
    page: 'charges',
    label: 'Charges',
    admin: true,
    icon: (
      <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden="true">
        <path d="M4 5h12v10H4zM4 9h12M8 12h2" />
      </svg>
    ),
  },
  {
    page: 'equipe',
    label: 'Équipe',
    admin: true,
    icon: (
      <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" {...stroke} aria-hidden="true">
        <circle cx="7.5" cy="7" r="2.5" /><circle cx="13.5" cy="8" r="2" /><path d="M3 16c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4M12.5 12.5c2.3 0 4.5 1.3 4.5 3.5" />
      </svg>
    ),
  },
]

/**
 * Cadre commun : menu latéral fixe (barre haute repliable sur mobile),
 * navigation selon le rôle, déconnexion. `alerts` : pièces à contrôler, affiché
 * en pastille sur « Contrôles » pour les administrateurs.
 */
export function AgencyShell({
  user,
  base,
  alerts = 0,
  children,
}: {
  user: AgencyUser
  /** '' sur agence.transakautomontlucon.com, '/agence' sur le domaine principal. */
  base: string
  alerts?: number
  children: React.ReactNode
}) {
  const router = useRouter()
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [pendingPosts, setPendingPosts] = useState(0)
  // Tableau des leads et plaquettes : sous-domaine leads. quand on est sur agence., sinon /board.
  const [boardBase, setBoardBase] = useState('/board')

  useEffect(() => {
    const host = window.location.host
    if (host.startsWith('agence.')) setBoardBase(`${window.location.protocol}//leads.${host.slice('agence.'.length)}`)
  }, [])

  useEffect(() => setOpen(false), [pathname])

  // Publications Facebook / Instagram en attente de validation : pastille du menu.
  useEffect(() => {
    fetch('/api/agence/publications?count=1', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((json: { pending?: number } | null) => setPendingPosts(json?.pending ?? 0))
      .catch(() => undefined)
  }, [pathname])

  async function signOut() {
    await createBrowserSupabase().auth.signOut()
    router.replace(agencyHref(base, 'login'))
    router.refresh()
  }

  const admin = user.role === 'admin'
  const team = seesTeam(user)
  const items = NAV.filter((item) => (!item.admin || admin) && (!item.team || team) && (!item.commercial || !team))
  const isActive = (item: NavItem) => {
    const href = agencyHref(base, item.page)
    return pathname === href || (item.page !== '' && pathname.startsWith(`${href}/`))
  }

  const nav = (
    <nav className="flex flex-1 flex-col gap-1">
      {items.map((item) => {
        const active = isActive(item)
        return (
          <Link
            key={item.label}
            href={agencyHref(base, item.page)}
            aria-current={active ? 'page' : undefined}
            className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
              active ? 'bg-ink text-white' : 'text-graphite hover:bg-paper hover:text-ink'
            }`}
          >
            <span className={active ? 'text-white' : 'text-muted'}>{item.icon}</span>
            <span className="flex-1">{item.label}</span>
            {item.page === 'alertes' && alerts > 0 && (
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${active ? 'bg-white text-ink' : 'bg-accent text-white'}`}>{alerts}</span>
            )}
            {item.page === 'publications' && pendingPosts > 0 && (
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${active ? 'bg-white text-ink' : 'bg-accent text-white'}`}>{pendingPosts}</span>
            )}
          </Link>
        )
      })}
    </nav>
  )

  const footer = (
    <div className="border-t border-line pt-4">
      <p className="truncate text-sm font-medium">{agencyUserName(user)}</p>
      <p className="text-xs text-muted">{ROLE_LABEL[user.role]}</p>
      <button type="button" onClick={() => void signOut()} className="mt-3 w-full rounded-full border border-line px-3.5 py-2 text-sm text-graphite transition-colors hover:border-ink hover:text-ink">
        Déconnexion
      </button>
    </div>
  )

  const logo = (
    <div>
      <div className="flex items-baseline gap-1">
        <span className="text-[15px] font-semibold tracking-[0.18em]">TRANSAK</span>
        <span className="text-[15px] font-light tracking-[0.18em] text-accent">AUTO</span>
      </div>
      <p className="text-xs text-muted">Agence de Montluçon</p>
    </div>
  )

  // Les deux autres outils de l'agence, accessibles depuis le haut du menu.
  const tools = (
    <p className="mb-5 flex items-center gap-3 px-3 text-xs text-muted">
      <a href={`${boardBase}/`} target="_blank" rel="noreferrer" className="font-medium text-graphite hover:text-ink hover:underline">
        Leads ↗
      </a>
      <span aria-hidden="true">·</span>
      <a href={`${boardBase}/plaquette`} target="_blank" rel="noreferrer" className="font-medium text-graphite hover:text-ink hover:underline">
        Plaquettes ↗
      </a>
    </p>
  )

  return (
    <div className="min-h-screen lg:pl-64">
      {/* Menu latéral fixe (écrans larges) */}
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-line bg-card px-4 py-5 lg:flex">
        <div className="px-3 pb-3">{logo}</div>
        {tools}
        {nav}
        {footer}
      </aside>

      {/* Barre haute (mobile) */}
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-card px-4 py-3 lg:hidden">
        {logo}
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Ouvrir le menu"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full text-graphite hover:bg-paper"
        >
          <svg viewBox="0 0 20 20" className="h-5 w-5" {...stroke} aria-hidden="true">
            <path d="M3 6h14M3 10h14M3 14h14" />
          </svg>
        </button>
      </header>

      {open && (
        <div className="fixed inset-0 z-40 bg-ink/40 lg:hidden" onMouseDown={() => setOpen(false)}>
          <aside className="flex h-full w-72 flex-col bg-card px-4 py-5 shadow-2xl" onMouseDown={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between px-3 pb-6">
              {logo}
              <CloseButton onClick={() => setOpen(false)} className="-mr-2" />
            </div>
            {tools}
            {nav}
            {footer}
          </aside>
        </div>
      )}

      <main className="w-full px-4 py-5 lg:px-6 lg:py-6">{children}</main>
    </div>
  )
}

/** Compte connecté, mais inconnu de l'agence. */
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
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-xl font-semibold tracking-tight">Accès non autorisé</h1>
          <span className="text-red-600"><IconX className="h-5 w-5" /></span>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-graphite">
          Le compte <strong className="text-ink">{label}</strong> n&apos;est pas déclaré dans l&apos;équipe de
          l&apos;agence. Demandez à un administrateur de l&apos;ajouter, ou connectez-vous avec un autre.
        </p>
        <button type="button" onClick={() => void signOut()} className="mt-6 w-full rounded-full bg-ink px-6 py-2.5 text-sm font-semibold text-white">
          Changer de compte
        </button>
      </div>
    </div>
  )
}
