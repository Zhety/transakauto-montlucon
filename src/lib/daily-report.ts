import {
  type AgencyAppointment,
  type AgencySale,
  type AgencyUser,
  agencyUserName,
  callbackUrgency,
  computeSale,
  formatEuros,
  formatRate,
  mandateStat,
  pendingCallbacks,
  reviewStat,
  warrantyStat,
  isSeller,
} from '@/lib/agency'
import { SITE } from '@/lib/site'

/**
 * Point du jour envoyé par e-mail aux administrateurs (du lundi au samedi à
 * 9 h 45, heure de Paris) : les chiffres du mois en cours, commercial par
 * commercial, tels que le tableau de bord les calcule (`computeSale`,
 * `reviewStat`, `warrantyStat`, `mandateStat`). Aucune coordonnée de client
 * n'y figure : noms des commerciaux, véhicules et montants seulement.
 *
 * Déclenchement : deux tâches pg_cron Supabase (7 h 45 et 8 h 45 UTC) appellent
 * `GET /api/agence/rapport` ; la route n'envoie que si l'heure de Paris est 9 h,
 * ce qui absorbe le changement d'heure.
 */

export const REPORT_RECIPIENTS_KEY = 'rapport_quotidien_destinataires'
/** Objectifs du mois fixés par la direction (20/12/2026) : CA HT de l'agence et moyenne HT par vente. */
export const REVENUE_TARGET_HT = 36_000
export const SALE_AVERAGE_TARGET_HT = 1_600

/** Date et heure civiles à Paris, quel que soit le fuseau du serveur. */
export function parisClock(date = new Date()): { day: string; year: number; month: number; dayOfMonth: number; hour: number; minute: number; weekday: number } {
  const parts = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  }).formatToParts(date)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? ''
  const year = Number(get('year'))
  const month = Number(get('month'))
  const dayOfMonth = Number(get('day'))
  const weekdays: Record<string, number> = { 'dim.': 0, 'lun.': 1, 'mar.': 2, 'mer.': 3, 'jeu.': 4, 'ven.': 5, 'sam.': 6 }
  return {
    day: `${year}-${String(month).padStart(2, '0')}-${String(dayOfMonth).padStart(2, '0')}`,
    year,
    month,
    dayOfMonth,
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    weekday: weekdays[get('weekday')] ?? new Date(date).getDay(),
  }
}

/** Jour civil à Paris (AAAA-MM-JJ) d'un instant ISO. */
export function parisDay(iso: string): string {
  return parisClock(new Date(iso)).day
}

