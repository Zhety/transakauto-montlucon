import { z } from 'zod'
import { SITE } from '@/lib/site'

/**
 * Annonces de l'agence, servies sur annonces.transakautomontlucon.com.
 * Elles sont recopiées depuis la page agence du site du réseau par l'agent
 * « annonces » du Mac (dossier agent_tsk_annonces), qui envoie un instantané
 * complet à POST /api/annonces/sync : les annonces absentes de l'instantané
 * passent en `removed` (vendues ou retirées).
 */

export const ANNONCES_URL = process.env.NEXT_PUBLIC_ANNONCES_URL ?? 'https://annonces.transakautomontlucon.com'

export interface Listing {
  id: string
  source_ref: string
  source_url: string
  slug: string
  title: string
  brand: string | null
  model: string | null
  /** Prix du véhicule hors carte grise (€). */
  price: number | null
  /** Frais d'intermédiation à la charge de l'acheteur (€). */
  fees: number | null
  /** Prix total en cas d'acquisition, hors carte grise (€). */
  total_price: number | null
  mileage: number | null
  year: number | null
  first_registration: string | null
  energy: string | null
  transmission: string | null
  color: string | null
  fiscal_power: number | null
  din_power: number | null
  doors: number | null
  seats: number | null
  description: string | null
  equipment: string[]
  photos: string[]
  region: string | null
  status: 'active' | 'removed'
  first_seen_at: string
  last_seen_at: string
  removed_at: string | null
  created_at: string
  updated_at: string
}

/** Ce que l'agent envoie pour chaque annonce. */
export const listingInputSchema = z.object({
  sourceRef: z.string().regex(/^VO\d{4,12}$/),
  sourceUrl: z.string().url(),
  title: z.string().min(2).max(300),
  brand: z.string().max(60).nullable().optional(),
  model: z.string().max(80).nullable().optional(),
  price: z.number().int().nonnegative().nullable().optional(),
  fees: z.number().int().nonnegative().nullable().optional(),
  totalPrice: z.number().int().nonnegative().nullable().optional(),
  mileage: z.number().int().nonnegative().nullable().optional(),
  year: z.number().int().min(1900).max(2100).nullable().optional(),
  firstRegistration: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  energy: z.string().max(40).nullable().optional(),
  transmission: z.string().max(40).nullable().optional(),
  color: z.string().max(40).nullable().optional(),
  fiscalPower: z.number().int().nonnegative().nullable().optional(),
  dinPower: z.number().int().nonnegative().nullable().optional(),
  doors: z.number().int().min(0).max(9).nullable().optional(),
  seats: z.number().int().min(0).max(20).nullable().optional(),
  description: z.string().max(20000).nullable().optional(),
  equipment: z.array(z.string().max(300)).max(300).optional(),
  photos: z.array(z.string().url()).max(80).optional(),
  region: z.string().max(80).nullable().optional(),
  raw: z.unknown().optional(),
})

export type ListingInput = z.infer<typeof listingInputSchema>

export const syncPayloadSchema = z.object({
  listings: z.array(listingInputSchema).max(2000),
  /** Vrai quand la liste est l'inventaire complet : ce qui n'y est pas est retiré. */
  complete: z.boolean().default(true),
})

/** Slug lisible et stable : titre raccourci + référence du réseau. */
export function listingSlug(title: string, sourceRef: string): string {
  const base = title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .split('-')
    .slice(0, 8)
    .join('-')
  return `${base || 'vehicule'}-${sourceRef.toLowerCase()}`
}

export function listingPath(listing: Pick<Listing, 'slug'>): string {
  return `/${listing.slug}`
}

export function listingUrl(listing: Pick<Listing, 'slug'>): string {
  return `${ANNONCES_URL}${listingPath(listing)}`
}

const euro = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
const integer = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })

export const formatPrice = (value: number | null | undefined): string => (value == null ? 'Prix sur demande' : euro.format(value))
export const formatKm = (value: number | null | undefined): string => (value == null ? '—' : `${integer.format(value)} km`)
export const formatInt = (value: number | null | undefined): string => (value == null ? '—' : integer.format(value))

