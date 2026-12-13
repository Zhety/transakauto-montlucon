/**
 * Mesure anonyme du comportement des visiteurs du site annonces (voir la
 * migration 032). Ce module est partagé navigateur/serveur : constantes et
 * classement de la provenance. L'enregistrement et la synthèse sont dans
 * site-events-server.ts.
 */
export const SITE_EVENT_KINDS = ['fiche', 'photos', 'tel', 'mail', 'site', 'duree'] as const
export type SiteEventKind = (typeof SITE_EVENT_KINDS)[number]

export const SITE_SOURCES = ['pub_meta', 'pub_google', 'facebook', 'instagram', 'google', 'site', 'direct', 'autre'] as const
export type SiteSource = (typeof SITE_SOURCES)[number]

export const SOURCE_LABEL: Record<SiteSource, string> = {
  pub_meta: 'Publicité Meta',
  pub_google: 'Publicité Google',
  facebook: 'Facebook (page, publications)',
  instagram: 'Instagram',
  google: 'Recherche Google',
  site: 'Site principal',
  direct: 'Accès direct',
  autre: 'Autre site',
}

/** Provenance d'une visite d'après les paramètres d'URL et le site référent (hôte seul). */
export function classifySource(input: { utmSource?: string | null; utmMedium?: string | null; fbclid?: boolean; gclid?: boolean; referrerHost?: string | null }): SiteSource {
  const utm = (input.utmSource ?? '').toLowerCase()
  const medium = (input.utmMedium ?? '').toLowerCase()
  const paid = /cpc|paid|ads|catalogue|catalog|pub/.test(medium)
  if (utm === 'meta' || ((utm === 'facebook' || utm === 'instagram' || utm === 'fb' || utm === 'ig') && paid) || input.fbclid) return 'pub_meta'
  if ((utm === 'google' && paid) || input.gclid) return 'pub_google'
  if (utm === 'facebook' || utm === 'fb') return 'facebook'
  if (utm === 'instagram' || utm === 'ig') return 'instagram'
  if (utm === 'google') return 'google'
  const host = (input.referrerHost ?? '').toLowerCase()
  if (!host) return 'direct'
  if (/(^|\.)facebook\.com$|(^|\.)fb\.com$|(^|\.)messenger\.com$/.test(host)) return 'facebook'
  if (/(^|\.)instagram\.com$/.test(host)) return 'instagram'
  if (/(^|\.)google\.[a-z.]+$/.test(host)) return 'google'
  if (/transakautomontlucon\.com$/.test(host)) return 'site'
  return 'autre'
}
