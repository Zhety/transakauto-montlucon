'use client'

import { useMemo, useState } from 'react'
import {
  type AgencyAppointment,
  type AgencySettings,
  type AgencyUser,
  CALL_CENTER_AGENT_SHARE,
  addMonths,
  agencyUserName,
  appointmentMonth,
  callCenterCost,
  currentMonthKey,
  formatEuros,
  monthLabel,
  monthRange,
} from '@/lib/agency'
import { createBrowserSupabase } from '@/lib/supabase'
import { ErrorBanner, Kpi, Modal, Money, MonthPicker, cardCls, describeError, fieldCls, ghostBtn, labelCls, linkBtn, primaryBtn, tdCls, tdRight, thCls, thRight } from './ui'

type Draft = { seller_id: string; date: string; time: string; prospect_name: string; phone: string; vehicle: string; mandate: '' | 'oui' | 'non'; callbackDate: string; callbackTime: string; comment: string }

const pct = (value: number) => `${Math.round(value * 100)} %`
const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`
const pad = (n: number) => String(n).padStart(2, '0')

/** ISO → jour et heure locaux pour les champs du formulaire. */
function splitLocal(iso: string | null, withTime = true): { date: string; time: string } {
  if (!iso) return { date: '', time: '' }
  const d = new Date(iso)
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: withTime ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '' }
}

function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function formatWhen(iso: string): string {
  const d = new Date(iso)
  return `${d.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit' })} · ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
}

function emptyDraft(sellerId: string, date: string): Draft {
  return { seller_id: sellerId, date, time: '', prospect_name: '', phone: '', vehicle: '', mandate: '', callbackDate: '', callbackTime: '', comment: '' }
}

function fromAppointment(item: AgencyAppointment): Draft {
  const callback = splitLocal(item.callback_at)
  return {
    seller_id: item.seller_id,
    ...splitLocal(item.scheduled_at),
    prospect_name: item.prospect_name,
    phone: item.phone ?? '',
    vehicle: item.vehicle ?? '',
    mandate: item.mandate === null ? '' : item.mandate ? 'oui' : 'non',
    callbackDate: callback.date,
    callbackTime: callback.time,
    comment: item.comment ?? '',
  }
}

/** Pousse le rappel dans l'agenda de l'agence (ou l'en retire) ; renvoie le rendez-vous mis à jour. */
async function syncAgenda(id: string): Promise<{ appointment: AgencyAppointment; error: string | null; mode: string }> {
  const response = await fetch('/api/agence/prospection/agenda', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) })
  const json = (await response.json().catch(() => ({}))) as { appointment?: AgencyAppointment; error?: string | null; mode?: string }
  if (!response.ok || !json.appointment) throw new Error(json.error ?? 'Agenda injoignable.')
  return { appointment: json.appointment, error: json.error ?? null, mode: json.mode ?? 'none' }
}

/**
 * Onglet « Prospection » (commerciaux) / « Retour call center » (admins) :
 * les rendez-vous pris par le call center, mois par mois. Pour chaque RDV le
 * commercial indique si le prospect est entré mandat ; sinon il fixe une date
 * de rappel, poussée dans l'agenda Google de l'agence. Chaque RDV coûte un prix
 * HT : 40 % pour le commercial (déduit de sa facture), 60 % pour l'agence.
 */
