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

type Draft = { seller_id: string; date: string; time: string; prospect_name: string; phone: string; vehicle: string; came: '' | 'oui' | 'non'; comment: string }

const pct = (value: number) => `${Math.round(value * 100)} %`
const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`

/** « 2026-12-09T14:30 » local → date et heure séparées pour le formulaire. */
function splitLocal(iso: string | null): { date: string; time: string } {
  const d = iso ? new Date(iso) : new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: iso ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '' }
}

function formatWhen(iso: string): string {
  const d = new Date(iso)
  return `${d.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit' })} · ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
}

function emptyDraft(sellerId: string): Draft {
  return { seller_id: sellerId, ...splitLocal(null), prospect_name: '', phone: '', vehicle: '', came: '', comment: '' }
}

function fromAppointment(item: AgencyAppointment): Draft {
  return { seller_id: item.seller_id, ...splitLocal(item.scheduled_at), prospect_name: item.prospect_name, phone: item.phone ?? '', vehicle: item.vehicle ?? '', came: item.came === null ? '' : item.came ? 'oui' : 'non', comment: item.comment ?? '' }
}

/**
 * Onglet « Prospection » (commerciaux) / « Retour call center » (admins) :
 * les rendez-vous pris par le call center, mois par mois, avec venu ou non.
 * Chaque RDV coûte un prix HT réglé par l'admin : 40 % pour le commercial
 * (déduit de sa facture), 60 % pour l'agence (charge du mois).
 */
