import type { SiteSource } from './site-events'

/**
 * Mesure d'audience du site et des annonces (migration 043) : types et
 * périodes, partagés navigateur/serveur. L'enregistrement et la synthèse sont
 * dans site-visits-server.ts.
 */
export const VISIT_PERIODS = [
  { key: 'jour', label: "Aujourd'hui" },
  { key: 'hier', label: 'Hier' },
  { key: '7j', label: '7 jours' },
  { key: '30j', label: '30 jours' },
] as const
export type VisitPeriod = (typeof VISIT_PERIODS)[number]['key']

export type VisitSite = 'site' | 'annonces'
export type VisitDevice = 'mobile' | 'tablette' | 'ordinateur'

export const DEVICE_LABEL: Record<VisitDevice, string> = { mobile: 'Téléphone', tablette: 'Tablette', ordinateur: 'Ordinateur' }

export interface VisitPage {
  at: string
  site: VisitSite
  path: string
}

export interface VisitStats {
  totals: { visitors: number; views: number; mobile: number }
  days: { day: string; visitors: number; views: number }[]
  pages: { site: VisitSite; path: string; views: number; visitors: number }[]
  entries: { site: VisitSite; path: string; visitors: number }[]
  sources: { source: SiteSource; visitors: number }[]
  devices: { device: VisitDevice; visitors: number }[]
  cities: { city: string; country: string | null; visitors: number }[]
  recent: {
    visitor: string
    firstAt: string
    lastAt: string
    views: number
    source: SiteSource
    device: VisitDevice
    city: string | null
    country: string | null
    pages: VisitPage[]
  }[]
  /** Première visite jamais mesurée, pour dire depuis quand la mesure existe. */
  firstAt: string | null
}

/** Nom lisible d'une page : « Accueil », « Annonces », sinon le chemin. */
export function pageLabel(site: VisitSite, path: string): string {
  if (path === '/' || path === '') return site === 'annonces' ? 'Annonces · liste des véhicules' : "Page d'accueil"
  return site === 'annonces' ? `Annonces · ${path}` : path
}
