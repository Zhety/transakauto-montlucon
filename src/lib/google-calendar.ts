/**
 * Agenda Google de l'agence : les rappels de prospects (RDV call center sans
 * mandat) y sont poussés. Deux branchements, dans l'ordre :
 *   1. un compte de service Google (clé JSON collée par un admin dans les
 *      réglages, agenda partagé avec son adresse) : création / mise à jour /
 *      suppression de l'événement par l'API Calendar ;
 *   2. à défaut, une invitation .ics envoyée par e-mail à l'adresse de l'agenda.
 * Module serveur uniquement (clé privée, SMTP).
 */
import { createSign } from 'node:crypto'
import { type AgencyAppointment, type AgencyUser, calendarIdFromInput } from './agency'
import { isSmtpConfigured, mailFromAddress, sendCalendarInvite } from './mail'
import { createAdminSupabase } from './supabase'

type ServiceAccount = { client_email: string; private_key: string }

export type CalendarConfig = { calendarId: string | null; account: ServiceAccount | null }

export async function loadCalendarConfig(): Promise<CalendarConfig> {
  const { data } = await createAdminSupabase().from('agency_settings').select('key, value').in('key', ['google_calendar_id', 'google_service_account'])
  const map = new Map((data ?? []).map((row) => [row.key as string, row.value as string]))
  let account: ServiceAccount | null = null
  const raw = map.get('google_service_account')
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<ServiceAccount>
      if (parsed.client_email && parsed.private_key) account = { client_email: parsed.client_email, private_key: parsed.private_key }
    } catch {
      account = null
    }
  }
  return { calendarId: calendarIdFromInput(map.get('google_calendar_id') ?? '') || null, account }
}

const b64url = (input: Buffer | string) => Buffer.from(input).toString('base64url')

/** Jeton d'accès du compte de service (JWT RS256 échangé auprès de Google). */
async function accessToken(account: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = b64url(JSON.stringify({ iss: account.client_email, scope: 'https://www.googleapis.com/auth/calendar.events', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }))
  const signer = createSign('RSA-SHA256')
  signer.update(`${header}.${claims}`)
  const signature = b64url(signer.sign(account.private_key))
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${header}.${claims}.${signature}` }),
  })
  const json = (await response.json()) as { access_token?: string; error?: string; error_description?: string }
  if (!response.ok || !json.access_token) throw new Error(`Google refuse le compte de service : ${json.error_description ?? json.error ?? response.status}`)
  return json.access_token
}

async function calendarApi(account: ServiceAccount, method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
  const token = await accessToken(account)
  const response = await fetch(`https://www.googleapis.com/calendar/v3/${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (response.status === 204) return {}
  const json = (await response.json().catch(() => ({}))) as { error?: { message?: string } }
  if (!response.ok) throw new Error(`Google Agenda : ${json.error?.message ?? response.status}`)
  return json as Record<string, unknown>
}

/** Vérifie la configuration : nom de l'agenda si tout va bien. */
export async function testCalendar(config: CalendarConfig): Promise<{ mode: 'google' | 'email' | 'none'; detail: string }> {
  if (!config.calendarId) return { mode: 'none', detail: "Aucun identifiant d'agenda enregistré." }
  if (config.account) {
    const calendar = await calendarApi(config.account, 'GET', `calendars/${encodeURIComponent(config.calendarId)}`)
    return { mode: 'google', detail: `Agenda « ${String(calendar.summary ?? config.calendarId)} » accessible par ${config.account.client_email}.` }
  }
  if (config.calendarId.endsWith('@group.calendar.google.com')) return { mode: 'none', detail: `« ${config.calendarId} » est un agenda secondaire : il ne reçoit pas d'invitations. Collez plutôt le lien ou l'adresse de l'agenda principal du compte Google de l'agence.` }
  if (isSmtpConfigured) return { mode: 'email', detail: `Agenda connecté : les rappels partent en invitation à ${config.calendarId} depuis ${mailFromAddress ?? 'le site'}. Dans Google Agenda → Paramètres → « Invitations à des événements », choisissez « Ajouter les invitations à mon agenda : de tout le monde » (ou ajoutez ${mailFromAddress ?? 'cette adresse'} à vos contacts).` }
  return { mode: 'none', detail: "L'envoi d'e-mails n'est pas configuré sur le site : l'agenda ne peut pas être alimenté." }
}

