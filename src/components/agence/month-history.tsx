'use client'

import { useState } from 'react'
import { monthLabel } from '@/lib/agency'
import { IconChevron, cardCls, tdCls, thCls } from './ui'

/**
 * Historique mois par mois : une ligne de totaux par mois, qui se déplie pour
 * montrer le détail (le tableau des ventes du mois). `columns` : en-têtes des
 * cellules de totaux ; `rows` : les mois, du plus récent au plus ancien.
 */
export function MonthHistory({
  title,
  columns,
  rows,
  renderDetails,
  onSelectMonth,
}: {
  title: string
  columns: string[]
  rows: { key: string; cells: React.ReactNode[]; tone?: 'good' | 'bad' }[]
  renderDetails: (key: string) => React.ReactNode
  onSelectMonth?: (key: string) => void
}) {
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  if (!rows.length) return null

  function toggle(key: string) {
    setOpen((set) => {
      const next = new Set(set)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  return (
    <section className={cardCls}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        <p className="text-xs text-muted">Cliquez sur un mois pour voir le détail de ses ventes.</p>
      </div>
      <div className="-mx-5 mt-3 overflow-x-auto px-5">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-line">
              <th className={thCls}>Mois</th>
              {columns.map((column) => (
                <th key={column} className={`${thCls} text-right`}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const expanded = open.has(row.key)
              return (
                <RowGroup key={row.key} expanded={expanded}>
                  <tr
                    className={`cursor-pointer border-b border-line/70 transition-colors hover:bg-paper/70 ${expanded ? 'bg-paper/50' : ''}`}
                    onClick={() => toggle(row.key)}
                  >
                    <td className={`${tdCls} whitespace-nowrap font-medium`}>
                      <span className="inline-flex items-center gap-2">
                        <IconChevron direction={expanded ? 'up' : 'down'} className="h-3.5 w-3.5 text-muted" />
                        {monthLabel(row.key)}
                      </span>
                    </td>
                    {row.cells.map((cell, index) => (
                      <td key={index} className={`${tdCls} text-right tabular-nums ${index === row.cells.length - 1 && row.tone ? (row.tone === 'good' ? 'text-emerald-700' : 'text-red-700') : ''}`}>
                        {cell}
                      </td>
                    ))}
                  </tr>
                  {expanded && (
                    <tr className="border-b border-line/70">
                      <td colSpan={columns.length + 1} className="bg-paper/40 px-2 pb-4 pt-1">
                        <div className="rounded-xl bg-card px-5 pb-3 pt-1 ring-1 ring-line">
                          {renderDetails(row.key)}
                          {onSelectMonth && (
                            <button type="button" onClick={() => onSelectMonth(row.key)} className="mt-3 text-xs font-medium text-graphite underline-offset-2 hover:underline">
                              Afficher {monthLabel(row.key).toLowerCase()} en haut de page
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </RowGroup>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function RowGroup({ children }: { expanded: boolean; children: React.ReactNode }) {
  return <>{children}</>
}
