import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { AgencyAppointment } from '@/lib/agency'
import { getAgencySession } from '@/lib/agency-auth'
import { loadCalendarConfig, syncAppointment, testCalendar } from '@/lib/google-calendar'
import { createAdminSupabase } from '@/lib/supabase'

/**
 * Agenda Google des rappels de prospects.
 *   POST { id }        pousse (ou retire) le rappel du rendez-vous dans l'agenda, enregistre le résultat
 *   GET  ?action=test  (admin) vérifie la configuration de l'agenda
 */
export const runtime = 'nodejs'

const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status })

export async function GET(request: Request) {
  const session = await getAgencySession()
  if (session.status !== 'ok' || session.user.role !== 'admin') return fail('Accès refusé.', 403)
  if (new URL(request.url).searchParams.get('action') !== 'test') return fail('Action inconnue.')
  try {
    return NextResponse.json(await testCalendar(await loadCalendarConfig()))
  } catch (cause) {
    return NextResponse.json({ mode: 'none', detail: cause instanceof Error ? cause.message : String(cause) })
  }
}

export async function POST(request: Request) {
  const session = await getAgencySession()
  if (session.status !== 'ok') return fail('Accès refusé.', 403)
  const parsed = z.object({ id: z.string().uuid() }).safeParse(await request.json().catch(() => null))
  if (!parsed.success) return fail('Requête invalide.')

  const admin = createAdminSupabase()
  const { data } = await admin.from('agency_appointments').select('*').eq('id', parsed.data.id).maybeSingle()
  if (!data) return fail('Rendez-vous introuvable.', 404)
  const appointment = data as AgencyAppointment
  if (session.user.role !== 'admin' && appointment.seller_id !== session.user.id) return fail('Accès refusé.', 403)

  const { data: seller } = await admin.from('agency_users').select('first_name, last_name').eq('id', appointment.seller_id).maybeSingle()
  const result = await syncAppointment(appointment, seller)
  const patch = {
    calendar_event_id: result.eventId,
    calendar_synced_at: result.error ? appointment.calendar_synced_at : new Date().toISOString(),
    calendar_error: result.error,
  }
  const { data: saved } = await admin.from('agency_appointments').update(patch).eq('id', appointment.id).select('*').maybeSingle()
  return NextResponse.json({ ...result, appointment: saved ?? { ...appointment, ...patch } })
}