export function ProspectionView({ user, users, initialAppointments, initialSettings }: { user: AgencyUser; users: AgencyUser[]; initialAppointments: AgencyAppointment[]; initialSettings: AgencySettings & { google_calendar_id?: string; google_service_account?: string } }) {
  const admin = user.role === 'admin'
  const current = currentMonthKey()
  const [appointments, setAppointments] = useState(initialAppointments)
  const [settings, setSettings] = useState(initialSettings)
  const [priceDraft, setPriceDraft] = useState(String(initialSettings.call_center_rdv_price_ht || ''))
  const [calendarDraft, setCalendarDraft] = useState({ id: initialSettings.google_calendar_id ?? '', account: initialSettings.google_service_account ?? '' })
  const [calendarStatus, setCalendarStatus] = useState<string | null>(null)
  const [month, setMonth] = useState(current)
  const [sellerId, setSellerId] = useState('')
  const [modal, setModal] = useState<'closed' | 'new' | AgencyAppointment>('closed')
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(user.id, today()))
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const byId = useMemo(() => new Map(users.map((item) => [item.id, item])), [users])
  const sellers = useMemo(() => users.filter((item) => item.active && item.role !== 'admin'), [users])
  const price = settings.call_center_rdv_price_ht
  const options = useMemo(() => {
    const earliest = appointments.reduce((min, item) => (appointmentMonth(item) < min ? appointmentMonth(item) : min), current)
    return monthRange(earliest, addMonths(current, 1))
  }, [appointments, current])
  const marked = useMemo(() => new Set(appointments.map(appointmentMonth)), [appointments])

  const monthItems = useMemo(
    () => appointments.filter((item) => appointmentMonth(item) === month && (!sellerId || item.seller_id === sellerId)).sort((a, b) => b.scheduled_at.localeCompare(a.scheduled_at)),
    [appointments, month, sellerId],
  )
  const signed = monthItems.filter((item) => item.mandate === true).length
  const decided = monthItems.filter((item) => item.mandate !== null).length
  const cost = callCenterCost(monthItems.length, price)

  const perSeller = useMemo(() => {
    const groups = new Map<string, AgencyAppointment[]>()
    for (const item of appointments.filter((entry) => appointmentMonth(entry) === month)) groups.set(item.seller_id, [...(groups.get(item.seller_id) ?? []), item])
    return [...groups.entries()]
      .map(([id, list]) => {
        const yes = list.filter((item) => item.mandate === true).length
        const known = list.filter((item) => item.mandate !== null).length
        return { id, name: byId.get(id) ? agencyUserName(byId.get(id)!) : 'Compte retiré', signed: yes, rate: known ? yes / known : 0, ...callCenterCost(list.length, price) }
      })
      .sort((a, b) => b.count - a.count)
  }, [appointments, month, byId, price])

  function open(item: 'new' | AgencyAppointment, mandate?: Draft['mandate']) {
    const base = item === 'new' ? emptyDraft(admin ? (sellers[0]?.id ?? user.id) : user.id, month === current ? today() : `${month}-01`) : fromAppointment(item)
    setDraft(mandate === undefined ? base : { ...base, mandate })
    setError(null)
    setModal(item)
  }

  const set = (key: keyof Draft) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setDraft((value) => ({ ...value, [key]: event.target.value }))

  function replace(saved: AgencyAppointment) {
    setAppointments((list) => (list.some((item) => item.id === saved.id) ? list.map((item) => (item.id === saved.id ? saved : item)) : [saved, ...list]))
  }

  /** Après enregistrement : l'agenda suit (rappel créé, déplacé ou retiré). */
  async function pushAgenda(saved: AgencyAppointment) {
    if (saved.mandate !== false && !saved.calendar_event_id) return
    try {
      const result = await syncAgenda(saved.id)
      replace(result.appointment)
      if (result.error) setError(`Rendez-vous enregistré, mais le rappel n'est pas dans l'agenda : ${result.error}`)
      else if (saved.mandate === false) setNotice(result.mode === 'email' ? "Rappel envoyé à l'agenda de l'agence (invitation e-mail)." : "Rappel ajouté à l'agenda Google de l'agence.")
    } catch (cause) {
      setError(`Rendez-vous enregistré, mais l'agenda n'a pas répondu : ${cause instanceof Error ? cause.message : String(cause)}`)
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!draft.prospect_name.trim()) return setError('Indiquez le nom du prospect.')
    if (!draft.date) return setError('Indiquez le jour du rendez-vous.')
    const when = new Date(`${draft.date}T${draft.time || '09:00'}`)
    if (Number.isNaN(when.getTime())) return setError('Date ou heure invalide.')
    let callbackAt: string | null = null
    if (draft.mandate === 'non') {
      if (!draft.callbackDate) return setError("Le prospect n'est pas entré mandat : indiquez la date à laquelle le rappeler.")
      const callback = new Date(`${draft.callbackDate}T${draft.callbackTime || '09:00'}`)
      if (Number.isNaN(callback.getTime())) return setError('Date de rappel invalide.')
      callbackAt = callback.toISOString()
    }
    const payload = {
      seller_id: draft.seller_id,
      scheduled_at: when.toISOString(),
      prospect_name: draft.prospect_name.trim(),
      phone: draft.phone.trim() || null,
      vehicle: draft.vehicle.trim() || null,
      mandate: draft.mandate === '' ? null : draft.mandate === 'oui',
      callback_at: callbackAt,
      comment: draft.comment.trim() || null,
    }
    setSaving(true)
    setError(null)
    setNotice(null)
    const supabase = createBrowserSupabase()
    const query = modal !== 'new' && modal !== 'closed' ? supabase.from('agency_appointments').update(payload).eq('id', modal.id) : supabase.from('agency_appointments').insert(payload)
    const { data, error: dbError } = await query.select('*').single()
    setSaving(false)
    if (dbError || !data) return setError(describeError(dbError ?? "la base n'a rien enregistré"))
    const saved = data as AgencyAppointment
    replace(saved)
    setMonth(appointmentMonth(saved))
    setModal('closed')
    void pushAgenda(saved)
  }

  /** « Oui » se coche d'un clic ; « Non » ouvre la fiche, la date de rappel est obligatoire. */
  async function markSigned(item: AgencyAppointment) {
    const value = item.mandate === true ? null : true
    const previous = appointments
    setAppointments((list) => list.map((entry) => (entry.id === item.id ? { ...entry, mandate: value, callback_at: null } : entry)))
    const { data, error: dbError } = await createBrowserSupabase().from('agency_appointments').update({ mandate: value, callback_at: null }).eq('id', item.id).select('*').single()
    if (dbError || !data) {
      setAppointments(previous)
      return setError(describeError(dbError ?? "la base n'a rien enregistré"))
    }
    void pushAgenda(data as AgencyAppointment)
  }

  async function remove(item: AgencyAppointment) {
    if (!window.confirm(`Supprimer le rendez-vous « ${item.prospect_name} » ?`)) return
    const previous = appointments
    setAppointments((list) => list.filter((entry) => entry.id !== item.id))
    const { data, error: dbError } = await createBrowserSupabase().from('agency_appointments').delete().eq('id', item.id).select('id')
    if (dbError || !data?.length) {
      setAppointments(previous)
      setError(describeError(dbError ?? "la base n'a rien supprimé"))
    }
  }

  async function saveSetting(key: string, value: string) {
    const { error: dbError } = await createBrowserSupabase().from('agency_settings').upsert({ key, value, updated_at: new Date().toISOString() })
    if (dbError) throw new Error(describeError(dbError))
  }

  async function savePrice(event: React.FormEvent) {
    event.preventDefault()
    const value = Number(priceDraft.replace(/\s/g, '').replace(',', '.'))
    if (!Number.isFinite(value) || value < 0) return setError('Prix invalide.')
    try {
      await saveSetting('call_center_rdv_price_ht', String(value))
      setSettings((current) => ({ ...current, call_center_rdv_price_ht: value }))
      setNotice(`Prix d'un RDV enregistré : ${formatEuros(value, true)} HT.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  async function saveCalendar(event: React.FormEvent) {
    event.preventDefault()
    setCalendarStatus(null)
    const account = calendarDraft.account.trim()
    if (account) {
      try {
        const parsed = JSON.parse(account) as { client_email?: string; private_key?: string }
        if (!parsed.client_email || !parsed.private_key) throw new Error('clé incomplète')
      } catch {
        return setError('La clé du compte de service doit être le fichier JSON téléchargé depuis Google Cloud (avec client_email et private_key).')
      }
    }
    try {
      await saveSetting('google_calendar_id', calendarDraft.id.trim())
      await saveSetting('google_service_account', account)
      const response = await fetch('/api/agence/prospection/agenda?action=test')
      const json = (await response.json()) as { mode: string; detail: string }
      setCalendarStatus(`${json.mode === 'google' ? '✓' : json.mode === 'email' ? '≈' : '✗'} ${json.detail}`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  const mine = (item: AgencyAppointment) => admin || item.seller_id === user.id
  const shareLabel = `${Math.round(CALL_CENTER_AGENT_SHARE * 100)} %`

  return (
    <div className="space-y-5">
      <ErrorBanner message={error} onClose={() => setError(null)} />
      {notice && (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {notice}
          <button type="button" onClick={() => setNotice(null)} className="ml-3 text-xs underline">
            fermer
          </button>
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{admin ? 'Retour call center' : 'Prospection'} · {monthLabel(month)}</h1>
          <p className="text-sm text-muted">
            Agence de Montluçon · rendez-vous pris par le call center{admin ? '' : ' pour vous'}. Chaque RDV est facturé {formatEuros(price, true)} HT : {shareLabel} pour le commercial, le reste pour l&apos;agence. Sans mandat, fixez la date de rappel : elle part dans l&apos;agenda de l&apos;agence.
          </p>
        </div>
        <button type="button" onClick={() => open('new')} className={primaryBtn}>
          + RDV
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => setMonth((key) => addMonths(key, -1))} className={`${ghostBtn} px-3`} aria-label="Mois précédent">
            ‹
          </button>
          <MonthPicker value={month} options={options} marked={marked} onChange={setMonth} />
          <button type="button" onClick={() => setMonth((key) => addMonths(key, 1))} disabled={month >= addMonths(current, 1)} className={`${ghostBtn} px-3`} aria-label="Mois suivant">
            ›
          </button>
        </div>
        {admin && (
          <select aria-label="Commercial" value={sellerId} onChange={(event) => setSellerId(event.target.value)} className="rounded-full border border-line bg-white px-3.5 py-1.5 text-sm font-medium text-ink shadow-sm focus:border-ink focus:outline-none">
            <option value="">Tous les commerciaux</option>
            {users.filter((member) => member.role !== 'admin').map((member) => (
              <option key={member.id} value={member.id}>
                {member.first_name} {member.last_name ?? ''}
              </option>
            ))}
          </select>
        )}
        {admin && (
          <form onSubmit={(event) => void savePrice(event)} className="ml-auto flex items-center gap-2 text-sm">
            <label htmlFor="rdv-price" className="text-muted">
              Prix d&apos;un RDV HT
            </label>
            <input id="rdv-price" inputMode="decimal" value={priceDraft} onChange={(event) => setPriceDraft(event.target.value)} className="w-24 rounded-full border border-line bg-white px-3 py-1.5 text-right text-sm focus:border-ink focus:outline-none" placeholder="0" />
            <button type="submit" className={ghostBtn}>
              Enregistrer
            </button>
          </form>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Rendez-vous" value={String(monthItems.length)} hint={monthLabel(month)} />
        <Kpi label="Entrés mandat" value={String(signed)} hint={decided ? `${pct(signed / decided)} des RDV renseignés` : 'à renseigner après chaque RDV'} tone={decided && signed / decided >= 0.5 ? 'good' : 'default'} />
        {admin ? (
          <>
            <Kpi label={`Part commerciaux ${shareLabel}`} value={formatEuros(cost.agent)} hint="déduite de leurs factures" />
            <Kpi label="Part agence" value={formatEuros(cost.agency)} hint="charge du mois" tone="accent" />
          </>
        ) : (
          <>
            <Kpi label="Facturation call center" value={formatEuros(cost.total)} hint={`${plural(monthItems.length, 'RDV')} × ${formatEuros(price, true)}`} />
            <Kpi label="À déduire de ma facture" value={`− ${formatEuros(cost.agent)}`} hint={`${shareLabel} de la facturation call center`} tone="accent" />
          </>
        )}
      </div>

      {admin && perSeller.length > 0 && (
        <section className={cardCls}>
          <h2 className="text-lg font-semibold tracking-tight">Par commercial</h2>
          <div className="-mx-5 mt-2 overflow-x-auto px-5">
            <table className="w-full min-w-[640px] text-[13px]">
              <thead>
                <tr className="border-b border-line">
                  <th className={thCls}>Commercial</th>
                  <th className={thRight}>RDV</th>
                  <th className={thRight}>Entrés mandat</th>
                  <th className={thRight}>Taux</th>
                  <th className={thRight}>Facturation HT</th>
                  <th className={thRight}>Part commercial</th>
                  <th className={thRight}>Part agence</th>
                </tr>
              </thead>
              <tbody>
                {perSeller.map((row) => (
                  <tr key={row.id} className="border-b border-line/70 last:border-0">
                    <td className={`${tdCls} font-medium`}>{row.name}</td>
                    <td className={tdRight}>{row.count}</td>
                    <td className={tdRight}>{row.signed}</td>
                    <td className={tdRight}>{pct(row.rate)}</td>
                    <td className={tdRight}><Money value={row.total} /></td>
                    <td className={tdRight}><Money value={row.agent} /></td>
                    <td className={`${tdRight} text-accent-ink`}><Money value={row.agency} strong /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className={cardCls}>
        <h2 className="text-lg font-semibold tracking-tight">Rendez-vous de {monthLabel(month).toLowerCase()}</h2>
        {monthItems.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Aucun rendez-vous ce mois-ci. Ajoutez-les avec « + RDV ».</p>
        ) : (
          <div className="-mx-5 mt-2 overflow-x-auto px-5">
            <table className="w-full min-w-[1000px] text-[13px]">
              <thead>
                <tr className="border-b border-line">
                  <th className={thCls}>Jour et heure</th>
                  {admin && <th className={thCls}>Commercial</th>}
                  <th className={thCls}>Nom</th>
                  <th className={thCls}>Téléphone</th>
                  <th className={thCls}>Véhicule</th>
                  <th className={thCls}>Entré mandat</th>
                  <th className={thCls}>Rappel</th>
                  <th className={thCls}>Commentaire</th>
                  <th className={thCls} />
                </tr>
              </thead>
              <tbody>
                {monthItems.map((item) => (
                  <tr key={item.id} className="border-b border-line/70 last:border-0">
                    <td className={`${tdCls} whitespace-nowrap`}>{formatWhen(item.scheduled_at)}</td>
                    {admin && <td className={`${tdCls} whitespace-nowrap`}>{byId.get(item.seller_id)?.first_name ?? '—'}</td>}
                    <td className={`${tdCls} font-medium`}>{item.prospect_name}</td>
                    <td className={`${tdCls} whitespace-nowrap`}>{item.phone ? <a href={`tel:${item.phone.replace(/\s/g, '')}`} className={linkBtn}>{item.phone}</a> : '—'}</td>
                    <td className={tdCls}>{item.vehicle ?? '—'}</td>
                    <td className={`${tdCls} whitespace-nowrap`}>
                      {mine(item) ? (
                        <span className="inline-flex overflow-hidden rounded-full border border-line text-xs">
                          <button type="button" onClick={() => void markSigned(item)} className={`px-2.5 py-1 ${item.mandate === true ? 'bg-emerald-600 text-white' : 'text-graphite hover:bg-paper'}`}>
                            Oui
                          </button>
                          <button type="button" onClick={() => open(item, 'non')} className={`px-2.5 py-1 ${item.mandate === false ? 'bg-red-600 text-white' : 'text-graphite hover:bg-paper'}`} title="Pas entré mandat : fixer la date de rappel">
                            Non
                          </button>
                        </span>
                      ) : item.mandate === null ? (
                        '—'
                      ) : item.mandate ? (
                        'Oui'
                      ) : (
                        'Non'
                      )}
                    </td>
                    <td className={`${tdCls} whitespace-nowrap`}>
                      {item.mandate === false && item.callback_at ? (
                        <span className="inline-flex items-center gap-1.5" title={item.calendar_error ?? (item.calendar_synced_at ? "Dans l'agenda de l'agence" : 'Pas encore envoyé à l’agenda')}>
                          {formatWhen(item.callback_at)}
                          <span className={`text-xs ${item.calendar_error ? 'text-red-600' : item.calendar_synced_at ? 'text-emerald-700' : 'text-muted'}`}>{item.calendar_error ? '✗ agenda' : item.calendar_synced_at ? '✓ agenda' : '… agenda'}</span>
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className={`${tdCls} max-w-64`}>
                      <span className="block truncate" title={item.comment ?? undefined}>
                        {item.comment ?? ''}
                      </span>
                    </td>
                    <td className={`${tdRight} whitespace-nowrap`}>
                      {mine(item) && (
                        <>
                          <button type="button" onClick={() => open(item)} className={linkBtn}>
                            Modifier
                          </button>
                          <button type="button" onClick={() => void remove(item)} className="ml-3 text-red-600 underline-offset-2 hover:underline">
                            Supprimer
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {admin && (
        <details className={cardCls}>
          <summary className="cursor-pointer text-lg font-semibold tracking-tight">Agenda Google de l&apos;agence</summary>
          <p className="mt-2 text-sm text-muted">
            Les rappels de prospects (pas entrés mandat) sont ajoutés à cet agenda. Deux réglages : l&apos;identifiant de l&apos;agenda (son adresse, visible dans Google Agenda → Paramètres de l&apos;agenda → « ID de l&apos;agenda ») et la clé JSON d&apos;un compte de service Google Cloud avec lequel l&apos;agenda est partagé (droit « Modifier les événements »). Sans clé, les rappels partent en invitation e-mail à l&apos;adresse de l&apos;agenda.
          </p>
          <form onSubmit={(event) => void saveCalendar(event)} className="mt-3 space-y-3">
            <div>
              <label className={labelCls} htmlFor="cal-id">
                Identifiant de l&apos;agenda
              </label>
              <input id="cal-id" value={calendarDraft.id} onChange={(event) => setCalendarDraft((value) => ({ ...value, id: event.target.value }))} className={fieldCls} placeholder="agence@gmail.com ou xxxx@group.calendar.google.com" />
            </div>
            <div>
              <label className={labelCls} htmlFor="cal-key">
                Clé JSON du compte de service (facultatif)
              </label>
              <textarea id="cal-key" value={calendarDraft.account} onChange={(event) => setCalendarDraft((value) => ({ ...value, account: event.target.value }))} className={`${fieldCls} min-h-24 font-mono text-xs`} placeholder='{"type": "service_account", "client_email": "…", "private_key": "…"}' />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className={primaryBtn}>
                Enregistrer et tester
              </button>
              {calendarStatus && <span className="text-sm text-graphite">{calendarStatus}</span>}
            </div>
          </form>
        </details>
      )}

      {modal !== 'closed' && (
        <Modal title={modal === 'new' ? 'Nouveau rendez-vous' : 'Modifier le rendez-vous'} subtitle="Rendez-vous pris par le call center" onClose={() => setModal('closed')} width="max-w-xl">
          <form onSubmit={(event) => void submit(event)} className="space-y-3">
            {admin && (
              <div>
                <label className={labelCls} htmlFor="rdv-seller">
                  Commercial
                </label>
                <select id="rdv-seller" value={draft.seller_id} onChange={set('seller_id')} className={fieldCls}>
                  {sellers.map((member) => (
                    <option key={member.id} value={member.id}>
                      {agencyUserName(member)}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelCls} htmlFor="rdv-date">
                  Jour du RDV
                </label>
                <input id="rdv-date" type="date" value={draft.date} onChange={set('date')} className={fieldCls} required />
              </div>
              <div>
                <label className={labelCls} htmlFor="rdv-time">
                  Heure
                </label>
                <input id="rdv-time" type="time" value={draft.time} onChange={set('time')} className={fieldCls} />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelCls} htmlFor="rdv-name">
                  Nom
                </label>
                <input id="rdv-name" value={draft.prospect_name} onChange={set('prospect_name')} className={fieldCls} placeholder="Nom du prospect" required />
              </div>
              <div>
                <label className={labelCls} htmlFor="rdv-phone">
                  Téléphone
                </label>
                <input id="rdv-phone" type="tel" value={draft.phone} onChange={set('phone')} className={fieldCls} placeholder="06 …" />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelCls} htmlFor="rdv-vehicle">
                  Véhicule
                </label>
                <input id="rdv-vehicle" value={draft.vehicle} onChange={set('vehicle')} className={fieldCls} placeholder="Marque et modèle" />
              </div>
              <div>
                <label className={labelCls} htmlFor="rdv-mandate">
                  Entré mandat
                </label>
                <select id="rdv-mandate" value={draft.mandate} onChange={set('mandate')} className={fieldCls}>
                  <option value="">Pas encore</option>
                  <option value="oui">Oui</option>
                  <option value="non">Non, à rappeler</option>
                </select>
              </div>
            </div>
            {draft.mandate === 'non' && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
                <p className="text-sm font-medium text-amber-900">Pas entré mandat : quand le rappeler ?</p>
                <p className="text-xs text-amber-800">Obligatoire. Le rappel est ajouté à l&apos;agenda Google de l&apos;agence.</p>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className={labelCls} htmlFor="rdv-cb-date">
                      Jour du rappel
                    </label>
                    <input id="rdv-cb-date" type="date" value={draft.callbackDate} min={today()} onChange={set('callbackDate')} className={fieldCls} required />
                  </div>
                  <div>
                    <label className={labelCls} htmlFor="rdv-cb-time">
                      Heure
                    </label>
                    <input id="rdv-cb-time" type="time" value={draft.callbackTime} onChange={set('callbackTime')} className={fieldCls} />
                  </div>
                </div>
              </div>
            )}
            <div>
              <label className={labelCls} htmlFor="rdv-comment">
                Commentaire
              </label>
              <textarea id="rdv-comment" value={draft.comment} onChange={set('comment')} className={`${fieldCls} min-h-20`} placeholder="Suite donnée, remarques…" />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setModal('closed')} className={ghostBtn}>
                Annuler
              </button>
              <button type="submit" disabled={saving} className={primaryBtn}>
                {saving ? 'Enregistrement…' : modal === 'new' ? 'Ajouter le RDV' : 'Enregistrer'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
