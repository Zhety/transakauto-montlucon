import { NextResponse } from 'next/server'
import { z } from 'zod'
import { classifySource } from '@/lib/site-events'
import { recordVisit, visitorOfTheDay } from '@/lib/site-visits-server'
import { canWriteLeads } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Mesure d'audience : une page affichée sur le site ou sur les annonces.
 * Appelée par navigator.sendBeacon à chaque changement de page. Pas de cookie ;
 * l'adresse IP et le navigateur servent seulement à calculer l'empreinte du
 * jour (voir visitorOfTheDay) et ne sont pas conservés.
 *
 *   POST { path, ref?, us?, um?, uc?, fb?, gc?, w }  → 204
 */
const schema = z.object({
  path: z.string().min(1).max(200).regex(/^\/[^\s?#]*$/),
  ref: z.string().max(120).nullish(),
  us: z.string().max(80).nullish(),
  um: z.string().max(80).nullish(),
  uc: z.string().max(80).nullish(),
  fb: z.boolean().nullish(),
  gc: z.boolean().nullish(),
  w: z.number().int().min(0).max(20_000),
})

const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|lighthouse|headless|pingdom|uptime|monitor|curl|wget|python|axios|node-fetch/i
/** Outils internes : jamais comptés, quel que soit l'hôte. */
const INTERNAL_PATH = /^\/(agence|board|api)(\/|$)/

const done = () => new NextResponse(null, { status: 204 })

function header(request: Request, name: string): string | null {
  const value = request.headers.get(name)
  if (!value) return null
  try {
    return decodeURIComponent(value).slice(0, 80)
  } catch {
    return value.slice(0, 80)
  }
}

export async function POST(request: Request) {
  if (!canWriteLeads) return done()
  const userAgent = request.headers.get('user-agent') ?? ''
  if (!userAgent || BOT.test(userAgent)) return done()
  const host = (request.headers.get('host') ?? '').toLowerCase()
  if (host.startsWith('agence.') || host.startsWith('leads.')) return done()
  // sendBeacon envoie un Blob text/plain : on lit le corps brut.
  const text = await request.text().catch(() => '')
  if (text.length > 1500) return done()
  let body: unknown = null
  try {
    body = JSON.parse(text)
  } catch {
    return done()
  }
  const parsed = schema.safeParse(body)
  if (!parsed.success) return done()
  const { path, ref, us, um, uc, fb, gc, w } = parsed.data
  if (INTERNAL_PATH.test(path)) return done()

  const referrerHost = ref && /^[a-z0-9.-]+$/i.test(ref) ? ref.toLowerCase() : null
  const ip = (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || request.headers.get('x-real-ip') || 'inconnue'
  try {
    await recordVisit({
      visitor: visitorOfTheDay(ip, userAgent),
      site: host.startsWith('annonces.') ? 'annonces' : 'site',
      path: path.length > 1 ? path.replace(/\/+$/, '') || '/' : path,
      source: classifySource({ utmSource: us, utmMedium: um, fbclid: Boolean(fb), gclid: Boolean(gc), referrerHost }),
      referrerHost,
      campaign: uc?.slice(0, 80) ?? null,
      device: w > 0 && w < 768 ? 'mobile' : w > 0 && w < 1024 ? 'tablette' : 'ordinateur',
      country: header(request, 'x-vercel-ip-country'),
      city: header(request, 'x-vercel-ip-city'),
    })
  } catch {
    // Mesure d'audience : jamais d'erreur renvoyée au visiteur.
  }
  return done()
}
