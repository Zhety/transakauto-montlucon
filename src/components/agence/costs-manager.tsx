'use client'

import { useMemo, useState } from 'react'
import { type AgencyAppointment, type AgencyCost, type AgencySale, addMonths, appointmentMonth, callCenterCost, costAppliesTo, currentMonthKey, formatEuros, monthKey, monthLabel, monthRange, monthStart, royaltyHt } from '@/lib/agency'
import { createBrowserSupabase } from '@/lib/supabase'
import { ErrorBanner, Kpi, Money, MonthPicker, cardCls, describeError, fieldCls, labelCls, primaryBtn, tdCls, tdRight, thCls, thRight } from './ui'

type Draft = { label: string; amount: string; recurring: 'fixe' | 'ponctuelle'; month: string }

type SaleTtc = Pick<AgencySale, 'sold_at' | 'road_fees_ttc' | 'intermediation_ttc'>

/** Charges de l'agence : fixes mensuelles (loyer, Leboncoin…), ponctuelles, plus la redevance calculée sur les ventes. */
export function CostsManager({ initialCosts, sales = [], appointments = [], rdvPrice = 0 }: { initialCosts: AgencyCost[]; sales?: SaleTtc[]; appointments?: Pick<AgencyAppointment, 'scheduled_at'>[]; rdvPrice?: number }) {
  const current = currentMonthKey()
  const [costs, setCosts] = useState(initialCosts)
  const [month, setMonth] = useState(current)
  const [draft, setDraft] = useState<Draft>({ label: '', amount: '', recurring: 'fixe', month: current })
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const options = useMemo(() => {
    const earliest = costs.reduce((min, cost) => (monthKey(cost.month) < min ? monthKey(cost.month) : min), current)
    // Un mois d'avance : pour préparer les charges du mois prochain.
    return monthRange(earliest, addMonths(current, 1))
  }, [costs, current])

  const applicable = useMemo(() => costs.filter((cost) => costAppliesTo(cost, month)), [costs, month])
  const fixed = applicable.filter((cost) => cost.recurring)
  const oneOff = applicable.filter((cost) => !cost.recurring)
  const total = applicable.reduce((sum, cost) => sum + Number(cost.amount_ht), 0)
  // Part agence (60 %) des rendez-vous call center du mois : une charge automatique.
  const callCenter = useMemo(() => callCenterCost(appointments.filter((item) => appointmentMonth(item) === month).length, rdvPrice), [appointments, month, rdvPrice])
  const royalty = useMemo(() => {
    const ttc = sales.filter((sale) => monthKey(sale.sold_at) === month).reduce((sum, sale) => sum + Number(sale.road_fees_ttc) + Number(sale.intermediation_ttc), 0)
    return royaltyHt(ttc)
  }, [sales, month])

  async function add(event: React.FormEvent) {
    event.preventDefault()
    const amount = Number(draft.amount.replace(/\s/g, '').replace(',', '.'))
    if (!draft.label.trim()) return setError('Indiquez le libellé de la charge.')
    if (!Number.isFinite(amount) || amount < 0) return setError('Montant invalide.')
    setSaving(true)
    setError(null)
    const { data, error: dbError } = await createBrowserSupabase()
      .from('agency_costs')
      .insert({ label: draft.label.trim(), amount_ht: amount, recurring: draft.recurring === 'fixe', month: monthStart(draft.month) })
      .select('*')
      .single()
    setSaving(false)
    if (dbError || !data) return setError(describeError(dbError ?? 'la base n\'a rien enregistré'))
    setCosts((list) => [...list, data as AgencyCost])
    setMonth(draft.month)
    setDraft((value) => ({ ...value, label: '', amount: '' }))
  }

  /** Une charge fixe s'arrête à la fin du mois précédent celui affiché. */
  async function stop(cost: AgencyCost) {
    const end = addMonths(month, -1)
    if (end < monthKey(cost.month)) return remove(cost)
    if (!window.confirm(`Arrêter « ${cost.label} » à partir de ${monthLabel(month).toLowerCase()} ?`)) return
    const { data, error: dbError } = await createBrowserSupabase()
      .from('agency_costs')
      .update({ end_month: monthStart(end) })
      .eq('id', cost.id)
      .select('*')
      .single()
    if (dbError || !data) return setError(describeError(dbError ?? 'la base n\'a rien modifié'))
    setCosts((list) => list.map((item) => (item.id === cost.id ? (data as AgencyCost) : item)))
  }

  async function remove(cost: AgencyCost) {
    if (!window.confirm(`Supprimer « ${cost.label} » de tous les mois ?`)) return
    const previous = costs
    setCosts((list) => list.filter((item) => item.id !== cost.id))
    const { data, error: dbError } = await createBrowserSupabase().from('agency_costs').delete().eq('id', cost.id).select('id')
    if (dbError || !data?.length) {
      setCosts(previous)
      setError(describeError(dbError ?? 'la base n\'a rien supprimé'))
    }
  }

  return (
    <div className="space-y-6">
      <ErrorBanner message={error} onClose={() => setError(null)} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Charges de l&apos;agence</h1>
          <p className="text-sm text-muted">Montants HT. Les charges fixes se reportent chaque mois jusqu&apos;à ce que vous les arrêtiez.</p>
        </div>
        <MonthPicker value={month} options={options} onChange={setMonth} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Kpi label="Seuil de rentabilité HT" value={formatEuros(total + callCenter.agency + royalty)} hint={`${monthLabel(month)} · charges + call center + redevance`} tone="accent" />
        <Kpi label="Charges fixes" value={formatEuros(fixed.reduce((sum, cost) => sum + Number(cost.amount_ht), 0))} hint={`${fixed.length} ligne${fixed.length > 1 ? 's' : ''}`} />
        <Kpi label="Ponctuelles" value={formatEuros(oneOff.reduce((sum, cost) => sum + Number(cost.amount_ht), 0))} hint={`${oneOff.length} ligne${oneOff.length > 1 ? 's' : ''}`} />
        <Kpi label="Redevance HT" value={formatEuros(royalty)} hint="7 % du CA TTC du mois ÷ 1,2 · calculée automatiquement" />
        <Kpi label="Call center HT" value={formatEuros(callCenter.agency)} hint={callCenter.count > 0 ? `${callCenter.count} RDV × ${formatEuros(rdvPrice, true)} × 60 % · part agence` : 'aucun RDV ce mois-ci'} />
      </div>

      <form onSubmit={add} className={cardCls}>
        <h2 className="text-lg font-semibold tracking-tight">Ajouter une charge</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <label className={labelCls} htmlFor="label">
              Libellé
            </label>
            <input id="label" className={fieldCls} placeholder="Loyer, Leboncoin, assurance…" value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
          </div>
          <div>
            <label className={labelCls} htmlFor="amount">
              Montant HT
            </label>
            <div className="relative">
              <input id="amount" inputMode="decimal" className={`${fieldCls} pr-8 text-right`} placeholder="0" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} />
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">€</span>
            </div>
          </div>
          <div>
            <label className={labelCls} htmlFor="kind">
              Type
            </label>
            <select id="kind" className={fieldCls} value={draft.recurring} onChange={(e) => setDraft({ ...draft, recurring: e.target.value as Draft['recurring'] })}>
              <option value="fixe">Fixe, chaque mois</option>
              <option value="ponctuelle">Ponctuelle</option>
            </select>
          </div>
          <div>
            <label className={labelCls} htmlFor="from">
              {draft.recurring === 'fixe' ? 'À partir de' : 'Mois'}
            </label>
            <select id="from" className={fieldCls} value={draft.month} onChange={(e) => setDraft({ ...draft, month: e.target.value })}>
              {options.map((key) => (
                <option key={key} value={key}>
                  {monthLabel(key)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="mt-4 flex justify-end">
          <button type="submit" disabled={saving} className={primaryBtn}>
            {saving ? 'Enregistrement…' : 'Ajouter'}
          </button>
        </div>
      </form>

      <CostTable
        title={`Charges fixes de ${monthLabel(month).toLowerCase()}`}
        costs={fixed}
        empty="Aucune charge fixe. Ajoutez le loyer, les abonnements, l'assurance…"
        actions={(cost) => (
          <>
            <button type="button" onClick={() => void stop(cost)} className="text-graphite underline-offset-2 hover:underline">
              Arrêter
            </button>
            <button type="button" onClick={() => void remove(cost)} className="ml-3 text-red-600 underline-offset-2 hover:underline">
              Supprimer
            </button>
          </>
        )}
        since
      />

      <CostTable
        title={`Charges ponctuelles de ${monthLabel(month).toLowerCase()}`}
        costs={oneOff}
        empty="Aucune charge ponctuelle ce mois-ci."
        actions={(cost) => (
          <button type="button" onClick={() => void remove(cost)} className="text-red-600 underline-offset-2 hover:underline">
            Supprimer
          </button>
        )}
      />
    </div>
  )
}

function CostTable({
  title,
  costs,
  empty,
  actions,
  since,
}: {
  title: string
  costs: AgencyCost[]
  empty: string
  actions: (cost: AgencyCost) => React.ReactNode
  since?: boolean
}) {
  const total = costs.reduce((sum, cost) => sum + Number(cost.amount_ht), 0)
  return (
    <section className={cardCls}>
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      {costs.length === 0 ? (
        <p className="mt-3 text-sm text-muted">{empty}</p>
      ) : (
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="border-b border-line">
              <th className={thCls}>Libellé</th>
              {since && <th className={`${thCls} hidden sm:table-cell`}>Depuis</th>}
              <th className={thRight}>Montant HT</th>
              <th className={thCls} />
            </tr>
          </thead>
          <tbody>
            {costs.map((cost) => (
              <tr key={cost.id} className="border-b border-line/70 last:border-0">
                <td className={`${tdCls} font-medium`}>{cost.label}</td>
                {since && <td className={`${tdCls} hidden text-muted sm:table-cell`}>{monthLabel(monthKey(cost.month))}</td>}
                <td className={tdRight}>
                  <Money value={Number(cost.amount_ht)} cents />
                </td>
                <td className={`${tdRight} whitespace-nowrap`}>{actions(cost)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-line font-semibold">
              <td className={tdCls} colSpan={since ? 2 : 1}>
                Total
              </td>
              <td className={tdRight}>
                <Money value={total} cents />
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
      )}
    </section>
  )
}
