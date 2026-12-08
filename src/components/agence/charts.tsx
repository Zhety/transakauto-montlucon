'use client'

import { useEffect, useRef, useState } from 'react'
import { monthLabel } from '@/lib/agency'
import { monthTick } from '@/lib/agency-period'

/** Couleurs des barres : le ou les mois choisis en avant, le reste en retrait. */
const HIGHLIGHT = '#c40074'
const CONTEXT = '#b9c0cd'
const GRID = '#e2e7f1'
const TEXT = '#8e949d'
const TEXT_STRONG = '#3c4049'

export type MonthPoint = { month: string; value: number; active: boolean }

/** Largeur réelle d'un conteneur, suivie au redimensionnement. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const update = () => setWidth(node.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  return { ref, width }
}

/** Pas « rond » pour les graduations : 1, 2, 5 × 10^n. */
function niceStep(span: number, ticks: number): number {
  const raw = span / ticks
  const power = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)))
  const unit = raw / power
  const nice = unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10
  return nice * power
}

const compact = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })
const whole = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })

/** Graduations en euros : en entier sous 10 000, en « k€ » au-delà. */
export function euroTick(value: number, max: number): string {
  if (max >= 10_000) return `${compact.format(value / 1000)} k€`
  return `${whole.format(value)} €`
}

export function countTick(value: number): string {
  return whole.format(value)
}

/**
 * Colonnes mois par mois, avec la moyenne des mois actifs en trait horizontal.
 * Les mois de la période choisie sont en couleur, les autres en gris ; la valeur
 * est écrite sur les colonnes en avant (et sur le maximum sinon).
 */
