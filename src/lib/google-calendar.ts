/**
 * Agenda Google de l'agence, pour la prise de rendez-vous en ligne : lecture
 * des plages occupées et inscription du rendez-vous. Branché par deux réglages
 * du serveur : `GOOGLE_CALENDAR_ID` (l'adresse de l'agenda) et
 * `GOOGLE_SERVICE_ACCOUNT_JSON` (la clé du compte de service avec lequel
 * l'agenda est partagé, « Apporter des modifications aux événements »).
 * Sans eux, rien n'est appelé : le rendez-vous part par e-mail avec un lien
 * « Ajouter à Google Agenda ». Module serveur uniquement (clé privée).
 */
import { createSign } from 'node:crypto'

type ServiceAccount = { client_email: string; private_key: string }

const calendarId = process.env.GOOGLE_CALENDAR_ID?.trim() || null

function readAccount(): ServiceAccount | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim()
  if (!raw) return null
  try {
    // La clé est acceptée telle quelle ou encodée en base64 (plus sûr dans un réglage d'une ligne).
    const parsed = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8')) as Partial<ServiceAccount>
    return parsed.client_email && parsed.private_key ? { client_email: parsed.client_email, private_key: parsed.private_key } : null
  } catch {
    return null
  }
}

const account = readAccount()

export const isCalendarConnected = Boolean(calendarId && account)

const b64url = (input: Buffer | string) => Buffer.from(input).toString('base64url')
const TIMEOUT_MS = 6000
/** Identifiant de la couleur jaune des événements Google Agenda. */
const EVENT_COLOR_YELLOW = '5'

let cached: { token: string; expires: number } | null = null

/** Jeton d'accès du compte de service (JWT RS256 échangé auprès de Google), gardé le temps de sa validité. */
async function accessToken(): Promise<string> {
  if (cached && cached.expires > Date.now() + 60_000) return cached.token
  const now = Math.floor(Date.now() / 1000)
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({ iss: account!.client_email, scope: 'https://www.googleapis.com/auth/calendar', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }))}`
  const signature = b64url(createSign('RSA-SHA256').update(unsigned).sign(account!.private_key))
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const json = (await response.json()) as { access_token?: string; expires_in?: number; error?: string; error_description?: string }
  if (!response.ok || !json.access_token) throw new Error(`Google refuse le compte de service : ${json.error_description ?? json.error ?? response.status}`)
  cached = { token: json.access_token, expires: Date.now() + (json.expires_in ?? 3600) * 1000 }
  return cached.token
}

async function calendarApi(method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(`https://www.googleapis.com/calendar/v3/${path}`, {
    method,
    headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (response.status === 204) return {}
  const json = (await response.json().catch(() => ({}))) as { error?: { message?: string } }
  if (!response.ok) throw new Error(`Google Agenda : ${json.error?.message ?? response.status}`)
  return json as Record<string, unknown>
}

/** Plages occupées de l'agenda entre deux instants, en millisecondes. Lève si l'agenda n'est pas lisible. */
export async function calendarBusy(from: Date, to: Date): Promise<Array<[number, number]>> {
  const json = (await calendarApi('POST', 'freeBusy', { timeMin: from.toISOString(), timeMax: to.toISOString(), timeZone: 'Europe/Paris', items: [{ id: calendarId }] })) as {
    calendars?: Record<string, { busy?: Array<{ start: string; end: string }>; errors?: Array<{ reason?: string }> }>
  }
  const entry = json.calendars?.[calendarId!]
  if (!entry || entry.errors?.length) throw new Error(`Google Agenda : agenda illisible (${entry?.errors?.[0]?.reason ?? 'réponse vide'})`)
  return (entry.busy ?? []).map((range) => [new Date(range.start).getTime(), new Date(range.end).getTime()])
}

export type CalendarEvent = { summary: string; description: string; location: string; startsAt: string; endsAt: string }

/** Inscrit un événement dans l'agenda et renvoie son identifiant. */
export async function createCalendarEvent(event: CalendarEvent): Promise<string> {
  const created = await calendarApi('POST', `calendars/${encodeURIComponent(calendarId!)}/events`, {
    summary: event.summary,
    description: event.description,
    location: event.location,
    start: { dateTime: event.startsAt, timeZone: 'Europe/Paris' },
    end: { dateTime: event.endsAt, timeZone: 'Europe/Paris' },
    // Les rendez-vous pris sur le site se repèrent d'un coup d'œil : jaune (« Banane » dans Google Agenda).
    colorId: EVENT_COLOR_YELLOW,
    reminders: { useDefault: true },
  })
  return String(created.id)
}

/** Nom de l'agenda si le branchement fonctionne : sert au contrôle après configuration. */
export async function calendarName(): Promise<string> {
  const calendar = await calendarApi('GET', `calendars/${encodeURIComponent(calendarId!)}`)
  return String(calendar.summary ?? calendarId)
}

const compact = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')

/** Lien « Ajouter à Google Agenda » : ouvre l'événement prérempli dans l'agenda de la personne connectée. */
export function calendarTemplateUrl(event: CalendarEvent): string {
  const params = new URLSearchParams({ action: 'TEMPLATE', text: event.summary, dates: `${compact(event.startsAt)}/${compact(event.endsAt)}`, details: event.description, location: event.location, ctz: 'Europe/Paris' })
  return `https://calendar.google.com/calendar/render?${params.toString()}`
}
