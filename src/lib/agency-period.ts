/**
 * Période d'analyse du tableau de bord : un mois, une année civile ou un
 * intervalle entre deux dates. Module sans import serveur, utilisé côté client.
 */
import { addMonths, currentMonthKey, formatDay, monthKey, monthLabel, monthRange } from './agency'

export type Period = { kind: 'month'; month: string } | { kind: 'year'; year: number } | { kind: 'range'; from: string; to: string }

export type Bounds = { from: string; to: string }

/** Dernier jour d'un mois `AAAA-MM`, en ISO. */
export function monthEnd(key: string): string {
  const [year, month] = key.split('-').map(Number)
  const last = new Date(year, month, 0).getDate()
  return `${key}-${String(last).padStart(2, '0')}`
}

/** Bornes incluses (dates ISO) de la période. */
export function periodBounds(period: Period): Bounds {
  if (period.kind === 'month') return { from: `${period.month}-01`, to: monthEnd(period.month) }
  if (period.kind === 'year') return { from: `${period.year}-01-01`, to: `${period.year}-12-31` }
  const [from, to] = period.from <= period.to ? [period.from, period.to] : [period.to, period.from]
  // Garde-fou : une année tapée à moitié (« 0002 ») ne doit pas faire parcourir des milliers de mois.
  const floor = `${Math.max(2000, Number(to.slice(0, 4)) - 20)}-01-01`
  return { from: from < floor ? floor : from, to }
}

export function inPeriod(sale: { sold_at: string }, bounds: Bounds): boolean {
  const day = sale.sold_at.slice(0, 10)
  return day >= bounds.from && day <= bounds.to
}

/** Mois couverts par la période, du plus ancien au plus récent. */
export function periodMonths(period: Period): string[] {
  const bounds = periodBounds(period)
  return monthRange(monthKey(bounds.from), monthKey(bounds.to)).reverse()
}

/**
 * Mois affichés dans les graphiques : les mois de la période si elle en couvre
 * au moins douze, sinon les douze mois qui se terminent avec elle (le ou les
 * mois choisis y sont mis en avant).
 */
export function chartMonths(period: Period): string[] {
  const covered = periodMonths(period)
  if (covered.length >= 12) return covered
  const last = covered[covered.length - 1]
  return monthRange(addMonths(last, -11), last).reverse()
}

export function periodLabel(period: Period): string {
  if (period.kind === 'month') return monthLabel(period.month)
  if (period.kind === 'year') return `Année ${period.year}`
  const bounds = periodBounds(period)
  return `Du ${formatDay(bounds.from)} au ${formatDay(bounds.to)}`
}

/** Libellé court du mois pour un axe : « janv. », avec l'année en janvier. */
export function monthTick(key: string, withYear: boolean): string {
  const [year, month] = key.split('-').map(Number)
  const short = new Date(year, month - 1, 1).toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '')
  return withYear ? `${short} ${String(year).slice(2)}` : short
}

export function currentMonthPeriod(): Period {
  return { kind: 'month', month: currentMonthKey() }
}

export function currentYearPeriod(): Period {
  return { kind: 'year', year: Number(currentMonthKey().slice(0, 4)) }
}

export function samePeriod(a: Period, b: Period): boolean {
  const x = periodBounds(a)
  const y = periodBounds(b)
  return a.kind === b.kind && x.from === y.from && x.to === y.to
}
