/**
 * La section agence vit sous /agence dans l'application ; sur le sous-domaine
 * `agence.` le middleware masque ce préfixe. Même mécanique que `board-path`.
 * Ce module n'importe rien de serveur : les composants client l'utilisent aussi.
 */
export function agencyBase(host: string | null): string {
  return host?.startsWith('agence.') ? '' : '/agence'
}

export type AgencyPage = '' | 'login' | 'ventes' | 'vehicules' | 'objectifs' | 'classement' | 'prospection' | 'charges' | 'commissions' | 'equipe' | 'alertes' | 'stats' | 'pub' | 'visiteurs' | 'publications'

export function agencyHref(base: string, page: AgencyPage): string {
  const path = `${base}/${page}`.replace(/\/+$/, '')
  return path === '' ? '/' : path
}
