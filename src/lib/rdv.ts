import { z } from 'zod'
import { PHONE_RE } from './lead'

/**
 * Prise de rendez-vous en ligne pour faire estimer sa voiture à l'agence.
 * Règles des créneaux (côté serveur comme côté page) : du lundi au samedi,
 * aux heures d'ouverture, hors jours fériés, à l'heure de Paris.
 */
export const RDV = {
  /** Durée d'un rendez-vous d'estimation, en minutes ; c'est aussi le pas des créneaux. */
  durationMin: 30,
  /** Premier créneau de la journée (heure d'ouverture). */
  firstStart: '10:00',
  /** Dernier créneau : le rendez-vous se termine à la fermeture (19h). */
  lastStart: '18:30',
  /** Jours proposés à partir d'aujourd'hui. */
  horizonDays: 14,
  /** Délai minimal entre la réservation et le rendez-vous, pour que l'agence le voie arriver. */
  noticeMin: 120,
} as const

const PARIS = 'Europe/Paris'

type Parts = { year: number; month: number; day: number; hour: number; minute: number }

const partsFormat = new Intl.DateTimeFormat('en-GB', { timeZone: PARIS, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })

/** Date et heure de Paris d'un instant. */
function parisParts(at: Date): Parts {
  const map = Object.fromEntries(partsFormat.formatToParts(at).map((part) => [part.type, part.value]))
  return { year: Number(map.year), month: Number(map.month), day: Number(map.day), hour: Number(map.hour), minute: Number(map.minute) }
}

const pad = (value: number) => String(value).padStart(2, '0')
const dayKey = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`

/** Instant UTC d'un jour `AAAA-MM-JJ` et d'une heure `HH:MM` de Paris (heure d'été et d'hiver comprises). */
export function parisToUtc(day: string, time: string): Date {
  const [year, month, date] = day.split('-').map(Number)
  const [hour, minute] = time.split(':').map(Number)
  const guess = Date.UTC(year, month - 1, date, hour, minute)
  const local = parisParts(new Date(guess))
  const offset = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute) - guess
  return new Date(guess - offset)
}

/** Dimanche de Pâques (calcul de Meeus), pour les fériés mobiles. */
function easter(year: number): Date {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(Date.UTC(year, month - 1, day))
}

/** Jours fériés français de l'année, au format `AAAA-MM-JJ`. */
export function holidays(year: number): Set<string> {
  const fixed = ['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25'].map((key) => `${year}-${key}`)
  const sunday = easter(year).getTime()
  const moving = [1, 39, 50].map((offset) => new Date(sunday + offset * 86_400_000).toISOString().slice(0, 10))
  return new Set([...fixed, ...moving])
}

export type RdvSlot = { time: string; iso: string }
export type RdvDay = { day: string; slots: RdvSlot[] }

/** Heures de début d'une journée, de l'ouverture au dernier créneau. */
function dayTimes(): string[] {
  const toMin = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
  const times: string[] = []
  for (let minute = toMin(RDV.firstStart); minute <= toMin(RDV.lastStart); minute += RDV.durationMin) times.push(`${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`)
  return times
}

/** Tous les créneaux ouverts à partir de maintenant, sans tenir compte de ceux déjà pris. */
export function openSlots(now: Date = new Date()): RdvDay[] {
  const today = parisParts(now)
  const earliest = now.getTime() + RDV.noticeMin * 60_000
  const days: RdvDay[] = []
  for (let offset = 0; offset < RDV.horizonDays; offset += 1) {
    // Midi UTC : le jour civil ne bascule jamais, quel que soit le décalage de Paris.
    const date = new Date(Date.UTC(today.year, today.month - 1, today.day + offset, 12))
    const key = dayKey(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
    if (date.getUTCDay() === 0 || holidays(date.getUTCFullYear()).has(key)) continue
    const slots = dayTimes()
      .map((time) => ({ time, iso: parisToUtc(key, time).toISOString() }))
      .filter((slot) => new Date(slot.iso).getTime() >= earliest)
    if (slots.length) days.push({ day: key, slots })
  }
  return days
}

const noon = (day: string) => new Date(`${day}T12:00:00Z`)

/** « lun. 28 déc. » */
export function shortDayLabel(day: string): { weekday: string; date: string } {
  return {
    weekday: new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'short' }).format(noon(day)).replace('.', ''),
    date: new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(noon(day)),
  }
}

/** « 10h30 » */
export const timeLabel = (time: string) => time.replace(':', 'h')

/** « lundi 28 décembre à 10h30 » */
export function slotLabel(day: string, time: string): string {
  return `${new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(noon(day))} à ${timeLabel(time)}`
}

/** Jour et heure de Paris d'un instant enregistré. */
export function slotOf(iso: string): { day: string; time: string } {
  const parts = parisParts(new Date(iso))
  return { day: dayKey(parts.year, parts.month, parts.day), time: `${pad(parts.hour)}:${pad(parts.minute)}` }
}

export const rdvSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide'),
  time: z.string().regex(/^\d{2}:\d{2}$/, 'Heure invalide'),
  vehicle: z.string().trim().min(2, 'Indiquez votre voiture').max(120),
  firstName: z.string().trim().min(2, 'Prénom trop court').max(60),
  lastName: z.string().trim().min(2, 'Nom trop court').max(60),
  email: z.string().trim().email('Email invalide').max(160),
  phone: z.string().trim().regex(PHONE_RE, 'Numéro de téléphone français invalide'),
  consent: z.literal(true, { errorMap: () => ({ message: 'Merci de cocher la case de consentement' }) }),
  source: z.string().trim().max(200).optional(),
  utm: z.record(z.string().max(200)).optional(),
  /** Champ leurre : seuls les robots le remplissent. */
  website: z.string().max(500).optional(),
})

export type RdvInput = z.infer<typeof rdvSchema>

/** Un rendez-vous enregistré, tel que les e-mails et l'agenda le reçoivent. */
export type RdvBooking = RdvInput & { startsAt: string; endsAt: string }
