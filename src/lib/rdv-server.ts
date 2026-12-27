/**
 * Prise de rendez-vous en ligne, côté serveur : créneaux encore libres et
 * enregistrement d'un rendez-vous (base, tableau des leads, agenda Google,
 * e-mails). Module serveur uniquement.
 */
import { calendarBusy, calendarTemplateUrl, createCalendarEvent, isCalendarConnected, type CalendarEvent } from './google-calendar'
import { sendAppointmentEmails } from './mail'
import { RDV, openSlots, parisToUtc, slotLabel, type RdvBooking, type RdvDay, type RdvInput } from './rdv'
import { SITE } from './site'
import { canWriteLeads, createAdminSupabase } from './supabase'

type Range = [number, number]

/** Sans base configurée (poste de développement), les rendez-vous restent en mémoire : l'e-mail reste le canal qui compte. */
const memory: Range[] = []

const slotMs = RDV.durationMin * 60_000

/** Rendez-vous déjà pris sur le site entre deux instants. */
async function bookedRanges(from: Date, to: Date): Promise<Range[]> {
  if (!canWriteLeads) return memory.filter(([start]) => start >= from.getTime() && start <= to.getTime())
  const { data, error } = await createAdminSupabase().from('site_appointments').select('starts_at, duration_min').eq('status', 'confirme').gte('starts_at', from.toISOString()).lte('starts_at', to.toISOString())
  if (error) throw new Error(error.message)
  return (data ?? []).map((row) => {
    const start = new Date(row.starts_at as string).getTime()
    return [start, start + (row.duration_min as number) * 60_000]
  })
}

/** Plages occupées : rendez-vous du site et, si l'agenda est branché, tout ce qui y est marqué occupé. */
async function busyRanges(from: Date, to: Date): Promise<{ ranges: Range[]; calendar: 'google' | 'aucun' | 'erreur' }> {
  const [booked, agenda] = await Promise.all([
    bookedRanges(from, to).catch((error) => {
      console.error('[rdv] lecture des rendez-vous échouée', error)
      return [] as Range[]
    }),
    isCalendarConnected
      ? calendarBusy(from, to).catch((error) => {
          console.error('[rdv] lecture de l’agenda échouée', error)
          return null
        })
      : Promise.resolve([] as Range[]),
  ])
  return { ranges: [...booked, ...(agenda ?? [])], calendar: !isCalendarConnected ? 'aucun' : agenda ? 'google' : 'erreur' }
}

const overlaps = (start: number, ranges: Range[]) => ranges.some(([from, to]) => start < to && start + slotMs > from)

/** Jours et créneaux encore libres à partir de maintenant. */
export async function availableDays(now: Date = new Date()): Promise<{ days: RdvDay[]; calendar: 'google' | 'aucun' | 'erreur' }> {
  const open = openSlots(now)
  if (!open.length) return { days: [], calendar: isCalendarConnected ? 'google' : 'aucun' }
  const first = new Date(open[0].slots[0].iso)
  const last = new Date(new Date(open.at(-1)!.slots.at(-1)!.iso).getTime() + slotMs)
  const { ranges, calendar } = await busyRanges(first, last)
  const days = open.map((day) => ({ day: day.day, slots: day.slots.filter((slot) => !overlaps(new Date(slot.iso).getTime(), ranges)) })).filter((day) => day.slots.length)
  return { days, calendar }
}

function calendarEvent(booking: RdvBooking): CalendarEvent {
  return {
    summary: `Estimation · ${booking.firstName} ${booking.lastName} · ${booking.vehicle}`,
    description: [`Rendez-vous d'estimation pris en ligne sur ${SITE.url.replace(/^https?:\/\//, '')}`, `Véhicule : ${booking.vehicle}`, `Téléphone : ${booking.phone}`, `Email : ${booking.email}`].join('\n'),
    location: `${SITE.name}, ${SITE.address.street}, ${SITE.address.postalCode} ${SITE.address.city}`,
    startsAt: booking.startsAt,
    endsAt: booking.endsAt,
  }
}

export type BookResult = { ok: true; startsAt: string; calendar: 'google' | 'email' } | { ok: false; reason: 'ferme' | 'pris' }

/**
 * Enregistre un rendez-vous : vérifie que le créneau est ouvert et libre, le
 * réserve (l'index unique de la base tranche les réservations simultanées),
 * crée la demande sur le tableau des leads, inscrit l'événement dans l'agenda
 * et envoie les e-mails. Seuls « créneau fermé » et « créneau pris » font
 * échouer : le reste est journalisé, le rendez-vous est gardé.
 */
export async function bookAppointment(input: RdvInput, now: Date = new Date()): Promise<BookResult> {
  const slot = openSlots(now).find((day) => day.day === input.day)?.slots.find((item) => item.time === input.time)
  if (!slot) return { ok: false, reason: 'ferme' }
  const start = parisToUtc(input.day, input.time)
  const end = new Date(start.getTime() + slotMs)
  const { ranges } = await busyRanges(start, end)
  if (overlaps(start.getTime(), ranges)) return { ok: false, reason: 'pris' }

  const booking: RdvBooking = { ...input, startsAt: start.toISOString(), endsAt: end.toISOString() }
  const when = slotLabel(input.day, input.time)
  let appointmentId: string | null = null

  if (canWriteLeads) {
    const admin = createAdminSupabase()
    const { data, error } = await admin
      .from('site_appointments')
      .insert({ starts_at: booking.startsAt, duration_min: RDV.durationMin, first_name: input.firstName, last_name: input.lastName, phone: input.phone, email: input.email, vehicle: input.vehicle, source: input.source ?? null, utm: input.utm ?? null })
      .select('id')
      .single()
    // 23505 : un autre visiteur vient de valider ce créneau.
    if (error?.code === '23505') return { ok: false, reason: 'pris' }
    if (error) console.error('[rdv] enregistrement en base échoué', error)
    appointmentId = (data?.id as string | undefined) ?? null

    // Le rendez-vous apparaît sur le tableau des leads, déjà en « Oui RDV ».
    const { data: lead, error: leadError } = await admin
      .from('leads')
      .insert({ intent: 'estimation', status: 'oui_rdv', first_name: input.firstName, last_name: input.lastName, email: input.email, phone: input.phone, message: `Rendez-vous pris en ligne : ${when} à l'agence. Véhicule : ${input.vehicle}`, source: input.source ?? null, utm: input.utm ?? null })
      .select('id')
      .single()
    if (leadError) console.error('[rdv] création du lead échouée', leadError)
    if (appointmentId && lead?.id) await admin.from('site_appointments').update({ lead_id: lead.id }).eq('id', appointmentId)
  } else {
    memory.push([start.getTime(), end.getTime()])
  }

  const event = calendarEvent(booking)
  let synced = false
  if (isCalendarConnected) {
    try {
      const eventId = await createCalendarEvent(event)
      synced = true
      if (appointmentId) await createAdminSupabase().from('site_appointments').update({ calendar_event_id: eventId }).eq('id', appointmentId)
    } catch (error) {
      console.error('[rdv] inscription dans l’agenda échouée', error)
      if (appointmentId) await createAdminSupabase().from('site_appointments').update({ calendar_error: error instanceof Error ? error.message.slice(0, 300) : 'inconnue' }).eq('id', appointmentId)
    }
  }

  await sendAppointmentEmails(booking, { synced, addUrl: calendarTemplateUrl(event) })
  return { ok: true, startsAt: booking.startsAt, calendar: synced ? 'google' : 'email' }
}