export function MonthBars({
  points,
  format,
  tick,
  average = true,
  height = 170,
  fixedWidth,
}: {
  points: MonthPoint[]
  /** Valeur complète (info-bulle, étiquettes). */
  format: (value: number) => string
  /** Graduation de l'axe. */
  tick: (value: number, max: number) => string
  /** Trait de moyenne (sur les mois à valeur non nulle). */
  average?: boolean
  height?: number
  /** Largeur imposée (rendu hors navigateur) ; sinon celle du conteneur. */
  fixedWidth?: number
}) {
  const { ref, width: measured } = useWidth<HTMLDivElement>()
  const width = fixedWidth ?? measured
  const [hover, setHover] = useState<number | null>(null)

  const values = points.map((point) => point.value)
  const activeValues = values.filter((value) => value !== 0)
  const mean = average && activeValues.length ? activeValues.reduce((sum, value) => sum + value, 0) / activeValues.length : null
  const maxRaw = Math.max(0, ...values, mean ?? 0)
  const minRaw = Math.min(0, ...values)
  const step = niceStep(maxRaw - minRaw || 1, 4)
  const max = Math.max(step, Math.ceil(maxRaw / step) * step)
  const min = Math.floor(minRaw / step) * step
  const span = max - min
  const ticks: number[] = []
  for (let value = min; value <= max + 1e-9; value += step) ticks.push(value)

  // Marges calculées sur la longueur des textes (≈ 6 px par caractère à 10 px).
  const left = 10 + Math.max(...ticks.map((value) => tick(value, max).length)) * 6
  const right = mean !== null ? 10 + `moy. ${tick(mean, max)}`.length * 6 : 12
  const top = 18
  const bottom = 22
  const plotW = Math.max(0, width - left - right)
  const plotH = height - top - bottom
  const y = (value: number) => top + ((max - value) / span) * plotH
  const zero = y(0)

  const n = points.length
  const slot = n ? plotW / n : 0
  const barW = Math.min(24, Math.max(4, slot * 0.6))
  const radius = Math.min(4, barW / 2)
  const maxIndex = values.indexOf(Math.max(...values))
  const activeCount = points.filter((point) => point.active).length
  const labelled = (index: number) => (activeCount <= 3 ? points[index].active : index === maxIndex)
  // Étiquettes de l'axe : une sur deux quand les colonnes sont serrées (les mois en avant toujours).
  const ticked = (index: number) => slot >= 30 || points[index].active || (index % 2 === 0 && !points[index - 1]?.active && !points[index + 1]?.active)

  /** Colonne au coin arrondi côté valeur, carrée à la ligne de base. */
  function bar(index: number, value: number): string {
    const x = left + index * slot + (slot - barW) / 2
    const h = Math.abs(y(value) - zero)
    if (h < 0.5) return ''
    const r = Math.min(radius, h)
    if (value >= 0) {
      const topY = zero - h
      return `M${x},${zero} V${topY + r} Q${x},${topY} ${x + r},${topY} H${x + barW - r} Q${x + barW},${topY} ${x + barW},${topY + r} V${zero} Z`
    }
    const botY = zero + h
    return `M${x},${zero} V${botY - r} Q${x},${botY} ${x + r},${botY} H${x + barW - r} Q${x + barW},${botY} ${x + barW},${botY - r} V${zero} Z`
  }

  const hovered = hover !== null ? points[hover] : null

  return (
    <div ref={ref} className="relative w-full">
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Évolution mois par mois" className="block select-none">
          {ticks.map((value) => (
            <g key={value}>
              <line x1={left} x2={left + plotW} y1={y(value)} y2={y(value)} stroke={GRID} strokeWidth={1} />
              <text x={left - 6} y={y(value)} dy="0.32em" textAnchor="end" fontSize={10} fill={TEXT}>
                {tick(value, max)}
              </text>
            </g>
          ))}
          {points.map((point, index) => {
            const d = bar(index, point.value)
            const x = left + index * slot
            return (
              <g key={point.month}>
                {d && <path d={d} fill={point.active ? HIGHLIGHT : CONTEXT} opacity={hover === null || hover === index ? 1 : 0.6} />}
                {labelled(index) && point.value !== 0 && (
                  <text x={x + slot / 2} y={point.value >= 0 ? y(point.value) - 4 : y(point.value) + 11} textAnchor="middle" fontSize={10} fontWeight={600} fill={TEXT_STRONG}>
                    {format(point.value)}
                  </text>
                )}
                {ticked(index) && (
                  <text x={x + slot / 2} y={height - 6} textAnchor="middle" fontSize={10} fill={point.active ? TEXT_STRONG : TEXT} fontWeight={point.active ? 600 : 400}>
                    {monthTick(point.month, index === 0 || point.month.endsWith('-01'))}
                  </text>
                )}
                <rect
                  x={x}
                  y={top}
                  width={slot}
                  height={plotH + bottom}
                  fill="transparent"
                  tabIndex={0}
                  aria-label={`${monthLabel(point.month)} : ${format(point.value)}`}
                  onPointerEnter={() => setHover(index)}
                  onPointerLeave={() => setHover(null)}
                  onFocus={() => setHover(index)}
                  onBlur={() => setHover(null)}
                  className="outline-none"
                />
              </g>
            )
          })}
          {mean !== null && (
            <g>
              <line x1={left} x2={left + plotW} y1={y(mean)} y2={y(mean)} stroke={TEXT} strokeWidth={1} />
              <text x={left + plotW + 4} y={y(mean)} dy="0.32em" fontSize={10} fill={TEXT_STRONG}>
                moy. {tick(mean, max)}
              </text>
            </g>
          )}
          <line x1={left} x2={left + plotW} y1={zero} y2={zero} stroke={GRID} strokeWidth={1} />
        </svg>
      )}
      {hovered && hover !== null && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs shadow-md"
          style={{ left: left + hover * slot + slot / 2, top: Math.max(0, y(Math.max(hovered.value, 0)) - 44) }}
        >
          <p className="font-semibold text-ink">{format(hovered.value)}</p>
          <p className="text-muted">{monthLabel(hovered.month)}</p>
        </div>
      )}
    </div>
  )
}

/** Carte d'un graphique : titre, sous-titre, puis le tracé. */
export function ChartCard({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-card px-4 pb-2 pt-3.5">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{title}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
      <div className="mt-2">{children}</div>
    </div>
  )
}
