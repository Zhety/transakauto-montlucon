import { NextResponse } from 'next/server'
import { z } from 'zod'
import { SITE_EVENT_KINDS, SITE_SOURCES } from '@/lib/site-events'
import { recordSiteEvent } from '@/lib/site-events-server'
import { canWriteLeads } from '@/lib/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Collecte anonyme des actions des visiteurs du site annonces (fiche ouverte,
 * photos, clic téléphone ou e-mail, passage vers le site principal, temps
 * passé). Appelée par navigator.sendBeacon depuis les fiches : pas de cookie,
 * pas d'adresse IP conservée, pas d'agent utilisateur conservé.
 *
 *   POST { kind, viewId, sourceRef?, source, campaign?, device, seconds? }  → 204
 */
const schema = z.object({
  kind: z.enum(SITE_EVENT_KINDS),
  viewId: z.string().regex(/^[a-z0-9-]{8,40}$/),
  sourceRef: z.string().regex(/^[A-Z0-9-]{3,20}$/).nullish(),
  source: z.enum(SITE_SOURCES),
  campaign: z.string().max(80).nullish(),
  device: z.enum(['mobile', 'ordinateur']),
  seconds: z.number().int().min(0).max(86_400).nullish(),
})

const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|lighthouse|headless|pingdom|uptime|monitor/i

export async function POST(request: Request) {
  if (!canWriteLeads) return new NextResponse(null, { status: 204 })
  if (BOT.test(request.headers.get('user-agent') ?? '')) return new NextResponse(null, { status: 204 })
  // sendBeacon envoie un Blob text/plain : on lit le corps brut.
  const text = await request.text().catch(() => '')
  if (text.length > 2000) return new NextResponse(null, { status: 204 })
  let body: unknown = null
  try {
    body = JSON.parse(text)
  } catch {
    return new NextResponse(null, { status: 204 })
  }
  const parsed = schema.safeParse(body)
  if (!parsed.success) return new NextResponse(null, { status: 204 })
  const { kind, viewId, sourceRef, source, campaign, device, seconds } = parsed.data
  try {
    await recordSiteEvent({ kind, viewId, sourceRef: sourceRef ?? null, source, campaign: campaign?.slice(0, 80) ?? null, device, seconds: kind === 'duree' ? (seconds ?? null) : null })
  } catch {
    // Mesure d'audience : jamais d'erreur renvoyée au visiteur.
  }
  return new NextResponse(null, { status: 204 })
}