export function longDate(day: string): string {
  return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${day}T12:00:00Z`))
}

export function monthName(day: string): string {
  return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', month: 'long', year: 'numeric' }).format(new Date(`${day}T12:00:00Z`))
}

export interface SellerReport {
  id: string
  name: string
  active: boolean
  /** Ventes du mois (hors brouillons), CA HT tel que le tableau de bord le calcule, moyenne HT par vente. */
  sales: number
  revenueHt: number
  averagePerSale: number
  /** Voitures en mandat sur mytransak (mandats en stock au nom du commercial) ; null si mytransak n'a pas répondu. */
  stock: number | null
  reviews: ReturnType<typeof reviewStat>
  warranty: ReturnType<typeof warrantyStat>
  /** Suivi call center du mois. */
  callCenter: {
    rdv: number
    past: number
    upcoming: number
    mandateYes: number
    mandateNo: number
    noAnswer: number
    callbacks: number
    callbacksLate: number
  }
}

export interface DailyReport {
  day: string
  monthStart: string
  sellers: SellerReport[]
  totals: {
    sales: number
    revenueHt: number
    /** CA HT moyen par commercial actif. */
    averagePerSeller: number
    /** CA HT moyen par vente. */
    averagePerSale: number
    activeSellers: number
    mandates: ReturnType<typeof mandateStat>
    reviews: ReturnType<typeof reviewStat>
    warranty: ReturnType<typeof warrantyStat>
    rdv: number
    callbacksLate: number
  }
  /** Mandats en stock sur mytransak : total, et libellés non rapprochés d'un commercial ; null si mytransak n'a pas répondu. */
  stock: { total: number; unmatched: { label: string; count: number }[] } | null
  /**
   * Leads du tableau encore « À traiter », toutes dates confondues : combien, combien attendent
   * depuis plus de 48 h, jour du plus ancien, et répartition par commercial quand ils sont
   * attribués ; null si le tableau n'a pas été lu.
   */
  leads: { pending: number; late: number; oldest: string | null; bySeller: { name: string; count: number }[]; unassigned: number } | null
}

/** Au-delà de ce délai, un lead « À traiter » est compté en retard. */
export const LEAD_LATE_HOURS = 48

export interface DailyReportInput {
  now?: Date
  users: AgencyUser[]
  /** Ventes du mois en cours, brouillons exclus. */
  sales: AgencySale[]
  /** Rendez-vous call center dont la date tombe dans le mois en cours. */
  appointments: AgencyAppointment[]
  /** Mandats en stock mytransak par commercial (id agency_users) ; null si la lecture a échoué. */
  stock: { byUser: Map<string, number>; unmatched: Map<string, number> } | null
  /** Leads du tableau encore « À traiter » (commercial attribué ou null, date de réception) ; null si la lecture a échoué. */
  pendingLeads?: { user_id: string | null; created_at: string }[] | null
}

export function buildDailyReport({ now = new Date(), users, sales, appointments, stock, pendingLeads = null }: DailyReportInput): DailyReport {
  const clock = parisClock(now)
  const monthStart = `${clock.day.slice(0, 7)}-01`
  const nowMs = now.getTime()

  const counted = sales.filter((sale) => !sale.draft && sale.sold_at >= monthStart && sale.sold_at <= clock.day)
  const monthRdv = appointments.filter((item) => {
    const day = parisDay(item.scheduled_at)
    return day >= monthStart && day.slice(0, 7) === monthStart.slice(0, 7)
  })

  const byId = new Map(users.map((user) => [user.id, user]))
  const ids = new Set<string>()
  for (const user of users) if (user.active && isSeller(user)) ids.add(user.id)
  for (const sale of counted) ids.add(sale.seller_id)
  for (const item of monthRdv) ids.add(item.seller_id)
  for (const id of stock?.byUser.keys() ?? []) if (byId.get(id) && isSeller(byId.get(id)!)) ids.add(id)

  const sellerReport = (id: string): SellerReport => {
    const user = byId.get(id)
    const own = counted.filter((sale) => sale.seller_id === id)
    const rdvs = monthRdv.filter((item) => item.seller_id === id)
    const past = rdvs.filter((item) => new Date(item.scheduled_at).getTime() <= nowMs)
    const callbacks = pendingCallbacks(rdvs)
    const revenueHt = own.reduce((sum, sale) => sum + computeSale(sale).revenueHt, 0)
    return {
      id,
      name: user ? agencyUserName(user) : 'Compte retiré',
      active: Boolean(user?.active && isSeller(user)),
      sales: own.length,
      revenueHt,
      averagePerSale: own.length ? revenueHt / own.length : 0,
      stock: stock ? (stock.byUser.get(id) ?? 0) : null,
      reviews: reviewStat(own),
      warranty: warrantyStat(own),
      callCenter: {
        rdv: rdvs.length,
        past: past.length,
        upcoming: rdvs.length - past.length,
        mandateYes: rdvs.filter((item) => item.mandate === true).length,
        mandateNo: rdvs.filter((item) => item.mandate === false).length,
        noAnswer: past.filter((item) => item.mandate === null).length,
        callbacks: callbacks.length,
        callbacksLate: callbacks.filter((item) => callbackUrgency(item.callback_at!, now) === 'retard').length,
      },
    }
  }

  const sellers = [...ids]
    .map(sellerReport)
    .sort((a, b) => b.revenueHt - a.revenueHt || b.sales - a.sales || a.name.localeCompare(b.name))

  const leadsBySeller = new Map<string, number>()
  for (const lead of pendingLeads ?? []) if (lead.user_id) leadsBySeller.set(lead.user_id, (leadsBySeller.get(lead.user_id) ?? 0) + 1)
  const lateBefore = nowMs - LEAD_LATE_HOURS * 3_600_000
  const leads = pendingLeads
    ? {
        pending: pendingLeads.length,
        late: pendingLeads.filter((lead) => new Date(lead.created_at).getTime() < lateBefore).length,
        oldest: pendingLeads.length ? parisDay(pendingLeads.reduce((min, lead) => (lead.created_at < min ? lead.created_at : min), pendingLeads[0].created_at)) : null,
        bySeller: [...leadsBySeller.entries()]
          .map(([id, count]) => ({ name: byId.get(id) ? agencyUserName(byId.get(id)!) : 'Compte retiré', count }))
          .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
        unassigned: pendingLeads.filter((lead) => !lead.user_id).length,
      }
    : null

  const activeSellers = sellers.filter((row) => row.active).length
  const revenueHt = sellers.reduce((sum, row) => sum + row.revenueHt, 0)
  return {
    day: clock.day,
    monthStart,
    sellers,
    totals: {
      sales: counted.length,
      revenueHt,
      averagePerSeller: activeSellers ? revenueHt / activeSellers : 0,
      averagePerSale: counted.length ? revenueHt / counted.length : 0,
      activeSellers,
      mandates: mandateStat(monthRdv),
      reviews: reviewStat(counted),
      warranty: warrantyStat(counted),
      rdv: monthRdv.length,
      callbacksLate: sellers.reduce((sum, row) => sum + row.callCenter.callbacksLate, 0),
    },
    stock: stock
      ? {
          total: [...stock.byUser.values()].reduce((a, b) => a + b, 0) + [...stock.unmatched.values()].reduce((a, b) => a + b, 0),
          unmatched: [...stock.unmatched.entries()].map(([label, count]) => ({ label, count })),
        }
      : null,
    leads,
  }
}

// --- Rendu -----------------------------------------------------------------

const esc = (value: string | number): string => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const euros = (value: number) => formatEuros(value)
const plural = (count: number, word: string) => `${count} ${word}${count > 1 && !/^[A-Z]+$/.test(word) ? 's' : ''}`

/** « 3 / 8 · 38 % » ; tiret quand il n'y a rien à compter. */
function ratioText(stat: { count: number; total: number; rate: number | null }): string {
  return stat.total ? `${stat.count} / ${stat.total} · ${formatRate(stat.rate)}` : '—'
}

/** « 3 oui M · 4 non M · 4 rappels » : mandats signés, refus, rappels à faire sur les RDV call center du mois. */
function callCenterText(row: SellerReport): string {
  const c = row.callCenter
  if (!c.rdv) return '—'
  return `${c.mandateYes} oui M · ${c.mandateNo} non M · ${plural(c.callbacks, 'rappel')}`
}

const shortDate = (day: string) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long' }).format(new Date(`${day}T12:00:00Z`))

/** « 12 depuis plus de 48 h · le plus ancien date du 20 décembre · Hugo 3 · non attribués 12 » ; vide s'il n'y a rien à traiter. */
function leadsDetail(leads: NonNullable<DailyReport['leads']>): string {
  if (!leads.pending) return ''
  return [
    leads.late ? `${leads.late} depuis plus de ${LEAD_LATE_HOURS} h` : `aucun depuis plus de ${LEAD_LATE_HOURS} h`,
    leads.oldest ? `le plus ancien date du ${shortDate(leads.oldest)}` : '',
    ...(leads.bySeller.length ? [...leads.bySeller.map((item) => `${item.name} ${item.count}`), leads.unassigned ? `non attribués ${leads.unassigned}` : ''] : []),
  ]
    .filter(Boolean)
    .join(' · ')
}

function leadsText(report: DailyReport): string {
  if (!report.leads) return 'Leads à traiter : tableau non lu'
  const detail = leadsDetail(report.leads)
  return `Leads à traiter : ${report.leads.pending}${detail ? ` (${detail})` : ''}`
}

export function reportSubject(report: DailyReport): string {
  const t = report.totals
  return `Point du jour ${longDate(report.day)} · ${plural(t.sales, 'vente')} · ${euros(t.revenueHt)} HT`
}

export function reportText(report: DailyReport): string {
  const t = report.totals
  const lines: string[] = [
    `POINT DU JOUR — ${longDate(report.day)} — Agence de Montluçon`,
    `Mois en cours (${monthName(report.day)}, du 1er au ${Number(report.day.slice(8, 10))})`,
    '',
    `Agence : ${plural(t.sales, 'vente')} · CA HT ${euros(t.revenueHt)} (objectif ${euros(REVENUE_TARGET_HT)} HT) · moyenne HT par vente ${euros(t.averagePerSale)} (objectif ${euros(SALE_AVERAGE_TARGET_HT)} HT)`,
    `Avis Google ${ratioText(t.reviews)} (objectif 50 %) · Garanties ${ratioText(t.warranty)} (objectif 30 %)`,
    `Mandats en stock mytransak : ${report.stock ? plural(report.stock.total, 'voiture') : 'non lu'} · RDV call center du mois : ${t.rdv}${t.callbacksLate ? ` · rappels en retard : ${t.callbacksLate}` : ''}`,
    leadsText(report),
    '',
  ]
  for (const row of report.sellers) {
    lines.push(
      `${row.name}${row.active ? '' : ' (inactif)'}`,
      `  Ventes ${row.sales} · CA HT ${euros(row.revenueHt)} · moyenne HT par vente ${euros(row.averagePerSale)}`,
      `  Voitures en mandat : ${row.stock === null ? 'non lu' : row.stock}`,
      `  Avis Google ${ratioText(row.reviews)}${row.reviews.averageStars ? ` · ${row.reviews.averageStars.toFixed(1)} ★` : ''}`,
      `  Garanties ${ratioText(row.warranty)}`,
      `  Call center : ${callCenterText(row)}`,
      '',
    )
  }
  if (report.stock?.unmatched.length) lines.push(`Mandats sans commercial connu : ${report.stock.unmatched.map((item) => `${item.label} (${item.count})`).join(', ')}`, '')
  lines.push(`Détail : https://agence.transakautomontlucon.com`)
  return lines.join('\n')
}

