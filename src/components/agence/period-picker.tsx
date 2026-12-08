'use client'

import { useEffect, useState } from 'react'
import { monthLabel } from '@/lib/agency'
import { type Period, currentMonthPeriod, currentYearPeriod, periodBounds, samePeriod } from '@/lib/agency-period'

const chip = 'rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors'
const chipOn = `${chip} border-ink bg-ink text-white`
const chipOff = `${chip} border-line bg-white text-graphite hover:border-ink hover:text-ink`
const select = 'rounded-full border border-line bg-white px-3.5 py-1.5 text-sm font-medium text-ink shadow-sm focus:border-ink focus:outline-none'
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
    if (value.kind !== 'range') {
      setFrom('')
      setTo('')
    }
  }, [value])

  const years = [...new Set(months.map((key) => Number(key.slice(0, 4))))].sort((a, b) => b - a)
  const thisMonth = currentMonthPeriod()
  const thisYear = currentYearPeriod()

  function range(nextFrom: string, nextTo: string) {
    setFrom(nextFrom)
    setTo(nextTo)
    if (nextFrom && nextTo) onChange({ kind: 'range', from: nextFrom, to: nextTo })
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => onChange(thisMonth)} className={samePeriod(value, thisMonth) ? chipOn : chipOff}>
        Ce mois-ci
      </button>
      <button type="button" onClick={() => onChange(thisYear)} className={samePeriod(value, thisYear) ? chipOn : chipOff}>
        Cette année
      </button>
      <select aria-label="Un mois" value={value.kind === 'month' && !samePeriod(value, thisMonth) ? value.month : ''} onChange={(event) => event.target.value && onChange({ kind: 'month', month: event.target.value })} className={select}>
        <option value="">Un mois…</option>
        {months.map((key) => (
          <option key={key} value={key}>
            {monthLabel(key)}
          </option>
        ))}
      </select>
      <select aria-label="Une année" value={value.kind === 'year' && !samePeriod(value, thisYear) ? String(value.year) : ''} onChange={(event) => event.target.value && onChange({ kind: 'year', year: Number(event.target.value) })} className={select}>
        <option value="">Une année…</option>
        {years.map((year) => (
          <option key={year} value={year}>
            {year}
          </option>
        ))}
      </select>
      <label className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-sm ${value.kind === 'range' ? 'border-ink' : 'border-line'}`}>
        <span className="pl-1 text-muted">Du</span>
        <input type="date" aria-label="Début de période" value={from} max={to || undefined} onChange={(event) => range(event.target.value, to)} className={dateInput} />
        <span className="text-muted">au</span>
        <input type="date" aria-label="Fin de période" value={to} min={from || undefined} onChange={(event) => range(from, event.target.value)} className={dateInput} />
      </label>
    </div>
  )
}
