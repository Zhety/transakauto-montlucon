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
}

export interface DailyReportInput {
  now?: Date
  users: AgencyUser[]
  /** Ventes du mois en cours, brouillons exclus. */
  sales: AgencySale[]
  /** Rendez-vous call center dont la date tombe dans le mois en cours. */
  appointments: AgencyAppointment[]
  /** Mandats en stock mytransak par commercial (id agency_users) ; null si la lecture a échoué. */
  stock: { byUser: Map<string, number>; unmatched: Map<string, number> } | null
}

export function buildDailyReport({ now = new Date(), users, sales, appointments, stock }: DailyReportInput): DailyReport {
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
  for (const user of users) if (user.active && user.role === 'commercial') ids.add(user.id)
  for (const sale of counted) ids.add(sale.seller_id)
  for (const item of monthRdv) ids.add(item.seller_id)
  for (const id of stock?.byUser.keys() ?? []) if (byId.get(id)?.role === 'commercial') ids.add(id)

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
      active: Boolean(user?.active && user.role === 'commercial'),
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
  const muted = 'font-size:12px;color:#8e949d'
  const good = (ok: boolean | null) => (ok === null ? '' : ok ? 'color:#15803d' : 'color:#c40074')
  const rate = (stat: { count: number; total: number; rate: number | null }, target: number) =>
    stat.total ? `<span style="${good(stat.rate !== null && stat.rate >= target)};font-weight:600">${formatRate(stat.rate)}</span> <span style="${muted}">${stat.count} / ${stat.total}</span>` : '<span style="color:#8e949d">—</span>'

  /** Tuile : libellé, valeur, précision. Deux par ligne, lisibles sur téléphone. */
  const tile = (label: string, value: string, hint: string) => `
    <td width="50%" style="padding:6px">
      <div style="border:1px solid #e2e7f1;border-radius:10px;padding:12px 14px">
        <div style="font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#8e949d">${esc(label)}</div>
        <div style="font-size:22px;font-weight:600;color:#000;margin-top:4px;line-height:1.2">${value}</div>
        <div style="${muted};margin-top:3px;line-height:1.4">${hint}</div>
      </div>
    </td>`

  const tiles = [
    tile('Ventes', String(t.sales), `${t.activeSellers} commerciaux actifs`),
    tile('CA HT', `<span style="${good(t.revenueHt >= REVENUE_TARGET_HT)}">${esc(euros(t.revenueHt))}</span>`, `objectif ${esc(euros(REVENUE_TARGET_HT))} HT`),
    tile('Moyenne HT par vente', `<span style="${t.sales ? good(t.averagePerSale >= SALE_AVERAGE_TARGET_HT) : ''}">${esc(euros(t.averagePerSale))}</span>`, `objectif ${esc(euros(SALE_AVERAGE_TARGET_HT))} HT`),
    tile('Voitures en mandat', report.stock ? String(report.stock.total) : '—', report.stock ? 'mandats en stock sur mytransak' : 'mytransak non lu ce matin'),
    tile('Avis Google', `<span style="${t.reviews.rate === null ? '' : good(t.reviews.rate >= 0.5)}">${esc(formatRate(t.reviews.rate))}</span>`, `${t.reviews.count} sur ${t.reviews.total} possibles · objectif 50 %${t.reviews.averageStars ? ` · ${t.reviews.averageStars.toFixed(1)} ★` : ''}`),
    tile('Garanties', `<span style="${t.warranty.rate === null ? '' : good(t.warranty.rate >= 0.3)}">${esc(formatRate(t.warranty.rate))}</span>`, `${t.warranty.count} sur ${plural(t.warranty.total, 'vente')} · objectif 30 %`),
    tile('Call center', String(t.rdv), `RDV du mois · ${t.mandates.count} oui M · ${t.mandates.total - t.mandates.count} non M${t.callbacksLate ? ` · <span style="color:#c40074">${plural(t.callbacksLate, 'rappel')} en retard</span>` : ''}`),
    tile('Entrées en mandat', t.mandates.total ? esc(formatRate(t.mandates.rate)) : '—', `sur les RDV call center décidés${t.mandates.pending ? ` · ${t.mandates.pending} sans réponse` : ''}`),
  ]
  const tileRows = [0, 2, 4, 6].map((i) => `<tr>${tiles[i]}${tiles[i + 1]}</tr>`).join('')

  /** Carte d'un commercial : nom, puis libellé / valeur sur deux colonnes. */
  const line = (label: string, value: string, last = false) => `
    <tr>
      <td style="padding:7px 14px;font-size:13px;color:#8e949d;${last ? '' : 'border-bottom:1px solid #eef1f6'};width:45%">${esc(label)}</td>
      <td style="padding:7px 14px;font-size:15px;color:#000;text-align:right;${last ? '' : 'border-bottom:1px solid #eef1f6'}">${value}</td>
    </tr>`
  const cards = report.sellers
    .map(
      (row) => `
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;border:1px solid #e2e7f1;border-radius:10px;margin:0 0 12px;overflow:hidden">
      <tr><td colspan="2" style="background:#000;color:#fff;padding:10px 14px;font-size:16px;font-weight:600;border-radius:10px 10px 0 0">${esc(row.name)}${row.active ? '' : ' <span style="font-weight:400;color:#b9c0cd">· inactif</span>'}</td></tr>
      ${line('Ventes', `<strong>${row.sales}</strong>`)}
      ${line('CA HT', `<strong>${esc(euros(row.revenueHt))}</strong>`)}
      ${line('Moyenne HT par vente', row.sales ? esc(euros(row.averagePerSale)) : '<span style="color:#8e949d">—</span>')}
      ${line('Voitures en mandat', row.stock === null ? '<span style="color:#8e949d">non lu</span>' : `<strong>${row.stock}</strong>`)}
      ${line('Avis Google', `${rate(row.reviews, 0.5)}${row.reviews.averageStars ? ` <span style="${muted}">· ${row.reviews.averageStars.toFixed(1)} ★</span>` : ''}`)}
      ${line('Garanties', rate(row.warranty, 0.3))}
      ${line('Call center', esc(callCenterText(row)), true)}
    </table>`,
    )
    .join('')

  return `
  <div style="background:#f5f9ff;padding:16px 8px;font-family:Segoe UI,Helvetica,Arial,sans-serif">
    <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e7f1;border-radius:14px;overflow:hidden">
      <div style="background:#000000;color:#ffffff;padding:20px 20px 18px">
        <div style="font-size:21px;font-weight:700;letter-spacing:.16em;color:#ffffff;line-height:1">TRANSAK<span style="color:#ec008c;font-weight:300">AUTO</span></div>
        <div style="font-size:9px;font-weight:600;letter-spacing:.3em;color:#8e949d;margin-top:7px">MONTLU&Ccedil;ON &middot; CONSEIL-ACHAT-VENTE</div>
        <div style="font-size:19px;font-weight:600;margin-top:14px;line-height:1.3">Point du jour &middot; ${esc(longDate(report.day))}</div>
        <div style="font-size:13px;color:#b9c0cd;margin-top:4px">${esc(monthName(report.day))}, du 1er au ${Number(report.day.slice(8, 10))} &middot; Agence de Montluçon</div>
      </div>
      <div style="height:4px;background:#ec008c;font-size:0;line-height:0">&nbsp;</div>

      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:8px"><tbody>${tileRows}</tbody></table>

      <div style="padding:14px 12px 4px">
        <div style="font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#8e949d;margin:0 2px 8px">Par commercial</div>
        ${cards || `<p style="${muted}">Aucun commercial actif.</p>`}
      </div>

      <div style="padding:6px 14px 18px;${muted}">
        ${report.stock?.unmatched.length ? `Mandats sans commercial connu : ${esc(report.stock.unmatched.map((item) => `${item.label} (${item.count})`).join(', '))}<br>` : ''}
        <a href="https://agence.transakautomontlucon.com" style="color:#000">Ouvrir l’espace agence</a>
      </div>
    </div>
  </div>`
}