export function reportHtml(report: DailyReport): string {
  const t = report.totals
  const th = 'padding:9px 10px;border-bottom:2px solid #000;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#8e949d;text-align:right;white-space:nowrap'
  const td = 'padding:9px 10px;border-bottom:1px solid #e2e7f1;font-size:14px;color:#000;text-align:right;white-space:nowrap;vertical-align:top'
  const left = 'text-align:left;white-space:normal'
  const muted = 'font-size:12px;color:#8e949d'
  const good = (ok: boolean | null) => (ok === null ? '' : ok ? 'color:#15803d' : 'color:#c40074')

  const ratioCell = (stat: { count: number; total: number; rate: number | null }, target?: number) =>
    stat.total
      ? `<span style="${target !== undefined && stat.rate !== null ? good(stat.rate >= target) : ''}">${formatRate(stat.rate)}</span><br><span style="${muted}">${stat.count} / ${stat.total}</span>`
      : '<span style="color:#8e949d">—</span>'

  const rows = report.sellers
    .map((row) => {
      const starsHint = row.reviews.averageStars ? `<br><span style="${muted}">${row.reviews.averageStars.toFixed(1)} ★</span>` : ''
      return `<tr>
        <td style="${td};${left}"><strong>${esc(row.name)}</strong>${row.active ? '' : `<br><span style="${muted}">inactif</span>`}</td>
        <td style="${td}">${row.sales}</td>
        <td style="${td}"><strong>${esc(euros(row.revenueHt))}</strong></td>
        <td style="${td}">${row.sales ? esc(euros(row.averagePerSale)) : '<span style="color:#8e949d">—</span>'}</td>
        <td style="${td}">${row.stock === null ? '<span style="color:#8e949d">non lu</span>' : row.stock}</td>
        <td style="${td}">${ratioCell(row.reviews, 0.5)}${starsHint}</td>
        <td style="${td}">${ratioCell(row.warranty, 0.3)}</td>
        <td style="${td};font-size:13px">${esc(callCenterText(row))}</td>
      </tr>`
    })
    .join('')

  const kpi = (label: string, value: string, hint?: string) => `
    <td style="padding:12px 14px;border:1px solid #e2e7f1;border-radius:10px;vertical-align:top">
      <div style="font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#8e949d">${esc(label)}</div>
      <div style="font-size:20px;font-weight:600;color:#000;margin-top:4px">${value}</div>
      ${hint ? `<div style="${muted};margin-top:2px">${hint}</div>` : ''}
    </td>`

  return `
  <div style="background:#f5f9ff;padding:24px;font-family:Segoe UI,Helvetica,Arial,sans-serif">
    <div style="max-width:900px;margin:0 auto;background:#ffffff;border:1px solid #e2e7f1;border-radius:14px;overflow:hidden">
      <div style="background:#000000;color:#ffffff;padding:22px 24px">
        <div style="font-size:21px;font-weight:700;letter-spacing:.16em;color:#ffffff;line-height:1">TRANSAK<span style="color:#ec008c;font-weight:300">AUTO</span></div>
        <div style="font-size:9px;font-weight:600;letter-spacing:.3em;color:#8e949d;margin-top:7px">MONTLU&Ccedil;ON &middot; CONSEIL-ACHAT-VENTE</div>
        <div style="font-size:19px;font-weight:600;margin-top:12px">Point du jour &middot; ${esc(longDate(report.day))}</div>
        <div style="font-size:13px;color:#b9c0cd;margin-top:4px">Mois en cours : ${esc(monthName(report.day))}, du 1er au ${esc(String(Number(report.day.slice(8, 10))))} &middot; Agence de Montluçon</div>
      </div>
      <div style="height:4px;background:#ec008c;font-size:0;line-height:0">&nbsp;</div>

      <table style="width:100%;border-collapse:separate;border-spacing:8px;margin:10px 8px 0;max-width:884px"><tr>
        ${kpi('Ventes', String(t.sales), `${t.activeSellers} commerciaux actifs`)}
        ${kpi('CA HT', `<span style="${good(t.revenueHt >= REVENUE_TARGET_HT)}">${esc(euros(t.revenueHt))}</span>`, `objectif ${esc(euros(REVENUE_TARGET_HT))} HT`)}
        ${kpi('Moyenne HT par vente', `<span style="${t.sales ? good(t.averagePerSale >= SALE_AVERAGE_TARGET_HT) : ''}">${esc(euros(t.averagePerSale))}</span>`, `objectif ${esc(euros(SALE_AVERAGE_TARGET_HT))} HT`)}
        ${kpi('Voitures en mandat', report.stock ? String(report.stock.total) : '—', report.stock ? 'mandats en stock sur mytransak' : 'mytransak non lu ce matin')}
      </tr><tr>
        ${kpi('Avis Google', `<span style="${t.reviews.rate === null ? '' : good(t.reviews.rate >= 0.5)}">${esc(formatRate(t.reviews.rate))}</span>`, `${t.reviews.count} sur ${t.reviews.total} possibles · objectif 50 %${t.reviews.averageStars ? ` · ${t.reviews.averageStars.toFixed(1)} ★` : ''}`)}
        ${kpi('Garanties', `<span style="${t.warranty.rate === null ? '' : good(t.warranty.rate >= 0.3)}">${esc(formatRate(t.warranty.rate))}</span>`, `${t.warranty.count} sur ${plural(t.warranty.total, 'vente')} · objectif 30 %`)}
        ${kpi('Call center', `${t.rdv}`, `RDV du mois · ${t.mandates.count} oui M · ${t.mandates.total - t.mandates.count} non M${t.callbacksLate ? ` · <span style="color:#c40074">${plural(t.callbacksLate, 'rappel')} en retard</span>` : ''}`)}
        ${kpi('Entrées en mandat', t.mandates.total ? esc(formatRate(t.mandates.rate)) : '—', `sur les RDV call center décidés${t.mandates.pending ? ` · ${t.mandates.pending} sans réponse` : ''}`)}
      </tr></table>

      <div style="margin:10px 16px 0;padding:12px 14px;border:1px solid ${report.leads?.late ? '#f3b6d9' : '#e2e7f1'};border-radius:10px;background:${report.leads?.late ? '#fdf2f8' : '#ffffff'}">
        <div style="font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#8e949d">Leads à traiter</div>
        <div style="margin-top:4px;font-size:14px;color:#000">
          <span style="font-size:20px;font-weight:600;${report.leads?.late ? 'color:#c40074' : ''}">${report.leads ? report.leads.pending : '—'}</span>
          <span style="color:#3d4450">&nbsp;${report.leads ? esc(leadsDetail(report.leads) || 'tout est traité') : 'tableau des leads non lu ce matin'}</span>
        </div>
        <div style="${muted};margin-top:4px"><a href="https://leads.transakautomontlucon.com" style="color:#000">Ouvrir le tableau des leads</a></div>
      </div>

      <div style="padding:14px 16px 4px">
        <table style="width:100%;border-collapse:collapse">
          <thead><tr>
            <th style="${th};${left}">Commercial</th>
            <th style="${th}">Ventes</th>
            <th style="${th}">CA HT</th>
            <th style="${th}">Moy. HT / vente</th>
            <th style="${th}">En mandat</th>
            <th style="${th}">Avis Google</th>
            <th style="${th}">Garanties</th>
            <th style="${th}">Call center</th>
          </tr></thead>
          <tbody>${rows || `<tr><td colspan="8" style="${td};${left};color:#8e949d">Aucun commercial actif.</td></tr>`}</tbody>
        </table>
      </div>

      <div style="padding:10px 16px 20px;${muted}">
        ${report.stock?.unmatched.length ? `Mandats sans commercial connu : ${esc(report.stock.unmatched.map((item) => `${item.label} (${item.count})`).join(', '))}<br>` : ''}
        <a href="https://agence.transakautomontlucon.com" style="color:#000">Ouvrir l’espace agence</a>
      </div>
    </div>
  </div>`
}
