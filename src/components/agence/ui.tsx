'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { CHECK_STATUS_LABEL, type CheckStatus, formatEuros, monthLabel } from '@/lib/agency'

export const fieldCls =
  'w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-[15px] text-ink outline-none transition-colors placeholder:text-muted/70 focus:border-ink'
export const labelCls = 'mb-1.5 block text-sm font-medium text-graphite'
export const primaryBtn =
  'rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-white transition-transform hover:-translate-y-px disabled:cursor-not-allowed disabled:opacity-60'
export const ghostBtn =
  'rounded-full border border-line px-4 py-2 text-sm text-graphite transition-colors hover:border-ink hover:text-ink disabled:opacity-40'
export const cardCls = 'rounded-2xl border border-line bg-card p-5 shadow-sm'
export const linkBtn = 'text-graphite underline-offset-2 hover:text-ink hover:underline'

/** Grand chiffre du tableau de bord. */
export function Kpi({
  label,
  value,
  hint,
  tone = 'default',
}: {
  label: string
  value: string
  hint?: string
  tone?: 'default' | 'accent' | 'good' | 'bad'
}) {
  const color =
    tone === 'accent' ? 'text-accent-ink' : tone === 'good' ? 'text-emerald-700' : tone === 'bad' ? 'text-red-700' : 'text-ink'
  return (
    <div className="rounded-2xl border border-line bg-card px-4 py-3.5">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums tracking-tight ${color}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </div>
  )
}

// --- Icônes ----------------------------------------------------------------

export function IconX({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className={className} aria-hidden="true">
      <path d="M5 5l10 10M15 5L5 15" />
    </svg>
  )
}

export function IconChevron({ direction = 'down', className = 'h-4 w-4' }: { direction?: 'left' | 'right' | 'down' | 'up'; className?: string }) {
  const rotate = { left: 'rotate-90', right: '-rotate-90', down: '', up: 'rotate-180' }[direction]
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={`${className} ${rotate}`} aria-hidden="true">
      <path d="M5 8l5 5 5-5" />
    </svg>
  )
}

export function IconPaperclip({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M13.5 6.5l-6 6a2.12 2.12 0 003 3l6.5-6.5a4 4 0 00-5.66-5.66L4.5 10.2a5.5 5.5 0 007.78 7.78l4.22-4.23" />
    </svg>
  )
}

