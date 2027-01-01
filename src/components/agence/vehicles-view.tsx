'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { formatDay, formatEuros } from '@/lib/agency'
import { brandLabel, formatKm, humanTitle, shortTitle } from '@/lib/listings'
import { HISTORY_STATUS_LABELS, type HistoryStatus, type VehicleRow, priceDropPercent } from '@/lib/vehicles'
import { IconMail, IconPdf, Kpi, cardCls, fieldCls, tdCls, tdRight, thCls, thRight } from './ui'

type Filter = 'tous' | 'baisse' | 'historique' | 'sans_piece' | 'retires'

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'tous', label: 'En ligne' },
  { key: 'baisse', label: 'Prix baissé' },
  { key: 'historique', label: 'Historique prêt' },
  { key: 'sans_piece', label: 'Sans pièce' },
  { key: 'retires', label: 'Retirés (30 j)' },
]

const CHIP: Record<HistoryStatus, string> = {
  a_lire: 'bg-paper text-muted',
  en_cours: 'bg-sky-50 text-sky-700',
  prete: 'bg-emerald-50 text-emerald-700',
  sans_piece: 'bg-amber-50 text-amber-800',
  erreur: 'bg-red-50 text-red-700',
}

export function HistoryChip({ status }: { status: HistoryStatus | null }) {
  if (!status) return <span className="rounded-full bg-paper px-2 py-0.5 text-xs text-muted">—</span>
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${CHIP[status]}`}>{HISTORY_STATUS_LABELS[status]}</span>
}

const formatPrice = (value: number | null | undefined) => (value == null ? 'Prix sur demande' : formatEuros(value))
const daysSince = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000))

/**
 * Onglet « Véhicules » : le stock tel qu'il est publié sur le site annonces,
 * avec le numéro VO, les caractéristiques, les baisses de prix et l'état de
 * l'historique d'entretien lu sur le mandat. Un clic ouvre la fiche, où
 * l'historique se copie en un geste pour un acheteur.
 */
export function VehiclesView({ rows, detailBase }: { rows: VehicleRow[]; detailBase: string }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('tous')
  const [brand, setBrand] = useState('')
  const [model, setModel] = useState('')

  // Marques du stock, puis modèles de la marque choisie (toutes les marques sinon).
  const brands = useMemo(() => {
    const map = new Map<string, string>()
    for (const row of rows) if (row.brand) map.set(row.brand, brandLabel(row.brand))
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], 'fr'))
  }, [rows])
  const models = useMemo(() => {
    const map = new Map<string, string>()
    for (const row of rows) if (row.model && (!brand || row.brand === brand)) map.set(row.model, humanTitle(row.model))
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], 'fr'))
  }, [rows, brand])
  const chooseBrand = (value: string) => {
    setBrand(value)
    if (value && !rows.some((row) => row.brand === value && row.model === model)) setModel('')
  }

  const active = useMemo(() => rows.filter((row) => row.status === 'active'), [rows])
  const counts = useMemo(
    () => ({
      drops: active.filter((row) => priceDropPercent(row.price_previous, row.price) !== null).length,
      ready: active.filter((row) => row.history_status === 'prete').length,
      none: active.filter((row) => row.history_status === 'sans_piece').length,
      pending: active.filter((row) => row.history_status === 'a_lire' || row.history_status === 'en_cours').length,
    }),
    [active],
  )

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter((row) => {
      if (filter === 'retires' ? row.status === 'active' : row.status !== 'active') return false
      if (filter === 'baisse' && priceDropPercent(row.price_previous, row.price) === null) return false
      if (filter === 'historique' && row.history_status !== 'prete') return false
      if (filter === 'sans_piece' && row.history_status !== 'sans_piece') return false
      if (brand && row.brand !== brand) return false
      if (model && row.model !== model) return false
      if (!needle) return true
      return `${row.source_ref} ${row.title} ${row.brand ?? ''} ${row.model ?? ''} ${row.year ?? ''}`.toLowerCase().includes(needle)
    })
  }, [rows, query, filter, brand, model])

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Véhicules</h1>
          <p className="mt-1 max-w-2xl text-sm text-graphite">
            Le stock publié sur le site annonces, avec son numéro VO. L&apos;historique d&apos;entretien est lu sur les pièces déposées dans le
            mandat mytransak (scans nommés « ENTRETIEN », contrôle technique) et se copie depuis la fiche pour répondre à un acheteur.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="block">
            <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-muted">Marque</span>
            <select value={brand} onChange={(event) => chooseBrand(event.target.value)} className={`${fieldCls} min-w-[10rem]`}>
              <option value="">Toutes</option>
              {brands.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-muted">Modèle</span>
            <select value={model} onChange={(event) => setModel(event.target.value)} className={`${fieldCls} min-w-[10rem]`}>
              <option value="">{brand ? 'Tous les modèles' : 'Tous'}</option>
              {models.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-muted">Recherche</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="VO, marque, modèle…"
              className={`${fieldCls} min-w-[14rem]`}
            />
          </label>
          {(brand || model || query) && (
            <button
              type="button"
              onClick={() => {
                setBrand('')
                setModel('')
                setQuery('')
              }}
              className="pb-2 text-xs text-accent-ink hover:underline"
            >
              Effacer
            </button>
          )}
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="En ligne" value={String(active.length)} />
        <Kpi label="Historique prêt" value={String(counts.ready)} hint={counts.pending ? `${counts.pending} en attente de lecture` : undefined} tone={counts.ready ? 'good' : 'default'} />
        <Kpi label="Sans pièce sur le mandat" value={String(counts.none)} hint="à faire scanner par le commercial" tone={counts.none ? 'bad' : 'default'} />
        <Kpi label="Prix baissé" value={String(counts.drops)} hint="depuis la mise en ligne" tone={counts.drops ? 'accent' : 'default'} />
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setFilter(item.key)}
            aria-pressed={filter === item.key}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${filter === item.key ? 'border-ink bg-ink text-white' : 'border-line text-graphite hover:border-ink'}`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <section className={`${cardCls} overflow-x-auto p-0`}>
        <table className="w-full min-w-[1060px] text-sm">
          <thead>
            <tr className="border-b border-line">
              <th className={thCls}>Véhicule</th>
              <th className={thCls}>VO</th>
              <th className={thRight}>Prix</th>
              <th className={thCls}>Caractéristiques</th>
              <th className={thCls}>{filter === 'retires' ? 'Retiré le' : 'En ligne depuis'}</th>
              <th className={thCls}>Historique</th>
              <th className={thCls}>Plaquette</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {visible.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-sm text-muted">
                  Aucun véhicule ne correspond.
                </td>
              </tr>
            )}
            {visible.map((row) => {
              const drop = priceDropPercent(row.price_previous, row.price)
              return (
                <tr key={row.id} className="hover:bg-paper/60">
                  <td className={`${tdCls} py-2.5`}>
                    <Link href={`${detailBase}/${row.source_ref}`} className="flex items-center gap-3">
                      <span className="block h-12 w-16 shrink-0 overflow-hidden rounded-lg bg-ink-soft">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {row.photos[0] && <img src={row.photos[0]} alt="" loading="lazy" className="h-full w-full object-cover" />}
                      </span>
                      <span>
                        <span className="block font-medium leading-tight hover:underline">{shortTitle(row)}</span>
                        <span className="block text-xs text-muted">{row.title.length > 70 ? `${row.title.slice(0, 70)}…` : row.title}</span>
                      </span>
                    </Link>
                  </td>
                  <td className={`${tdCls} whitespace-nowrap font-mono text-xs`}>
                    {row.source_ref}
                    {row.sold_at && <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 font-sans text-[11px] font-medium text-emerald-700">Vendu le {formatDay(row.sold_at)}</span>}
                  </td>
                  <td className={`${tdRight} whitespace-nowrap`}>
                    <span className="font-semibold tabular-nums">{formatPrice(row.price)}</span>
                    {drop !== null && (
                      <span className="block text-xs text-muted">
                        <s>{formatPrice(row.price_previous)}</s> <span className="font-medium text-accent-ink">−{drop} %</span>
                      </span>
                    )}
                  </td>
                  <td className={`${tdCls} text-graphite`}>
                    {[row.mileage != null ? formatKm(row.mileage) : null, row.year, row.energy, row.transmission, row.color].filter(Boolean).join(' · ')}
                  </td>
                  <td className={`${tdCls} whitespace-nowrap text-graphite`}>
                    {row.status === 'active' ? `${daysSince(row.first_seen_at)} j · ${formatDay(row.first_seen_at)}` : row.removed_at ? formatDay(row.removed_at) : '—'}
                  </td>
                  <td className={tdCls}>
                    <HistoryChip status={row.history_status} />
                    {row.history_status === 'prete' && row.history_items > 0 && <span className="ml-2 text-xs text-muted">{row.history_items} élément{row.history_items > 1 ? 's' : ''}</span>}
                  </td>
                  <td className={`${tdCls} whitespace-nowrap`}>
                    {row.plaquette_ready ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700" title="Plaquette PDF faite">
                        <IconPdf className="h-4 w-4" />
                        faite
                      </span>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                    {row.plaquette_sends > 0 && (
                      <span className="ml-2 inline-flex items-center gap-1 text-xs text-graphite" title={`Plaquette envoyée ${row.plaquette_sends} fois par e-mail`}>
                        <IconMail className="h-3.5 w-3.5" />
                        {row.plaquette_sends}
                      </span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>
    </div>
  )
}
