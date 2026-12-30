import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { type AgencyAppointment, type AgencySale, type AgencyUser } from '@/lib/agency'
import { loadAgencyActivity } from '@/lib/agency-activity-server'
import { REPORT_RECIPIENTS_KEY, buildDailyReport, parisClock, reportHtml, reportSubject, reportText } from '@/lib/daily-report'
import { isSmtpConfigured, sendMail } from '@/lib/mail'
import { fetchMandateStock, mandatesBySeller } from '@/lib/mytransak-stock'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Point du jour par e-mail (voir `src/lib/daily-report.ts`).
 *
 *   GET /api/agence/rapport                    envoie si on est du lundi au samedi entre 9 h et 9 h 59 (Paris)
 *   GET /api/agence/rapport?force=1            envoie quelle que soit l'heure
 *   GET /api/agence/rapport?dry=1              renvoie le HTML sans envoyer (contrôle de la mise en page)
 *   GET /api/agence/rapport?to=a@b.fr,c@d.fr   destinataires de remplacement (essai) ; sinon réglage
 *                                              `rapport_quotidien_destinataires` de agency_settings
 *
 * Jeton : `Authorization: Bearer <RAPPORT_TOKEN>` (Vercel + Vault Supabase pour
 * les tâches pg_cron `rapport-quotidien-*`, qui appellent à 7 h 45 et 8 h 45 UTC ;
 * un seul des deux appels tombe à 9 h 45 heure de Paris selon la saison).
 */
function authorized(request: Request): boolean {
  const expected = process.env.RAPPORT_TOKEN
  const header = request.headers.get('authorization') ?? ''
  const given = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!expected || !given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

const failure = (message: string, status = 500) => NextResponse.json({ ok: false, error: message }, { status })

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function GET(request: Request) {
  if (!authorized(request)) return NextResponse.json({ ok: false, error: 'Jeton invalide' }, { status: 401 })
  if (!canWriteLeads) return failure('Supabase non configuré')

  const url = new URL(request.url)
  const force = url.searchParams.get('force') === '1'
  const dry = url.searchParams.get('dry') === '1'
  const now = new Date()
  const clock = parisClock(now)

  // Créneau : du lundi au samedi, l'heure de 9 h à Paris (les deux tâches UTC couvrent été et hiver).
  if (!force && !dry && !(clock.weekday >= 1 && clock.weekday <= 6 && clock.hour === 9)) {
    return NextResponse.json({ ok: true, skipped: 'hors créneau', paris: `${clock.day} ${clock.hour}:${String(clock.minute).padStart(2, '0')}` })
  }

  const admin = createAdminSupabase()
  const monthStart = `${clock.day.slice(0, 7)}-01`
  // RDV du mois : marge d'un jour de chaque côté, le jour civil de Paris est recalculé dans le rapport.
  const rdvFrom = new Date(`${monthStart}T00:00:00Z`)
  rdvFrom.setUTCDate(rdvFrom.getUTCDate() - 1)
  const rdvTo = new Date(`${monthStart}T00:00:00Z`)
  rdvTo.setUTCMonth(rdvTo.getUTCMonth() + 1)
  rdvTo.setUTCDate(rdvTo.getUTCDate() + 1)

  // Mandats en stock lus sur mytransak ; en cas d'échec le rapport part quand même, colonne « non lu ».
  let stockError: string | null = null
  const [users, sales, appointments, mandates, settings] = await Promise.all([
    admin.from('agency_users').select('*'),
    admin.from('agency_sales').select('*').eq('draft', false).gte('sold_at', monthStart).lte('sold_at', clock.day),
    admin.from('agency_appointments').select('*').gte('scheduled_at', rdvFrom.toISOString()).lt('scheduled_at', rdvTo.toISOString()),
    fetchMandateStock().catch((error: unknown) => {
      stockError = error instanceof Error ? error.message : String(error)
      return null
    }),
    admin.from('agency_settings').select('key, value').eq('key', REPORT_RECIPIENTS_KEY).maybeSingle(),
  ])
  const dbError = users.error ?? sales.error ?? appointments.error ?? settings.error
  if (dbError) return failure(dbError.message)

  const userList = (users.data ?? []) as AgencyUser[]
  // Leads encore « À traiter », rattachés aux commerciaux comme dans l'espace agence ; le rapport part même si la lecture échoue.
  const pendingLeads = await loadAgencyActivity(userList)
    .then((activity) => activity.leads.filter((lead) => lead.status === 'a_traiter').map((lead) => ({ user_id: lead.user_id, created_at: lead.created_at })))
    .catch(() => null)
  const report = buildDailyReport({
    now,
    users: userList,
    sales: (sales.data ?? []) as AgencySale[],
    appointments: (appointments.data ?? []) as AgencyAppointment[],
    stock: mandates ? mandatesBySeller(mandates, userList) : null,
    pendingLeads,
  })
  const html = reportHtml(report)
  if (dry) return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } })

  const configured = (settings.data as { value?: string } | null)?.value ?? ''
  const to = (url.searchParams.get('to') ?? configured)
    .split(',')
    .map((address) => address.trim())
    .filter((address) => EMAIL_RE.test(address))
  if (!to.length) return failure(`Aucun destinataire : renseigner le réglage ${REPORT_RECIPIENTS_KEY}`, 422)
  if (!isSmtpConfigured) return failure('SMTP non configuré')

  let smtp: Awaited<ReturnType<typeof sendMail>>
  try {
    smtp = await sendMail({ to, subject: reportSubject(report), text: reportText(report), html, fromLabel: 'Transakauto Montluçon — point du jour' })
  } catch (error) {
    return failure(`Envoi impossible : ${error instanceof Error ? error.message : String(error)}`)
  }
  return NextResponse.json({
    ok: true,
    sent: to.length,
    to,
    smtp,
    day: report.day,
    sales: report.totals.sales,
    revenueHt: Math.round(report.totals.revenueHt),
    stock: report.stock?.total ?? null,
    stockError,
    leadsPending: report.leads?.pending ?? null,
    sellers: report.sellers.map((row) => ({ name: row.name, sales: row.sales, revenueHt: Math.round(row.revenueHt), stock: row.stock })),
  })
}