/** Bouton de fermeture rond, pour les panneaux et bandeaux. */
export function CloseButton({ onClick, label = 'Fermer', className = '' }: { onClick: () => void; label?: string; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-graphite transition-colors hover:bg-paper hover:text-ink ${className}`}
    >
      <IconX />
    </button>
  )
}

// --- Fenêtre modale --------------------------------------------------------

/**
 * Fenêtre centrée au-dessus de la page. Échap et un clic sur le fond la ferment.
 * Le contenu défile à l'intérieur si la fenêtre est plus haute que l'écran.
 */
export function Modal({
  title,
  subtitle,
  onClose,
  width = 'max-w-4xl',
  children,
}: {
  title: string
  subtitle?: string
  onClose: () => void
  width?: string
  children: React.ReactNode
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-6" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
        className={`flex max-h-[100dvh] w-full ${width} flex-col overflow-hidden rounded-t-3xl bg-card shadow-2xl sm:max-h-[92vh] sm:rounded-3xl`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
            {subtitle && <p className="text-sm text-muted">{subtitle}</p>}
          </div>
          <CloseButton onClick={onClose} className="-mr-2 -mt-1" />
        </div>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>
  )
}

// --- Choix du mois ---------------------------------------------------------

/**
 * Sélecteur de mois : flèches pour passer d'un mois à l'autre, et un calendrier
 * par année au clic sur le libellé. `marked` : mois qui contiennent quelque chose
 * (un point sous le nom).
 */
export function MonthPicker({
  value,
  options,
  marked,
  onChange,
}: {
  value: string
  /** Mois sélectionnables, du plus récent au plus ancien. */
  options: string[]
  marked?: Iterable<string>
  onChange: (key: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [year, setYear] = useState(() => Number(value.slice(0, 4)))
  const root = useRef<HTMLDivElement>(null)
  const allowed = useMemo(() => new Set(options), [options])
  const dots = useMemo(() => new Set(marked ?? []), [marked])
  const index = options.indexOf(value)
  const newer = index > 0 ? options[index - 1] : null
  const older = index >= 0 && index < options.length - 1 ? options[index + 1] : null
  const years = useMemo(() => [...new Set(options.map((key) => Number(key.slice(0, 4))))].sort(), [options])

  useEffect(() => {
    if (!open) return
    setYear(Number(value.slice(0, 4)))
    const onClick = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, value])

  const arrow = 'inline-flex h-9 w-9 items-center justify-center text-graphite transition-colors hover:bg-paper hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent'

  return (
    <div ref={root} className="relative">
      <div className="inline-flex items-stretch overflow-hidden rounded-full border border-line bg-white">
        <button type="button" className={arrow} disabled={!older} onClick={() => older && onChange(older)} aria-label="Mois précédent">
          <IconChevron direction="left" />
        </button>
        <button
          type="button"
          onClick={() => setOpen((state) => !state)}
          aria-haspopup="dialog"
          aria-expanded={open}
          className="min-w-[10.5rem] px-2 text-sm font-medium capitalize text-ink transition-colors hover:bg-paper"
        >
          {monthLabel(value)}
        </button>
        <button type="button" className={arrow} disabled={!newer} onClick={() => newer && onChange(newer)} aria-label="Mois suivant">
          <IconChevron direction="right" />
        </button>
      </div>

      {open && (
        <div role="dialog" aria-label="Choisir un mois" className="absolute right-0 z-30 mt-2 w-72 rounded-2xl border border-line bg-card p-3 shadow-xl">
          <div className="flex items-center justify-between">
            <button type="button" className={`${arrow} rounded-full`} disabled={!years.includes(year - 1)} onClick={() => setYear(year - 1)} aria-label="Année précédente">
              <IconChevron direction="left" />
            </button>
            <span className="text-sm font-semibold">{year}</span>
            <button type="button" className={`${arrow} rounded-full`} disabled={!years.includes(year + 1)} onClick={() => setYear(year + 1)} aria-label="Année suivante">
              <IconChevron direction="right" />
            </button>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-1">
            {Array.from({ length: 12 }, (_, i) => {
              const key = `${year}-${String(i + 1).padStart(2, '0')}`
              const enabled = allowed.has(key)
              const selected = key === value
              const label = new Date(year, i, 1).toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '')
              return (
                <button
                  key={key}
                  type="button"
                  disabled={!enabled}
                  onClick={() => {
                    onChange(key)
                    setOpen(false)
                  }}
                  className={`relative rounded-xl px-2 py-2 text-sm capitalize transition-colors ${
                    selected ? 'bg-ink text-white' : enabled ? 'text-ink hover:bg-paper' : 'text-muted/50'
                  }`}
                >
                  {label}
                  {dots.has(key) && <span className={`absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full ${selected ? 'bg-white' : 'bg-accent'}`} />}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

// --- Divers ----------------------------------------------------------------

export function ErrorBanner({ message, onClose }: { message: string | null; onClose: () => void }) {
  if (!message) return null
  return (
    <div role="alert" className="mb-4 flex items-center justify-between gap-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
      <p>{message}</p>
      <CloseButton onClick={onClose} className="-mr-2 text-red-700 hover:bg-red-100 hover:text-red-900" />
    </div>
  )
}

/** Montant aligné à droite, en gras si demandé. */
export function Money({ value, cents = false, strong = false }: { value: number; cents?: boolean; strong?: boolean }) {
  return <span className={`tabular-nums ${strong ? 'font-semibold' : ''}`}>{formatEuros(value, cents)}</span>
}

const CHECK_TONE: Record<CheckStatus, string> = {
  en_attente: 'bg-paper text-muted',
  en_cours: 'bg-sky-50 text-sky-700',
  conforme: 'bg-emerald-50 text-emerald-700',
  ecart: 'bg-amber-50 text-amber-800',
  doute: 'bg-amber-50 text-amber-800',
  illisible: 'bg-amber-50 text-amber-800',
  erreur: 'bg-red-50 text-red-700',
}

const CHECK_SHORT: Record<CheckStatus, string> = {
  en_attente: 'À vérifier',
  en_cours: 'En cours',
  conforme: 'Conforme',
  ecart: 'Écart',
  doute: 'Doute',
  illisible: 'Illisible',
  erreur: 'Erreur',
}

/** Pastille d'état d'une vérification de justificatif. */
export function CheckChip({ status, reviewed = false, full = false }: { status: CheckStatus; reviewed?: boolean; full?: boolean }) {
  return (
    <span title={CHECK_STATUS_LABEL[status]} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${CHECK_TONE[status]}`}>
      {full ? CHECK_STATUS_LABEL[status] : CHECK_SHORT[status]}
      {reviewed && <span aria-label="vérifié par un administrateur">✓</span>}
    </span>
  )
}

export const thCls = 'whitespace-nowrap px-2.5 py-1.5 text-left text-[11px] font-medium uppercase tracking-wide text-muted'
export const thRight = `${thCls} text-right`
export const tdCls = 'px-2.5 py-1.5 align-middle leading-tight'
export const tdRight = `${tdCls} text-right`

/** Explique une erreur Supabase/PostgREST en français. */
export function describeError(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : ''
  if (/does not exist|relation|42P01|schema cache/i.test(message)) {
    return 'La base n\'est pas à jour : exécutez les migrations supabase/migrations/01x_*.sql dans Supabase.'
  }
  if (/row-level security|permission denied|42501/i.test(message)) {
    return 'Opération refusée : vérifiez vos droits ou reconnectez-vous.'
  }
  if (/foreign key|23503/i.test(message)) {
    return 'Impossible : des ventes sont rattachées à cette personne. Désactivez-la plutôt.'
  }
  if (/duplicate|unique|23505/i.test(message)) {
    return 'Cette adresse e-mail est déjà dans l\'équipe.'
  }
  return message ? `Erreur : ${message}` : 'Une erreur est survenue.'
}
