'use client'

import { useEffect, useState } from 'react'
import { monthLabel } from '@/lib/agency'
import { type Period, currentMonthPeriod, currentYearPeriod, periodBounds, samePeriod } from '@/lib/agency-period'

const chip = 'rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors'
const chipOn = `${chip} border-ink bg-ink text-white`
const chipOff = `${chip} border-line bg-white text-graphite hover:border-ink hover:text-ink`
const select = 'rounded-full border border-line bg-white px-3.5 py-1.5 text-sm font-medium text-ink shadow-sm focus:border-ink focus:outline-none'
/** Date ISO complète dont l'année est vraisemblable (2000 à 2099). */
const plausibleDay = (value: string) => /^20\d\d-\d\d-\d\d$/.test(value)

const dateInput = 'rounded-full border border-line bg-white px-3 py-1 text-sm text-ink focus:border-ink focus:outline-none'

/**
 * Ligne de choix de la période, au-dessus de tout ce qu'elle filtre : mois en
 * cours, année en cours, un mois précis, une année, ou entre deux dates.
 */
export function PeriodPicker({ value, months, onChange }: { value: Period; months: string[]; onChange: (period: Period) => void }) {
  const bounds = periodBounds(value)
  const [from, setFrom] = useState(value.kind === 'range' ? bounds.from : '')
  const [to, setTo] = useState(value.kind === 'range' ? bounds.to : '')
  useEffect(() => {
    // Un mois ou une année choisi ailleurs efface les dates en cours de saisie ; une période déjà « du … au » les garde.
    if (value.kind !== 'range') {
      setFrom('')
      setTo('')
    } else {
      setFrom(bounds.from)
      setTo(bounds.to)
    }
  }, [value, bounds.from, bounds.to])

  const years = [...new Set(months.map((key) => Number(key.slice(0, 4))))].sort((a, b) => b - a)
  const thisMonth = currentMonthPeriod()
  const thisYear = currentYearPeriod()

  function range(nextFrom: string, nextTo: string) {
    setFrom(nextFrom)
    setTo(nextTo)
    // Au clavier, le navigateur envoie l'année chiffre par chiffre (« 0002 », « 0020 »…) : on attend deux dates plausibles.
    if (plausibleDay(nextFrom) && plausibleDay(nextTo)) onChange({ kind: 'range', from: nextFrom, to: nextTo })
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => onChange(thisMonth)} className={samePeriod(value, thisMonth) ? chipOn : chipOff}>
        Ce mois-ci
      </button>
      <button type="button" onClick={() => onChange(thisYear)} className={samePeriod(value, thisYear) ? chipOn : chipOff}>
        Cette année
      </button>
      <select aria-label="Un mois" value={value.kind === 'month' ? value.month : ''} onChange={(event) => event.target.value && onChange({ kind: 'month', month: event.target.value })} className={select}>
        <option value="">Un mois…</option>
        {months.map((key) => (
          <option key={key} value={key}>
            {monthLabel(key)}
          </option>
        ))}
      </select>
      <select aria-label="Une année" value={value.kind === 'year' ? String(value.year) : ''} onChange={(event) => event.target.value && onChange({ kind: 'year', year: Number(event.target.value) })} className={select}>
        <option value="">Une année…</option>
        {years.map((year) => (
          <option key={year} value={year}>
            {year}
          </option>
        ))}
      </select>
      {/* Pas de <label> autour des deux champs : sur téléphone, un tap sur « au » pourrait ouvrir le premier calendrier et changer la mauvaise date. */}
      <div role="group" aria-label="Période entre deux dates" className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-sm ${value.kind === 'range' ? 'border-ink' : 'border-line'}`}>
        <label htmlFor="period-from" className="pl-1 text-muted">
          Du
        </label>
        <input id="period-from" type="date" value={from} max={to || undefined} onChange={(event) => range(event.target.value, to)} className={dateInput} />
        <label htmlFor="period-to" className="text-muted">
          au
        </label>
        <input id="period-to" type="date" value={to} min={from || undefined} onChange={(event) => range(from, event.target.value)} className={dateInput} />
      </div>
    </div>
  )
}
