import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

/**
 * Sous-domaines servis par le même déploiement que le site public :
 * `leads.` → /board (tableau des leads), `agence.` → /agence (ventes et pilotage),
 * `annonces.` → /annonces (voitures en vente, pages publiques).
 */
const SUBDOMAINS: { prefix: string; path: string }[] = [
  { prefix: 'leads.', path: '/board' },
  { prefix: 'agence.', path: '/agence' },
  { prefix: 'annonces.', path: '/annonces' },
]

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://transakautomontlucon.com'
/** Premiers segments propres au sous-domaine annonces (en plus des fiches, dont le slug finit par la référence VO). */
const ANNONCES_SEGMENTS = new Set(['marque', 'carrosserie', 'energie', 'boite', 'flux', 'opengraph-image'])

/**
 * Deux rôles :
 *  - servir les outils internes sur leurs sous-domaines (le site public et les
 *    outils vivent dans le même déploiement) ;
 *  - rafraîchir la session Supabase, sans quoi elle expirerait au bout d'une
 *    heure et l'agence serait déconnectée en pleine journée.
 */
export async function middleware(request: NextRequest) {
  const host = request.headers.get('host') ?? ''
  const tool = SUBDOMAINS.find((entry) => host.startsWith(entry.prefix))

  let response = NextResponse.next({ request })

  const { pathname } = request.nextUrl

  if (tool && (pathname === tool.path || pathname.startsWith(`${tool.path}/`))) {
    // Le préfixe interne n'apparaît jamais sur le sous-domaine : un ancien lien
    // ou une redirection interne est ramené au chemin propre (/, /login, …).
    const clean = request.nextUrl.clone()
    clean.pathname = pathname.slice(tool.path.length) || '/'
    return NextResponse.redirect(clean, 308)
  }

  // Sur annonces.<domaine>, un chemin à un segment qui n'est ni une fiche
  // (slug terminé par « -vo<numéro> ») ni une rubrique du sous-domaine est une
  // page du site principal (/estimation, une page ville…) : renvoi définitif
  // vers le site, décidé ici pour que le statut 308 parte quel que soit le
  // client (dans la page, Next diffuserait un 200 avec un meta refresh).
  if (tool?.prefix === 'annonces.') {
    const single = /^\/([a-z0-9-]+)$/.exec(pathname)
    if (single && !/-vo\d+$/.test(single[1]) && !ANNONCES_SEGMENTS.has(single[1])) {
      return NextResponse.redirect(new URL(`/${single[1]}`, SITE_URL), 308)
    }
  }

  // Les routes API gardent leur chemin : les outils appellent /api/* depuis
  // le sous-domaine, une réécriture les enverrait vers /board/api/... (404).
  // Même chose pour l'image de partage du site (/opengraph-image), que les pages
  // sans image propre annoncent sur leur sous-domaine : réécrite, elle rendait
  // la page « introuvable » au lieu de l'image.
  if (tool && !pathname.startsWith('/api') && pathname !== '/opengraph-image') {
    const rewritten = request.nextUrl.clone()
    rewritten.pathname = `${tool.path}${pathname === '/' ? '' : pathname}`
    response = NextResponse.rewrite(rewritten)
  }

  if (url && anonKey) {
    const supabase = createServerClient(url, anonKey, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          for (const { name, value } of list) request.cookies.set(name, value)
          for (const { name, value, options } of list) response.cookies.set(name, value, options)
        },
      },
    })

    // Indispensable : c'est cet appel qui renouvelle le jeton.
    await supabase.auth.getUser()
  }

  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg|.*\\.png$).*)'],
}
