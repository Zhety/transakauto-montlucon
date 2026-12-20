import { NextResponse, type NextRequest } from 'next/server'
import sharp from 'sharp'

export const runtime = 'nodejs'

/**
 * Photo d'annonce convertie en JPEG : le réseau sert du WebP, qu'Instagram
 * refuse et que Facebook accepte mal. Seules les photos du réseau sont
 * servies (pas de relais ouvert). Recadrage 4:3 si la photo sort des
 * proportions admises par Instagram (4:5 à 1,91:1).
 *
 *   GET /api/annonces/photo?u=https://mytransak.transakauto.com/download/…
 */
const ALLOWED_HOSTS = new Set(['mytransak.transakauto.com'])

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get('u') ?? ''
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return NextResponse.json({ error: 'URL manquante.' }, { status: 400 })
  }
  if (url.protocol !== 'https:' || !ALLOWED_HOSTS.has(url.hostname)) return NextResponse.json({ error: 'Hôte non autorisé.' }, { status: 403 })

  const upstream = await fetch(url, { signal: AbortSignal.timeout(15_000), next: { revalidate: 86_400 } }).catch(() => null)
  if (!upstream?.ok) return NextResponse.json({ error: 'Photo indisponible.' }, { status: 502 })
  const input = Buffer.from(await upstream.arrayBuffer())

  try {
    let image = sharp(input).rotate()
    const meta = await image.metadata()
    const ratio = meta.width && meta.height ? meta.width / meta.height : 4 / 3
    if (ratio > 1.9 || ratio < 0.81) image = image.resize(1440, 1080, { fit: 'cover', position: 'attention' })
    else image = image.resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    const output = await image.jpeg({ quality: 86, mozjpeg: true }).toBuffer()
    return new NextResponse(new Uint8Array(output), {
      headers: {
        'Content-Type': 'image/jpeg',
        'Content-Length': String(output.length),
        'Cache-Control': 'public, max-age=86400, s-maxage=2592000, immutable',
        // Copie technique pour les réseaux sociaux : les photos à indexer sont celles du réseau, citées sur la fiche et dans le plan du site.
        'X-Robots-Tag': 'noindex',
      },
    })
  } catch {
    return NextResponse.json({ error: 'Conversion impossible.' }, { status: 502 })
  }
}
