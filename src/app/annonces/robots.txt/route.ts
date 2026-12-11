import { ANNONCES_URL } from '@/lib/listings'

/**
 * robots.txt du sous-domaine annonces. La convention `robots.ts` de Next ne
 * vaut qu'à la racine de `app/`, d'où cette route explicite : le middleware
 * réécrit annonces.…/robots.txt vers /annonces/robots.txt.
 */
export function GET() {
  const noindex = process.env.NEXT_PUBLIC_NOINDEX === 'true'
  const body = noindex ? 'User-agent: *\nDisallow: /\n' : `User-agent: *\nAllow: /\n\nSitemap: ${ANNONCES_URL}/sitemap.xml\n`
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}
