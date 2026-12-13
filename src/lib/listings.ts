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

// --- Libellés et référencement --------------------------------------------------

/** Le réseau publie les titres en capitales : on les remet en minuscules accentuées, sigles conservés. */
export function humanTitle(text: string): string {
  return text
    .toLowerCase()
    .replace(/(^|[\s\-/(])([a-zà-ÿ])/g, (match, before: string, letter: string) => before + letter.toUpperCase())
    .replace(/\b(Tdi|Tsi|Tfsi|Hdi|Dci|Cdi|Dsg|Bva|Bvm|Cvt|Gt|Gti|Gtd|Rs|Amg|Awd|Xdrive|4matic|Suv|Led|Gps|Abs|Esp|Usb|Hud|Jbl|Bmw|Ds|Vw|Mini|Ii|Iii|Iv|Vi|Vii|Cv|Bva6|Bva7|Bva8|Edc|Eat8|Eat6|Dct|St|Sw|Jcw|Thp|Vti|Tce|Tdci|Mhev|Phev|Fap|Crdi|Dig-t|Skyactiv)\b/gi, (m) => m.toUpperCase())
    .replace(/\b(\d+)CH\b/gi, '$1 ch')
    .replace(/\bCH\b/g, 'ch')
    .replace(/\bEcoboost\b/gi, 'EcoBoost')
    .replace(/\bPuretech\b/gi, 'PureTech')
    .replace(/\bBluehdi\b/gi, 'BlueHDi')
    .replace(/\bGtline\b/gi, 'GT Line')
    .replace(/\bSt-line\b/gi, 'ST-Line')
}

/** Titre court : marque, modèle, motorisation, sans la liste d'équipements que le réseau accole au titre. */
export function shortTitle(listing: Pick<Listing, 'title'>): string {
  const head = listing.title.split(/\s[-–]\s/)[0] ?? listing.title
  return humanTitle(head.trim())
}

/** Le réseau écrit les marques en capitales, parfois sous deux formes (MERCEDES, MERCEDES-BENZ). */
export function brandLabel(brand: string): string {
  const label = humanTitle(brand.trim())
  return label.replace(/^Mercedes(-Benz)?$/i, 'Mercedes-Benz').replace(/^Mg$/i, 'MG').replace(/^Seat$/i, 'SEAT').replace(/^Kia$/i, 'KIA').replace(/^Citroen$/i, 'Citroën')
}

/** Adresse d'une page « marque » : /marque/mercedes-benz. Les variantes d'une même marque partagent la page. */
export function brandSlug(brand: string): string {
  return brandLabel(brand)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export const brandPath = (brand: string): string => `/marque/${brandSlug(brand)}`

/** Marques en ligne avec leur nombre de véhicules, par ordre alphabétique. */
export function brandCounts(listings: Listing[]): { brand: string; slug: string; count: number }[] {
  const counts = new Map<string, { brand: string; slug: string; count: number }>()
  for (const listing of listings) {
    if (!listing.brand) continue
    const slug = brandSlug(listing.brand)
    const entry = counts.get(slug) ?? { brand: brandLabel(listing.brand), slug, count: 0 }
    entry.count += 1
    counts.set(slug, entry)
  }
  return Array.from(counts.values()).sort((a, b) => a.brand.localeCompare(b.brand, 'fr'))
}

/** Carrosserie déduite du titre (le réseau ne la donne pas) : flux Meta et véhicules similaires. */
export function bodyStyle(listing: Listing): string {
  const text = `${listing.title} ${listing.model ?? ''}`.toUpperCase()
  const rules: [RegExp, string][] = [
    [/CABRIO|ROADSTER|SPIDER|SPYDER|DECAPOTABLE|DÉCAPOTABLE|ELISE/, 'CONVERTIBLE'],
    [/PICK.?UP|NAVARA|HILUX|RANGER|L200|AMAROK|DOUBLE CABINE/, 'TRUCK'],
    [/\bBREAK\b|ESTATE|\bSW\b|TOURING|AVANT\b|VARIANT|TOURER|\bSPORTBREAK\b|\bSHOOTING BRAKE\b/, 'WAGON'],
    [/MONOSPACE|SCENIC|ESPACE|TOURAN|SHARAN|GALAXY|C4 PICASSO|GRAND C4|SPACETOURER|TRAVELLER|ZAFIRA|5008|7 PLACES|8 PLACES|\bVERSO\b|\b2(1[68]|2[05])\s?[DI]\b|ACTIVE TOURER|GRAN TOURER|B-?MAX|C-?MAX|S-?MAX|MERIVA|PICASSO/, 'MINIVAN'],
    [/\bVAN\b|UTILITAIRE|FOURGON|CADDY|KANGOO|BERLINGO|PARTNER|TRANSIT|VITO|TRAFIC|JUMPY|EXPERT|VIVARO|DUCATO|SCUDO|PRIMASTAR|MASTER|BOXER|JUMPER|SPRINTER|CRAFTER|\bL[123]H[123]\b/, 'VAN'],
    [/COUPE|COUPÉ|GRANTURISMO|M440I|\bM[24]\b|\bGT\b(?!\s?-?LINE)|\bGT-?LINE\b.*COUPE|A110|911|TT\b|SUPRA|GT86|BRZ|RCZ|MUSTANG/, 'COUPE'],
    [/SUV|4X4|XDRIVE|4MOTION|QUATTRO|4MATIC|CROSS|COMPASS|TIGUAN|KUGA|QASHQAI|CAPTUR|KADJAR|3008|2008|5008|X[1-7]\b|Q[2-8]\b|GL[ABCES]\b|MACAN|CAYENNE|KAMIQ|KAROQ|KODIAQ|FORMENTOR|ATECA|ARONA|T-ROC|T-CROSS|JUKE|DUSTER|C5 AIRCROSS|C3 AIRCROSS|RAV4|CR-V|HR-V|TUCSON|SPORTAGE|XC[469]0|EVOQUE|DISCOVERY|DEFENDER|RANGE ROVER|ECOSPORT|PUMA\b|WRANGLER|RENEGADE|CHEROKEE|DS ?7|DS7 CROSSBACK|\bDS ?3 CROSSBACK\b|TERRANO|PATROL|X-TRAIL|OUTLANDER|ASX|CX-?[35]|SANTA FE|KONA|NIRO|STONIC|XCEED|ARKANA|AUSTRAL|KOLEOS|TAIGO|TROC|T ROC|\bC-HR\b|YARIS CROSS|ECLIPSE CROSS/, 'SUV'],
    [/\b(108|208|308|C1|C3|CLIO|TWINGO|POLO|GOLF|IBIZA|LEON|FABIA|YARIS|AYGO|FIESTA|FOCUS|CORSA|ASTRA|I10|I20|I30|PICANTO|RIO|CEED|MICRA|SWIFT|SAXO|SERIE 1|CLASSE A|A1|A3|UP|MINI|PANDA|500|PUNTO|TIPO|SANDERO|MEGANE|CIVIC|JAZZ|MAZDA ?[23]|AURIS|COROLLA|MOKKA|DS ?[345]|595|695|BEETLE|R4|4L|SERIE 2|C4|C5|LEON|ADAM|KA|I3|E-?208|E-?GOLF|ZOE|SPRING|UP!|KARL|AGILA|SPLASH|COLT|SPACE STAR|IGNIS|BALENO|SWACE|PRIUS|IONIQ|SOUL|VENGA|RIO|STONIC|ELANTRA|I40)\b|^RENAULT 4\b/, 'HATCHBACK'],
    [/BERLINE|SEDAN|SERIE [3457]|CLASSE [CES]|A[4-8]\b|PASSAT|INSIGNIA|MONDEO|508|TALISMAN|QUATTROPORTE|GHIBLI|OCTAVIA|SUPERB|MODEL 3|MODEL S|ACCORD|CAMRY|XFR?\b|XE\b|XJ\b|S60|S90|GIULIA|C-CLASS|E-CLASS/, 'SEDAN'],
  ]
  for (const [pattern, style] of rules) if (pattern.test(text)) return style
  return 'OTHER'
}

/** Les points clés d'une annonce, pour les descriptions (balise meta, réseaux). */
export function listingFacts(listing: Listing): string[] {
  return [
    listing.year ? String(listing.year) : null,
    listing.mileage != null ? formatKm(listing.mileage) : null,
    listing.energy,
    listing.transmission ? `boîte ${listing.transmission.toLowerCase()}` : null,
    listing.din_power ? `${listing.din_power} ch` : null,
  ].filter((value): value is string => Boolean(value))
}

/** Balise title d'une fiche : « Ford Kuga 1.5 EcoBoost 175ch d'occasion à Montluçon · 2019 · 98 500 km — 16 990 € ». */
export function listingSeoTitle(listing: Listing): string {
  const sold = listing.status !== 'active'
  const bits = [listing.year, listing.mileage == null ? null : formatKm(listing.mileage)].filter(Boolean)
  return `${shortTitle(listing)} d'occasion à Montluçon${bits.length ? ` · ${bits.join(' · ')}` : ''} — ${sold ? 'Vendue' : formatPrice(listing.price)}`
}

/**
 * Texte libre de l'annonce sans le gabarit du réseau (présentation du
 * courtage, dépôt-vente, tarifs d'intermédiation, mentions légales…), qui se
 * répète sur toutes les fiches et que le site ne doit pas reprendre. Ne reste
 * que ce qui est propre au véhicule ; chaîne vide si rien.
 */
const BOILERPLATE = [
  /courtage|interm[ée]diation|particulier|r[ée]seau/i,
  /d[ée]p[ôo]t[- ]vente|non stock[ée]/i,
  /visible uniquement|sur rdv|sur rendez-vous/i,
  /garantie m[ée]canique possible|garantie minimale/i,
  /erreurs pouvant|non contractuel|conditions g[ée]n[ée]rales/i,
  /plus de photos/i,
  /prix hors carte grise|prix total|frais obligatoires|co[uû]t de l|carte grise \d/i,
  /^_{3,}|nos services|formalit[ée]s administratives|livraison possible|chez transakauto|demandez conseil/i,
  /^📍|rue eug[èe]ne sue|^sas\b|capital de|rcs |siret|siren|tva/i,
  /factures d'entretien et historique|nettoy[ée] int[ée]rieur|pr[ée]parateur/i,
  /v[ée]hicule similaire/i,
  /^[\s⚠🔦⚙🤝📸📌📂🚘🚀📍]*$/,
]
export function cleanDescription(text: string | null | undefined): string {
  if (!text) return ''
  return text
    .split(/\n{2,}|\r\n\r\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph && !BOILERPLATE.some((pattern) => pattern.test(paragraph)))
    .join('\n\n')
}

/** Balise meta description d'une fiche (≈ 160 caractères). */
export function listingSeoDescription(listing: Listing): string {
  const facts = listingFacts(listing)
  const price = listing.price == null ? '' : ` ${formatPrice(listing.price)}${listing.fees != null ? ` + ${formatPrice(listing.fees)} de frais d'intermédiation` : ''}.`
  return `${shortTitle(listing)}${facts.length ? ` : ${facts.join(', ')}.` : '.'}${price} Garantie 3 mois incluse, paiement sécurisé, visible sur rendez-vous à l'agence Transakauto de Montluçon (Allier).`
}

/**
 * Proximité de deux annonces : même carrosserie d'abord (un 3008 appelle un
 * Qashqai ou un Tiguan), puis prix voisin, énergie, boîte, année, marque.
 */
export function similarityScore(a: Listing, b: Listing): number {
  let score = 0
  if (bodyStyle(a) === bodyStyle(b)) score += 5
  if (a.price && b.price) {
    const gap = Math.abs(a.price - b.price) / a.price
    score += gap <= 0.2 ? 3 : gap <= 0.4 ? 2 : gap <= 0.6 ? 1 : 0
  }
  if (a.energy && a.energy === b.energy) score += 1
  if (a.transmission && a.transmission === b.transmission) score += 1
  if (a.year && b.year && Math.abs(a.year - b.year) <= 3) score += 1
  if (a.brand && a.brand === b.brand) score += 1
  return score
}

/** Données structurées schema.org d'une annonce (Car + Offer). */
export function listingJsonLd(listing: Listing) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Car',
    name: humanTitle(listing.title),
    description: listingSeoDescription(listing),
    sku: listing.source_ref,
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
    seatingCapacity: listing.seats ?? undefined,
    vehicleEngine: listing.din_power ? { '@type': 'EngineSpecification', enginePower: { '@type': 'QuantitativeValue', value: listing.din_power, unitCode: 'BHP' } } : undefined,
    productionDate: listing.year ? String(listing.year) : undefined,
    itemCondition: 'https://schema.org/UsedCondition',
    offers:
      listing.price == null
        ? undefined
        : {
            '@type': 'Offer',
            price: listing.price,
            priceCurrency: 'EUR',
            availability: listing.status === 'active' ? 'https://schema.org/InStock' : 'https://schema.org/SoldOut',
            url: listingUrl(listing),
            seller: {
              '@type': 'AutoDealer',
              name: SITE.name,
              telephone: SITE.phone,
              url: SITE.url,
              address: { '@type': 'PostalAddress', streetAddress: SITE.address.street, postalCode: SITE.address.postalCode, addressLocality: SITE.address.city, addressCountry: 'FR' },
            },
          },
  }
}