export function formatDateFr(iso: string | null | undefined): string {
  if (!iso) return '—'
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

/** Première photo (URL mytransak) ou rien. */
export const coverPhoto = (listing: Pick<Listing, 'photos'>): string | null => listing.photos[0] ?? null

/** Caractéristiques affichées sous forme de tableau sur la fiche, dans l'ordre du site du réseau. */
export function listingSpecs(listing: Listing): { label: string; value: string }[] {
  const rows: { label: string; value: string | null }[] = [
    { label: 'Kilométrage', value: listing.mileage == null ? null : formatKm(listing.mileage) },
    { label: 'Année', value: listing.year == null ? null : String(listing.year) },
    { label: 'Mise en circulation', value: listing.first_registration ? formatDateFr(listing.first_registration) : null },
    { label: 'Énergie', value: listing.energy },
    { label: 'Transmission', value: listing.transmission },
    { label: 'Couleur', value: listing.color },
    { label: 'Puissance fiscale', value: listing.fiscal_power == null ? null : `${listing.fiscal_power} CV` },
    { label: 'Puissance DIN', value: listing.din_power == null ? null : `${listing.din_power} ch` },
    { label: 'Portes', value: listing.doors == null ? null : String(listing.doors) },
    { label: 'Places', value: listing.seats == null ? null : String(listing.seats) },
  ]
  return rows.filter((row): row is { label: string; value: string } => Boolean(row.value))
}

/** Filtres de la page liste, lus dans l'URL. */
export interface ListingFilters {
  brand?: string
  energy?: string
  transmission?: string
  priceMax?: number
  order?: 'recent' | 'asc' | 'desc' | 'km'
}

export function parseFilters(params: Record<string, string | string[] | undefined>): ListingFilters {
  const one = (key: string) => {
    const value = params[key]
    return (Array.isArray(value) ? value[0] : value)?.trim() || undefined
  }
  const priceMax = Number(one('prix'))
  const order = one('tri')
  return {
    brand: one('marque'),
    energy: one('energie'),
    transmission: one('boite'),
    priceMax: Number.isFinite(priceMax) && priceMax > 0 ? priceMax : undefined,
    order: order === 'asc' || order === 'desc' || order === 'km' ? order : 'recent',
  }
}

export function applyFilters(listings: Listing[], filters: ListingFilters): Listing[] {
  let out = listings.filter(
    (listing) =>
      (!filters.brand || listing.brand === filters.brand) &&
      (!filters.energy || listing.energy === filters.energy) &&
      (!filters.transmission || listing.transmission === filters.transmission) &&
      (!filters.priceMax || (listing.price ?? 0) <= filters.priceMax),
  )
  const by = (pick: (l: Listing) => number | null, dir: 1 | -1) => (a: Listing, b: Listing) =>
    ((pick(a) ?? Number.MAX_SAFE_INTEGER) - (pick(b) ?? Number.MAX_SAFE_INTEGER)) * dir
  if (filters.order === 'asc') out = [...out].sort(by((l) => l.price, 1))
  else if (filters.order === 'desc') out = [...out].sort(by((l) => l.price, -1))
  else if (filters.order === 'km') out = [...out].sort(by((l) => l.mileage, 1))
  return out
}

/** Valeurs distinctes pour alimenter les listes déroulantes. */
export function distinct(listings: Listing[], key: 'brand' | 'energy' | 'transmission'): string[] {
  return Array.from(new Set(listings.map((l) => l[key]).filter((v): v is string => Boolean(v)))).sort((a, b) =>
    a.localeCompare(b, 'fr'),
  )
}

/** Données structurées schema.org d'une annonce (Car + Offer). */
export function listingJsonLd(listing: Listing) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Car',
    name: listing.title,
    url: listingUrl(listing),
    image: listing.photos.slice(0, 10),
    brand: listing.brand ? { '@type': 'Brand', name: listing.brand } : undefined,
    model: listing.model ?? undefined,
    vehicleModelDate: listing.year ?? undefined,
    mileageFromOdometer: listing.mileage == null ? undefined : { '@type': 'QuantitativeValue', value: listing.mileage, unitCode: 'KMT' },
    fuelType: listing.energy ?? undefined,
    vehicleTransmission: listing.transmission ?? undefined,
    color: listing.color ?? undefined,
    numberOfDoors: listing.doors ?? undefined,
    itemCondition: 'https://schema.org/UsedCondition',
    offers:
      listing.price == null
        ? undefined
        : {
            '@type': 'Offer',
            price: listing.price,
            priceCurrency: 'EUR',
            availability: listing.status === 'active' ? 'https://schema.org/InStock' : 'https://schema.org/SoldOut',
            seller: { '@type': 'AutoDealer', name: SITE.name, telephone: SITE.phone, url: SITE.url },
          },
  }
}