const pad = (n: number) => String(n).padStart(2, '0')
const icsDate = (iso: string) => {
  const d = new Date(iso)
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`
}
const icsText = (value: string) => value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, (c) => `\\${c}`)

/** Contenu de l'événement : titre, description sans fioritures, 30 minutes. */
function eventPayload(appointment: AgencyAppointment, seller: Pick<AgencyUser, 'first_name' | 'last_name'> | null) {
  const who = seller ? `${seller.first_name}${seller.last_name ? ` ${seller.last_name}` : ''}` : 'commercial'
  const start = new Date(appointment.callback_at!)
  const end = new Date(start.getTime() + 30 * 60 * 1000)
  const lines = [
    `Rappel du prospect ${appointment.prospect_name}${appointment.vehicle ? ` · ${appointment.vehicle}` : ''}`,
    appointment.phone ? `Téléphone : ${appointment.phone}` : null,
    `RDV call center du ${new Date(appointment.scheduled_at).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' })} · pas entré mandat`,
    `Commercial : ${who}`,
    appointment.comment ? `Commentaire : ${appointment.comment}` : null,
  ].filter((line): line is string => Boolean(line))
  return {
    summary: `Rappel ${appointment.prospect_name}${appointment.vehicle ? ` · ${appointment.vehicle}` : ''} (${seller?.first_name ?? 'agence'})`,
    description: lines.join('\n'),
    start: { dateTime: start.toISOString(), timeZone: 'Europe/Paris' },
    end: { dateTime: end.toISOString(), timeZone: 'Europe/Paris' },
    reminders: { useDefault: true },
    startIso: start.toISOString(),
    endIso: end.toISOString(),
  }
}

export type SyncResult = { mode: 'google' | 'email' | 'none'; eventId: string | null; error: string | null }

/**
 * Aligne l'agenda sur le rendez-vous : crée ou met à jour le rappel si « pas
 * entré mandat » avec une date, le supprime sinon. Ne lève pas : l'erreur est
 * renvoyée pour être affichée et enregistrée.
 */
export async function syncAppointment(appointment: AgencyAppointment, seller: Pick<AgencyUser, 'first_name' | 'last_name'> | null): Promise<SyncResult> {
  const config = await loadCalendarConfig()
  const wanted = appointment.mandate === false && Boolean(appointment.callback_at)
  try {
    if (config.account && config.calendarId) {
      const base = `calendars/${encodeURIComponent(config.calendarId)}/events`
      if (!wanted) {
        if (appointment.calendar_event_id) await calendarApi(config.account, 'DELETE', `${base}/${encodeURIComponent(appointment.calendar_event_id)}`).catch(() => ({}))
        return { mode: 'google', eventId: null, error: null }
      }
      const { startIso: _s, endIso: _e, ...body } = eventPayload(appointment, seller)
      void _s
      void _e
      if (appointment.calendar_event_id) {
        try {
          const updated = await calendarApi(config.account, 'PATCH', `${base}/${encodeURIComponent(appointment.calendar_event_id)}`, body)
          return { mode: 'google', eventId: String(updated.id ?? appointment.calendar_event_id), error: null }
        } catch {
          // Événement supprimé à la main dans l'agenda : on le recrée.
        }
      }
      const created = await calendarApi(config.account, 'POST', base, body)
      return { mode: 'google', eventId: String(created.id), error: null }
    }
    if (config.calendarId && !config.calendarId.endsWith('@group.calendar.google.com') && isSmtpConfigured) {
      if (!wanted) return { mode: 'email', eventId: appointment.calendar_event_id, error: null }
      const payload = eventPayload(appointment, seller)
      const uid = `rappel-${appointment.id}@agence.transakautomontlucon.com`
      const ics = [
        'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TransakAuto Montluçon//Prospection//FR', 'METHOD:REQUEST',
        'BEGIN:VEVENT', `UID:${uid}`, `SEQUENCE:${Math.floor(Date.now() / 1000) % 100000}`, `DTSTAMP:${icsDate(new Date().toISOString())}`,
        `DTSTART:${icsDate(payload.startIso)}`, `DTEND:${icsDate(payload.endIso)}`, `SUMMARY:${icsText(payload.summary)}`, `DESCRIPTION:${icsText(payload.description)}`,
        ...(mailFromAddress ? [`ORGANIZER;CN=TransakAuto Montluçon:mailto:${mailFromAddress}`] : []),
        `ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:${config.calendarId}`, 'STATUS:CONFIRMED', 'END:VEVENT', 'END:VCALENDAR',
      ].join('\r\n')
      await sendCalendarInvite({ to: config.calendarId, subject: payload.summary, text: payload.description, ics })
      return { mode: 'email', eventId: uid, error: null }
    }
    return { mode: 'none', eventId: appointment.calendar_event_id, error: "Agenda Google non connecté : un administrateur doit coller le lien de l'agenda dans « Retour call center »." }
  } catch (cause) {
    return { mode: config.account ? 'google' : 'email', eventId: appointment.calendar_event_id, error: cause instanceof Error ? cause.message : String(cause) }
  }
}
