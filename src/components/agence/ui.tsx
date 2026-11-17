'use client'

import { formatEuros, monthLabel } from '@/lib/agency'

export const fieldCls =
  'w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-[15px] text-ink outline-none transition-colors placeholder:text-muted/70 focus:border-ink'
export const labelCls = 'mb-1.5 block text-sm font-medium text-graphite'
export const primaryBtn =
  'rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-white transition-transform hover:-translate-y-px disabled:cursor-not-allowed disabled:opacity-60'
export const ghostBtn =
  'rounded-full border border-line px-4 py-2 text-sm text-graphite transition-colors hover:border-ink hover:text-ink disabled:opacity-40'
export const cardCls = 'rounded-2xl border border-line bg-card p-5 shadow-sm'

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

export function MonthPicker({
  value,
  options,
  onChange,
}: {
  value: string
  options: string[]
  onChange: (key: string) => void
}) {
  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="rounded-full border border-line bg-white px-4 py-2 text-sm font-medium text-ink outline-none focus:border-ink"
      aria-label="Mois"
    >
      {options.map((key) => (
        <option key={key} value={key}>
          {monthLabel(key)}
        </option>
      ))}
    </select>
  )
}

export function ErrorBanner({ message, onClose }: { message: string | null; onClose: () => void }) {
  if (!message) return null
  return (
    <div
      role="alert"
      className="mb-4 flex items-start justify-between gap-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
    >
      <p>{message}</p>
      <button type="button" onClick={onClose} className="shrink-0 font-medium underline-offset-2 hover:underline">
        Fermer
      </button>
    </div>
  )
}

/** Montant aligné à droite, en gras si demandé. */
export function Money({ value, cents = false, strong = false }: { value: number; cents?: boolean; strong?: boolean }) {
  return <span className={`tabular-nums ${strong ? 'font-semibold' : ''}`}>{formatEuros(value, cents)}</span>
}

export const thCls = 'px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted'
export const thRight = `${thCls} text-right`
export const tdCls = 'px-3 py-2.5 align-middle'
export const tdRight = `${tdCls} text-right`

/** Explique une erreur Supabase/PostgREST en français. */
export function describeError(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : ''
  if (/does not exist|relation|42P01/i.test(message)) {
    return 'La base n\'est pas à jour : exécutez la migration 010_agence.sql dans Supabase.'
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
