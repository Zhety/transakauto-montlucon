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

/** Veille d'un jour AAAA-MM-JJ. */
export function previousDay(day: string): string {
  const date = new Date(`${day}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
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
  /** Ventes du mois (hors brouillons), CA HT tel que le tableau de bord le calcule. */
  sales: number
  revenueHt: number
  /** Entrées en mandat sur les RDV call center du mois : mandats / RDV avec réponse, + sans réponse. */
  mandates: ReturnType<typeof mandateStat>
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
  /** Ventes de la veille (véhicule). */
  yesterday: string[]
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
    yesterday: number
  }
  /** Véhicules en ligne sur le site des annonces (stock sous mandat de l'agence, non attribué par commercial). */
  stockCount: number
}

export interface DailyReportInput {
  now?: Date
  users: AgencyUser[]
  /** Ventes du mois en cours, brouillons exclus. */
  sales: AgencySale[]
  /** Rendez-vous call center dont la date tombe dans le mois en cours. */
  appointments: AgencyAppointment[]
  stockCount: number
}

export function buildDailyReport({ now = new Date(), users, sales, appointments, stockCount }: DailyReportInput): DailyReport {
  const clock = parisClock(now)
  const monthStart = `${clock.day.slice(0, 7)}-01`
  const yesterday = previousDay(clock.day)
  const nowMs = now.getTime()

  const counted = sales.filter((sale) => !sale.draft && sale.sold_at >= monthStart && sale.sold_at <= clock.day)
  const monthRdv = appointments.filter((item) => {
    const day = parisDay(item.scheduled_at)
    return day >= monthStart && day.slice(0, 7) === monthStart.slice(0, 7)
  })

  const byId = new Map(users.map((user) => [user.id, user]))
  const ids = new Set<string>()
  for (const user of users) if (user.active && user.role === 'commercial') ids.add(user.id)
  for (const sale of counted) ids.add(sale.seller_id)
  for (const item of monthRdv) ids.add(item.seller_id)

  const sellerReport = (id: string): SellerReport => {
    const user = byId.get(id)
    const own = counted.filter((sale) => sale.seller_id === id)
    const rdvs = monthRdv.filter((item) => item.seller_id === id)
    const past = rdvs.filter((item) => new Date(item.scheduled_at).getTime() <= nowMs)
    const callbacks = pendingCallbacks(rdvs)
    return {
      id,
      name: user ? agencyUserName(user) : 'Compte retiré',
      active: Boolean(user?.active && user.role === 'commercial'),
      sales: own.length,
      revenueHt: own.reduce((sum, sale) => sum + computeSale(sale).revenueHt, 0),
      mandates: mandateStat(rdvs),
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
      // Véhicule sans la suite du titre réseau (« - DISTRIBUTION / VIDANGE À JOUR »).
      yesterday: own.filter((sale) => sale.sold_at === yesterday).map((sale) => sale.vehicle.split(/\s[-–]\s/)[0].trim()),
    }
  }

  const sellers = [...ids]
    .map(sellerReport)
    .sort((a, b) => b.revenueHt - a.revenueHt || b.sales - a.sales || a.name.localeCompare(b.name))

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
      yesterday: sellers.reduce((sum, row) => sum + row.yesterday.length, 0),
    },
    stockCount,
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

function callCenterText(row: SellerReport): string {
  const c = row.callCenter
  if (!c.rdv) return 'aucun RDV'
  const parts = [`${plural(c.rdv, 'RDV')}`]
  if (c.upcoming) parts.push(`${c.upcoming} à venir`)
  parts.push(`mandat oui ${c.mandateYes} · non ${c.mandateNo}`)
  if (c.noAnswer) parts.push(`${c.noAnswer} sans réponse`)
  if (c.callbacks) parts.push(`${plural(c.callbacks, 'rappel')} à faire${c.callbacksLate ? ` dont ${c.callbacksLate} en retard` : ''}`)
  return parts.join(' · ')
}

export function reportSubject(report: DailyReport): string {
  const t = report.totals
  return `Point du jour ${longDate(report.day)} · ${plural(t.sales, 'vente')} · ${euros(t.revenueHt)} HT`
}

export function reportText(report: DailyReport): string {
  const t = report.totals
  const lines: string[] = [
    `POINT DU JOUR — ${longDate(report.day)} — Agence de Montluçon`,
    `Mois en cours (${monthName(report.day)}, du 1er au ${report.day.slice(8, 10)})`,
    '',
    `Agence : ${plural(t.sales, 'vente')} · CA HT ${euros(t.revenueHt)} · moyenne par commercial ${euros(t.averagePerSeller)} · par vente ${euros(t.averagePerSale)}`,
    `Avis Google ${ratioText(t.reviews)} (objectif ${formatRate(0.5)}) · Garanties ${ratioText(t.warranty)} (objectif ${formatRate(0.3)}) · Entrées en mandat ${ratioText(t.mandates)}${t.mandates.pending ? ` (+${t.mandates.pending} sans réponse)` : ''}`,
    `Stock en ligne : ${plural(report.stockCount, 'véhicule')} · RDV call center du mois : ${t.rdv}${t.callbacksLate ? ` · rappels en retard : ${t.callbacksLate}` : ''}`,
    `Hier : ${plural(t.yesterday, 'vente')}`,
    '',
  ]
  for (const row of report.sellers) {
    lines.push(
      `${row.name}${row.active ? '' : ' (inactif)'}`,
      `  Ventes ${row.sales} · CA HT ${euros(row.revenueHt)}`,
      `  Entrées en mandat ${ratioText(row.mandates)}${row.mandates.pending ? ` (+${row.mandates.pending} sans réponse)` : ''}`,
      `  Avis Google ${ratioText(row.reviews)}${row.reviews.averageStars ? ` · ${row.reviews.averageStars.toFixed(1)} ★` : ''}`,
      `  Garanties ${ratioText(row.warranty)}`,
      `  Call center : ${callCenterText(row)}`,
    )
    if (row.yesterday.length) lines.push(`  Hier : ${row.yesterday.join(', ')}`)
    lines.push('')
  }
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
      const c = row.callCenter
      const mandateHint = row.mandates.pending ? `<br><span style="${muted}">+${row.mandates.pending} sans réponse</span>` : ''
      const starsHint = row.reviews.averageStars ? `<br><span style="${muted}">${row.reviews.averageStars.toFixed(1)} ★</span>` : ''
      return `<tr>
        <td style="${td};${left}"><strong>${esc(row.name)}</strong>${row.active ? '' : `<br><span style="${muted}">inactif</span>`}${row.yesterday.length ? `<br><span style="${muted}">Hier : ${esc(row.yesterday.join(', '))}</span>` : ''}</td>
        <td style="${td}">${row.sales}</td>
        <td style="${td}"><strong>${esc(euros(row.revenueHt))}</strong></td>
        <td style="${td}">${c.rdv ? `${row.mandates.count}<br><span style="${muted}">sur ${row.mandates.total} RDV décidés</span>${mandateHint}` : '<span style="color:#8e949d">—</span>'}</td>
        <td style="${td}">${ratioCell(row.reviews, 0.5)}${starsHint}</td>
        <td style="${td}">${ratioCell(row.warranty, 0.3)}</td>
        <td style="${td};${left};font-size:13px">${esc(callCenterText(row))}</td>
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
        ${kpi('Ventes', String(t.sales), `hier : ${plural(t.yesterday, 'vente')}`)}
        ${kpi('CA HT', esc(euros(t.revenueHt)), `moyenne par commercial ${esc(euros(t.averagePerSeller))} · par vente ${esc(euros(t.averagePerSale))}`)}
        ${kpi('Avis Google', `<span style="${t.reviews.rate === null ? '' : good(t.reviews.rate >= 0.5)}">${esc(formatRate(t.reviews.rate))}</span>`, `${t.reviews.count} sur ${t.reviews.total} possibles · objectif 50 %${t.reviews.averageStars ? ` · ${t.reviews.averageStars.toFixed(1)} ★` : ''}`)}
        ${kpi('Garanties', `<span style="${t.warranty.rate === null ? '' : good(t.warranty.rate >= 0.3)}">${esc(formatRate(t.warranty.rate))}</span>`, `${t.warranty.count} sur ${plural(t.warranty.total, 'vente')} · objectif 30 %`)}
      </tr><tr>
        ${kpi('Entrées en mandat', t.mandates.total ? `${t.mandates.count}` : '—', `${t.mandates.total ? `sur ${t.mandates.total} RDV call center décidés · ${esc(formatRate(t.mandates.rate))}` : 'aucun RDV décidé ce mois'}${t.mandates.pending ? ` · ${t.mandates.pending} sans réponse` : ''}`)}
        ${kpi('Stock en ligne', String(report.stockCount), 'véhicules sous mandat de l’agence sur le site des annonces')}
        ${kpi('Call center', `${t.rdv}`, `RDV du mois${t.callbacksLate ? ` · <span style="color:#c40074">${plural(t.callbacksLate, 'rappel')} en retard</span>` : ' · aucun rappel en retard'}`)}
        ${kpi('Commerciaux', String(t.activeSellers), 'actifs ce mois')}
      </tr></table>

      <div style="padding:14px 16px 4px">
        <table style="width:100%;border-collapse:collapse">
          <thead><tr>
            <th style="${th};${left}">Commercial</th>
            <th style="${th}">Ventes</th>
            <th style="${th}">CA HT</th>
            <th style="${th}">Mandats</th>
            <th style="${th}">Avis Google</th>
            <th style="${th}">Garanties</th>
            <th style="${th};${left}">Call center</th>
          </tr></thead>
          <tbody>${rows || `<tr><td colspan="7" style="${td};${left};color:#8e949d">Aucun commercial actif.</td></tr>`}</tbody>
        </table>
      </div>

      <div style="padding:14px 16px 20px;${muted};line-height:1.6">
        CA HT = intermédiation HT + mise à la route HT + marge garantie, ventes validées du mois (brouillons exclus), attribuées au commercial qui a saisi la vente.
        Mandats = entrées en mandat déclarées sur les rendez-vous call center du mois (le stock n'est pas attribué par commercial).
        Avis Google : deux possibles par vente. Garanties : ventes avec extension de garantie.
        <br><a href="https://agence.transakautomontlucon.com" style="color:#000">Ouvrir l’espace agence</a> &middot; ${esc(SITE.name)}
      </div>
    </div>
  </div>`
}