export function ProspectionView({ user, users, initialAppointments, initialSettings }: { user: AgencyUser; users: AgencyUser[]; initialAppointments: AgencyAppointment[]; initialSettings: AgencySettings }) {
  const admin = user.role === 'admin'
  const current = currentMonthKey()
  const [appointments, setAppointments] = useState(initialAppointments)
  const [settings, setSettings] = useState(initialSettings)
  const [priceDraft, setPriceDraft] = useState(String(initialSettings.call_center_rdv_price_ht || ''))
  const [month, setMonth] = useState(current)
  const [sellerId, setSellerId] = useState('')
  const [modal, setModal] = useState<'closed' | 'new' | AgencyAppointment>('closed')
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(user.id))
  const [error, setError] = useState<string | null>(null)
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
  const came = monthItems.filter((item) => item.came === true).length
  const decided = monthItems.filter((item) => item.came !== null).length
  const cost = callCenterCost(monthItems.length, price)

  const perSeller = useMemo(() => {
    const groups = new Map<string, AgencyAppointment[]>()
    for (const item of appointments.filter((entry) => appointmentMonth(entry) === month)) groups.set(item.seller_id, [...(groups.get(item.seller_id) ?? []), item])
    return [...groups.entries()]
      .map(([id, list]) => {
        const seen = list.filter((item) => item.came === true).length
        const known = list.filter((item) => item.came !== null).length
        return { id, name: byId.get(id) ? agencyUserName(byId.get(id)!) : 'Compte retiré', came: seen, rate: known ? seen / known : 0, ...callCenterCost(list.length, price) }
      })
      .sort((a, b) => b.count - a.count)
  }, [appointments, month, byId, price])

  function open(item: 'new' | AgencyAppointment) {
    setDraft(item === 'new' ? { ...emptyDraft(admin ? (sellers[0]?.id ?? user.id) : user.id), date: month === current ? splitLocal(null).date : `${month}-01` } : fromAppointment(item))
    setError(null)
    setModal(item)
  }

  const set = (key: keyof Draft) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setDraft((value) => ({ ...value, [key]: event.target.value }))

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!draft.prospect_name.trim()) return setError('Indiquez le nom du prospect.')
    if (!draft.date) return setError('Indiquez le jour du rendez-vous.')
    const when = new Date(`${draft.date}T${draft.time || '09:00'}`)
    if (Number.isNaN(when.getTime())) return setError('Date ou heure invalide.')
    const payload = {
      seller_id: draft.seller_id,
      scheduled_at: when.toISOString(),
      prospect_name: draft.prospect_name.trim(),
      phone: draft.phone.trim() || null,
      vehicle: draft.vehicle.trim() || null,
      came: draft.came === '' ? null : draft.came === 'oui',
      comment: draft.comment.trim() || null,
    }
    setSaving(true)
    setError(null)
    const supabase = createBrowserSupabase()
    const query = modal !== 'new' && modal !== 'closed' ? supabase.from('agency_appointments').update(payload).eq('id', modal.id) : supabase.from('agency_appointments').insert(payload)
    const { data, error: dbError } = await query.select('*').single()
    setSaving(false)
    if (dbError || !data) return setError(describeError(dbError ?? "la base n'a rien enregistré"))
    const saved = data as AgencyAppointment
    setAppointments((list) => (list.some((item) => item.id === saved.id) ? list.map((item) => (item.id === saved.id ? saved : item)) : [saved, ...list]))
    setMonth(appointmentMonth(saved))
    setModal('closed')
  }

  /** Venu / pas venu, directement depuis la ligne. */
  async function mark(item: AgencyAppointment, value: boolean | null) {
    const previous = appointments
    setAppointments((list) => list.map((entry) => (entry.id === item.id ? { ...entry, came: value } : entry)))
    const { error: dbError } = await createBrowserSupabase().from('agency_appointments').update({ came: value }).eq('id', item.id)
    if (dbError) {
      setAppointments(previous)
      setError(describeError(dbError))
    }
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

  async function savePrice(event: React.FormEvent) {
    event.preventDefault()
    const value = Number(priceDraft.replace(/\s/g, '').replace(',', '.'))
    if (!Number.isFinite(value) || value < 0) return setError('Prix invalide.')
    const { error: dbError } = await createBrowserSupabase().from('agency_settings').upsert({ key: 'call_center_rdv_price_ht', value: String(value), updated_at: new Date().toISOString() })
    if (dbError) return setError(describeError(dbError))
    setSettings({ call_center_rdv_price_ht: value })
  }

  const mine = (item: AgencyAppointment) => admin || item.seller_id === user.id
  const shareLabel = `${Math.round(CALL_CENTER_AGENT_SHARE * 100)} %`

  return (
    <div className="space-y-5">
      <ErrorBanner message={error} onClose={() => setError(null)} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{admin ? 'Retour call center' : 'Prospection'} · {monthLabel(month)}</h1>
          <p className="text-sm text-muted">
            Agence de Montluçon · rendez-vous pris par le call center{admin ? '' : ' pour vous'}. Chaque RDV est facturé {price > 0 ? formatEuros(price, true) : '(prix à renseigner par l’agence)'} HT : {shareLabel} pour le commercial, le reste pour l&apos;agence.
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
        <Kpi label="Venus" value={String(came)} hint={decided ? `${pct(came / decided)} des RDV renseignés` : 'à renseigner après chaque RDV'} tone={decided && came / decided >= 0.5 ? 'good' : 'default'} />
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
                  <th className={thRight}>Venus</th>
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
                    <td className={tdRight}>{row.came}</td>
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
            <table className="w-full min-w-[900px] text-[13px]">
              <thead>
                <tr className="border-b border-line">
                  <th className={thCls}>Jour et heure</th>
                  {admin && <th className={thCls}>Commercial</th>}
                  <th className={thCls}>Nom</th>
                  <th className={thCls}>Téléphone</th>
                  <th className={thCls}>Véhicule</th>
                  <th className={thCls}>Venu</th>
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
                          <button type="button" onClick={() => void mark(item, item.came === true ? null : true)} className={`px-2.5 py-1 ${item.came === true ? 'bg-emerald-600 text-white' : 'text-graphite hover:bg-paper'}`}>
                            Oui
                          </button>
                          <button type="button" onClick={() => void mark(item, item.came === false ? null : false)} className={`px-2.5 py-1 ${item.came === false ? 'bg-red-600 text-white' : 'text-graphite hover:bg-paper'}`}>
                            Non
                          </button>
                        </span>
                      ) : item.came === null ? (
                        '—'
                      ) : item.came ? (
                        'Oui'
                      ) : (
                        'Non'
                      )}
                    </td>
                    <td className={`${tdCls} max-w-72`}>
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
                  Jour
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
                <label className={labelCls} htmlFor="rdv-came">
                  Venu
                </label>
                <select id="rdv-came" value={draft.came} onChange={set('came')} className={fieldCls}>
                  <option value="">Pas encore</option>
                  <option value="oui">Oui</option>
                  <option value="non">Non</option>
                </select>
              </div>
            </div>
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
