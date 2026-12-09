'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { type AgencyAppointment, type AgencyUser, type CallbackUrgency, CALLBACK_URGENCY_LABEL, callbackUrgency, pendingCallbacks } from '@/lib/agency'
import { createBrowserSupabase } from '@/lib/supabase'
import { cardCls, describeError, linkBtn } from './ui'

const TONE: Record<CallbackUrgency, string> = {
  retard: 'bg-red-50 text-red-700 border-red-200',
  aujourdhui: 'bg-accent-soft text-accent-ink border-accent/30',
  bientot: 'bg-amber-50 text-amber-800 border-amber-200',
  plus_tard: 'bg-paper text-muted border-line',
}

function formatWhen(iso: string): string {
  const d = new Date(iso)
  return `${d.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit' })} · ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
}

/**
 * Rappels de prospects à faire (RDV call center sans mandat) : en retard,
 * aujourd'hui, cette semaine, plus tard. « Fait » coche le rappel. Affiché sur
 * le tableau de bord des commerciaux (les leurs) et des admins (tous).
 */
export function RemindersCard({
  appointments,
  users,
  admin,
  prospectionHref,
  onChange,
  limit = 8,
}: {
  appointments: AgencyAppointment[]
  users: Map<string, AgencyUser>
  admin: boolean
  prospectionHref: string
  onChange: (appointment: AgencyAppointment) => void
  limit?: number
}) {
  const [error, setError] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const pending = useMemo(() => pendingCallbacks(appointments), [appointments])
  const counts = useMemo(() => {
    const map: Record<CallbackUrgency, number> = { retard: 0, aujourdhui: 0, bientot: 0, plus_tard: 0 }
    for (const item of pending) map[callbackUrgency(item.callback_at!)] += 1
    return map
  }, [pending])
  const shown = showAll ? pending : pending.slice(0, limit)

  async function done(item: AgencyAppointment) {
    setError(null)
    const { data, error: dbError } = await createBrowserSupabase().from('agency_appointments').update({ callback_done_at: new Date().toISOString() }).eq('id', item.id).select('*').single()
    if (dbError || !data) return setError(describeError(dbError ?? "la base n'a rien enregistré"))
    onChange(data as AgencyAppointment)
  }

  const urgent = counts.retard + counts.aujourdhui
  return (
    <section className={`${cardCls} ${counts.retard > 0 ? 'border-red-200' : ''}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight">
          Rappels à faire
          {pending.length > 0 && <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold ${urgent > 0 ? 'bg-red-600 text-white' : 'bg-paper text-graphite'}`}>{pending.length}</span>}
        </h2>
        <p className="text-xs text-muted">
          {counts.retard > 0 && <span className="mr-3 font-medium text-red-700">{counts.retard} en retard</span>}
          {counts.aujourdhui > 0 && <span className="mr-3 font-medium text-accent-ink">{counts.aujourdhui} aujourd&apos;hui</span>}
          {counts.bientot > 0 && <span className="mr-3">{counts.bientot} cette semaine</span>}
          <Link href={prospectionHref} className={linkBtn}>
            Prospection
          </Link>
        </p>
      </div>
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      {pending.length === 0 ? (
        <p className="mt-3 text-sm text-muted">Aucun prospect à rappeler. Les rappels se créent dans Prospection quand un RDV n&apos;est pas entré mandat.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line/70">
          {shown.map((item) => {
            const urgency = callbackUrgency(item.callback_at!)
            const seller = users.get(item.seller_id)
            return (
              <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
                <span className={`inline-flex min-w-28 justify-center rounded-full border px-2 py-0.5 text-xs font-medium ${TONE[urgency]}`}>{CALLBACK_URGENCY_LABEL[urgency]}</span>
                <span className="w-36 whitespace-nowrap tabular-nums text-graphite">{formatWhen(item.callback_at!)}</span>
                <span className="font-medium">{item.prospect_name}</span>
                {item.phone && (
                  <a href={`tel:${item.phone.replace(/\s/g, '')}`} className={`whitespace-nowrap ${linkBtn}`}>
                    {item.phone}
                  </a>
                )}
                {item.vehicle && <span className="text-muted">{item.vehicle}</span>}
                {admin && <span className="text-xs text-muted">{seller?.first_name ?? '—'}</span>}
                {item.comment && (
                  <span className="max-w-xs truncate text-xs text-muted" title={item.comment}>
                    {item.comment}
                  </span>
                )}
                <button type="button" onClick={() => void done(item)} className="ml-auto rounded-full border border-line px-3 py-1 text-xs font-medium text-graphite hover:border-ink hover:text-ink">
                  Fait
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {pending.length > limit && (
        <button type="button" onClick={() => setShowAll((value) => !value)} className={`mt-2 text-xs ${linkBtn}`}>
          {showAll ? 'Réduire' : `Voir les ${pending.length - limit} autres`}
        </button>
      )}
    </section>
  )
}
