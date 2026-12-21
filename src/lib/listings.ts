import { z } from 'zod'
import { SITE, SITE_AREAS } from '@/lib/site'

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
    .replace(
      /\b(Tdi|Tsi|Tfsi|Hdi|Dci|Cdi|Dsg|Dsg6|Dsg7|Dkg|Dkg7|Bva|Bvm|Bvm5|Bvm6|Cvt|Gt|Gti|Gtd|Gte|Rs|Amg|Awd|4matic|4motion|4xe|Suv|Led|Gps|Abs|Esp|Usb|Hud|Jbl|Bmw|Ds|Vw|Mini|Mg|Ii|Iii|Iv|Vi|Vii|Cv|Bva6|Bva7|Bva8|Edc|Edc7|Eat8|Eat6|Dct|St|Sw|Jcw|Thp|Vti|Tce|Tdci|Mhev|Phev|Fap|Crdi|Dig-t|Skyactiv|Cla|Cle|Cls|Gla|Glb|Glc|Gle|Gls|Glk|Slk|Ml|Xc40|Xc60|Xc90|Rxh|Xf|Xfr|Xj|Xe|Zf6|Sq4|Np300|Rho|Vz|Tl|Jtd|Tdci|Jts|Vtec|Ct|Trd|Xlt|Xdrive|Sdrive|Etsi|Ehybrid|Tt|Tts|Rs[3-7]|Rsq[38]|Sq[2578]|Byd)\b/gi,
      (m) => m.toUpperCase(),
    )
    .replace(/\b(\d+)\s?(CH|CV)\b/gi, '$1 ch')
    .replace(/\bCH\b/g, 'ch')
    .replace(/\bDS(\d)\b/gi, 'DS$1')
    .replace(/\bI(10|20|30|40)\b/g, 'i$1')
    .replace(/\bSerie\b/g, 'Série')
    .replace(/\bDCI\b/g, 'dCi')
    .replace(/\bHDI\b/g, 'HDi')
    .replace(/\bTDCI\b/g, 'TDCi')
    .replace(/\bCRDI\b/g, 'CRDi')
    .replace(/\bMHEV\b/g, 'mHEV')
    .replace(/\bXDRIVE\b/g, 'xDrive')
    .replace(/\bSDRIVE\b/g, 'sDrive')
    .replace(/\bETSI\b/g, 'eTSI')
    .replace(/\bEHYBRID\b/g, 'eHybrid')
    .replace(/\bE-hybrid\b/gi, 'e-Hybrid')
    .replace(/\bEcoboost\b/gi, 'EcoBoost')
    .replace(/\bPuretech\b/gi, 'PureTech')
    .replace(/\bBluehdi\b/gi, 'BlueHDi')
    .replace(/\bBlue-hdi\b/gi, 'BlueHDi')
    .replace(/\bGtline\b/gi, 'GT Line')
    .replace(/\bSt-line\b/gi, 'ST-Line')
    .replace(/\bD4d\b/gi, 'D-4D')
}

const flat = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')

/**
 * Nom compact du véhicule : « Nissan X-Trail 1.5 Hybride 213 ch ». Marque et
 * modèle du réseau, puis la motorisation lue dans le titre jusqu'à la
 * puissance ; sans puissance, les trois premiers mots qui suivent le modèle.
 * C'est le nom des balises title, du H1 et des données structurées : court,
 * lisible, et stable d'une fiche à l'autre.
 */
export function listingName(listing: Pick<Listing, 'title' | 'brand' | 'model'>): string {
  const words = shortTitle(listing).split(/\s+/).filter(Boolean)
  const brand = listing.brand ? brandLabel(listing.brand) : ''
  const model = listing.model ? humanTitle(listing.model.trim()) : ''
  const known = nameTokens(listing, brand, model)
  let start = 0
  while (start < words.length && start < 5 && known.has(flat(words[start]))) start++
  const rest = words.slice(start)
  const power = rest.findIndex((word, index) => word === 'ch' && index > 0)
  // Motorisation jusqu'à la puissance ; si elle vient loin, on garde le début et la puissance.
  const engine = power < 0 ? rest.slice(0, 3) : power <= 5 ? rest.slice(0, power + 1) : [...rest.slice(0, 3), rest[power - 1], rest[power]]
  // Marque et modèle dans l'ordre du titre (« Navara NP300 »), la marque sous sa forme propre.
  let head = words.slice(0, start)
  if (!head.length) head = [brand, model].filter(Boolean).flatMap((value) => value.split(/\s+/))
  if (brand && head[0] && known.has(flat(head[0])) && flat(brand).startsWith(flat(head[0]))) head[0] = brand
  // « Classe CLA » : le mot Classe n'accompagne que les lettres seules (Classe A, Classe C).
  if (head.some((word) => /^[A-Z]{2,3}$/.test(word))) head = head.filter((word) => word !== 'Classe')
  head = head.filter((word, index) => index === 0 || flat(word) !== flat(head[index - 1]))
  return [...head, ...engine].join(' ') || shortTitle(listing)
}

/** Formes aplaties de la marque et du modèle (entières et mot à mot), pour reconnaître leur place dans un titre. */
function nameTokens(listing: Pick<Listing, 'brand' | 'model'>, brand: string, model: string): Set<string> {
  return new Set(
    [listing.brand ?? '', listing.model ?? '', brand, model]
      .flatMap((value) => [value, ...value.split(/[\s-]+/)])
      .map(flat)
      .filter(Boolean),
  )
}

/** Ce que le titre du réseau ajoute au nom compact (finition, points forts), pour le sous-titre de la fiche. */
export function listingTagline(listing: Pick<Listing, 'title' | 'brand' | 'model'>): string {
  const full = humanTitle(listing.title).replace(/\s[-–]\s/g, ' · ').trim()
  const name = listingName(listing)
  const words = full.split(/\s+/)
  const skip = nameTokens(listing, listing.brand ? brandLabel(listing.brand) : '', listing.model ? humanTitle(listing.model) : '')
  for (const word of name.split(/\s+/)) skip.add(flat(word))
  let index = 0
  while (index < words.length && (skip.has(flat(words[index])) || words[index] === '·')) index++
  return words
    .slice(index)
    .join(' ')
    .replace(/^(·\s*)+/, '')
    .replace(/(\s*[·\-])+$/, '')
    .trim()
}

/** Titre court : marque, modèle, motorisation, sans la liste d'équipements que le réseau accole au titre. */
export function shortTitle(listing: Pick<Listing, 'title'>): string {
  const head = listing.title.split(/\s[-–]\s/)[0] ?? listing.title
  return humanTitle(head.trim())
}

/** Le réseau écrit les marques en capitales, parfois sous deux formes (MERCEDES, MERCEDES-BENZ). */
export function brandLabel(brand: string): string {
  const label = humanTitle(brand.trim())
  return (
    label
      .replace(/^Mercedes(-Benz)?$/i, 'Mercedes-Benz')
      .replace(/^Mg$/i, 'MG')
      .replace(/^Seat$/i, 'SEAT')
      .replace(/^Kia$/i, 'KIA')
      .replace(/^Citroen$/i, 'Citroën')
      // Saisies du réseau où le modèle a pris la place de la marque.
      .replace(/^C[1-8]$/i, 'Citroën')
      .replace(/^Ford Transit$/i, 'Ford')
  )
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

/** Nom d'un modèle tel qu'on le cherche : « Série 3 », « A4 Avant », « GLC » (le mot Classe ne reste que devant une lettre seule). */
export function modelLabel(model: string): string {
  const label = humanTitle(model.trim())
    // Sigles de modèle : « RS3 », « SQ5 », « RAV4 », « TT », « CX-5 » (mais « i30 »).
    .replace(/[A-Za-zÀ-ÿ0-9]+/g, (word) => (/^(?!i\d)[a-z]{1,3}\d{1,3}$/i.test(word) || /^[bcdfghjklmnpqrstvwxz]{2,3}$/i.test(word) ? word.toUpperCase() : word))
    .replace(/^Custom$/, 'Transit Custom')
  return /^Classe [A-Z]{2,3}$/.test(label) ? label.replace(/^Classe /, '') : label
}

export function modelSlug(model: string): string {
  return modelLabel(model)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Adresse d'une page « modèle » : /marque/bmw/x2. Elle se crée seule dès qu'un véhicule de ce modèle entre en stock. */
export const modelPath = (brand: string, model: string): string => `${brandPath(brand)}/${modelSlug(model)}`

/** « BMW X2 », « Mercedes-Benz GLC », « DS4 » (la marque n'est pas répétée quand le modèle la porte déjà). */
export function modelFullName(brand: string, model: string): string {
  const b = brandLabel(brand)
  const m = modelLabel(model)
  return flat(m).startsWith(flat(b)) ? m : `${b} ${m}`
}

/** Modèles présents dans une liste de véhicules, avec leur nombre, par ordre alphabétique. */
export function modelCounts(listings: Listing[]): { brand: string; model: string; name: string; path: string; slug: string; count: number }[] {
  const counts = new Map<string, { brand: string; model: string; name: string; path: string; slug: string; count: number }>()
  for (const listing of listings) {
    if (!listing.brand || !listing.model) continue
    const path = modelPath(listing.brand, listing.model)
    const entry = counts.get(path) ?? { brand: brandLabel(listing.brand), model: modelLabel(listing.model), name: modelFullName(listing.brand, listing.model), path, slug: modelSlug(listing.model), count: 0 }
    entry.count += 1
    counts.set(path, entry)
  }
  return Array.from(counts.values()).sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }))
}

/** Coupe un texte à la dernière phrase, virgule ou mot qui tient dans la limite. */
export function clampText(text: string, max = 160): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const sentence = cut.lastIndexOf('. ')
  if (sentence >= max * 0.6) return cut.slice(0, sentence + 1)
  const comma = Math.max(cut.lastIndexOf(', '), cut.lastIndexOf(' : '))
  if (comma >= max * 0.6) return `${cut.slice(0, comma)}.`
  return `${cut.slice(0, cut.lastIndexOf(' '))}…`
}

/** Balise description : l'essentiel d'abord, puis les arguments qui tiennent encore dans les 160 caractères affichés par Google. */
export function fitDescription(base: string, extras: string[] = ['Garantie 3 mois incluse.', 'Paiement sécurisé.', 'Essai sur rendez-vous.'], max = 160): string {
  let out = clampText(base, max)
  for (const extra of extras) {
    if (out.length + extra.length + 1 > max) break
    out += ` ${extra}`
  }
  return out
}

/** Carrosserie déduite du titre (le réseau ne la donne pas) : flux Meta et véhicules similaires. */
export function bodyStyle(listing: Listing): string {
  // Le début du titre seulement : la liste d'équipements qui suit le tiret (« radar avant », « toit ouvrant »…) fausserait la lecture.
  const text = `${listing.title.split(/\s[-–]\s/)[0]} ${listing.model ?? ''}`.toUpperCase()
  const rules: [RegExp, string][] = [
    [/CABRIO|ROADSTER|SPIDER|SPYDER|DECAPOTABLE|DÉCAPOTABLE|ELISE/, 'CONVERTIBLE'],
    [/PICK.?UP|NAVARA|HILUX|RANGER|L200|AMAROK|DOUBLE CABINE|\bRAM\b/, 'TRUCK'],
    [/\bBREAK\b|ESTATE|\bSW\b|TOURING|AVANT\b|VARIANT|TOURER|\bSPORTBREAK\b|\bSHOOTING BRAKE\b|ALL ?ROAD|\bRXH\b/, 'WAGON'],
    [/MONOSPACE|SCENIC|ESPACE|TOURAN|SHARAN|GALAXY|C4 PICASSO|GRAND C4|SPACETOURER|TRAVELLER|ZAFIRA|5008|7 PLACES|8 PLACES|\bVERSO\b|ACTIVE TOURER|GRAN TOURER|B-?MAX|C-?MAX|S-?MAX|MERIVA|PICASSO|\bC8\b/, 'MINIVAN'],
    [/\bVAN\b|UTILITAIRE|FOURGON|CADDY|KANGOO|BERLINGO|PARTNER|TRANSIT|VITO|TRAFIC|JUMPY|EXPERT|VIVARO|DUCATO|SCUDO|PRIMASTAR|MASTER|BOXER|JUMPER|SPRINTER|CRAFTER|\bL[123]H[123]\b/, 'VAN'],
    [/COUPE|COUPÉ|GRANTURISMO|M440I|\bM[24]\b|\bGT\b(?!\s?-?LINE)|\bGT-?LINE\b.*COUPE|A110|911|TT\b|SUPRA|GT86|BRZ|RCZ|MUSTANG|\bCLE\b|\bCLS\b/, 'COUPE'],
  ]
  for (const [pattern, style] of rules) if (pattern.test(text)) return style
  // Deux portes sans autre indice : un coupé (A5, C43 AMG coupé…).
  if (listing.doors === 2) return 'COUPE'
  const more: [RegExp, string][] = [
    [/SUV|CROSS|COMPASS|TIGUAN|KUGA|QASHQAI|CAPTUR|KADJAR|3008|2008|5008|\bX[1-7]\b|\bQ[2-8]\b|\bGL[ABCES]\b|MACAN|CAYENNE|KAMIQ|KAROQ|KODIAQ|FORMENTOR|ATECA|ARONA|T-ROC|T-CROSS|JUKE|DUSTER|C5 AIRCROSS|C3 AIRCROSS|RAV4|CR-V|HR-V|TUCSON|SPORTAGE|XC[469]0|EVOQUE|DISCOVERY|DEFENDER|RANGE ROVER|ECOSPORT|PUMA\b|WRANGLER|RENEGADE|CHEROKEE|DS ?7|DS7 CROSSBACK|\bDS ?3 CROSSBACK\b|TERRANO|PATROL|X-TRAIL|OUTLANDER|ASX|CX-?[35]|SANTA FE|KONA|NIRO|STONIC|XCEED|ARKANA|AUSTRAL|KOLEOS|TAIGO|TROC|T ROC|\bC-HR\b|YARIS CROSS|ECLIPSE CROSS|TOUAREG/, 'SUV'],
    [/\b(108|208|308|C1|C3|CLIO|TWINGO|POLO|GOLF|IBIZA|LEON|FABIA|YARIS|AYGO|FIESTA|FOCUS|CORSA|ASTRA|I10|I20|I30|PICANTO|RIO|CEED|MICRA|SWIFT|SAXO|SERIE 1|CLASSE A|A1|A3|UP|MINI|PANDA|500|PUNTO|TIPO|SANDERO|MEGANE|CIVIC|JAZZ|MAZDA ?[23]|AURIS|COROLLA|MOKKA|DS ?[345]|595|695|BEETLE|R4|4L|SERIE 2|C4|C5|ADAM|KA|I3|E-?208|E-?GOLF|ZOE|SPRING|UP!|KARL|AGILA|SPLASH|COLT|SPACE STAR|IGNIS|BALENO|SWACE|PRIUS|IONIQ|SOUL|VENGA|ELANTRA|I40)\b|^RENAULT 4\b/, 'HATCHBACK'],
    [/BERLINE|SEDAN|SERIE [3457]|CLASSE [CES]|\bCLA\b|A[4-8]\b|PASSAT|INSIGNIA|MONDEO|508|TALISMAN|QUATTROPORTE|GHIBLI|OCTAVIA|SUPERB|MODEL 3|MODEL S|ACCORD|CAMRY|XFR?\b|XE\b|XJ\b|S60|S90|GIULIA|C-CLASS|E-CLASS/, 'SEDAN'],
    // Transmission intégrale sans modèle reconnu : le plus souvent un SUV.
    [/4X4|XDRIVE|4MOTION|QUATTRO|4MATIC|\bAWD\b/, 'SUV'],
  ]
  for (const [pattern, style] of more) if (pattern.test(text)) return style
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

/**
 * Balise title d'une fiche : « Ford Kuga 1.5 EcoBoost 175 ch 2019 d'occasion à
 * Montluçon – 16 990 € ». Le nom, l'année et la ville tiennent dans les
 * soixante premiers caractères que Google affiche ; le kilométrage et la
 * signature ne s'ajoutent que si la place le permet.
 */
export function listingSeoTitle(listing: Listing): string {
  const sold = listing.status !== 'active'
  const name = listingName(listing)
  const year = listing.year ? ` ${listing.year}` : ''
  const price = ` – ${sold ? 'Vendue' : formatPrice(listing.price)}`
  // Du plus complet au plus court : le premier qui tient dans 70 caractères.
  const variants = [`${name}${year} d'occasion à Montluçon${price}`, `${name}${year} d'occasion à Montluçon`, `${name} d'occasion à Montluçon`]
  let title = variants.find((variant) => variant.length <= 70) ?? variants[2]
  if (title === variants[0] && !sold && listing.mileage != null && title.length + 12 <= 70) title += ` · ${formatKm(listing.mileage)}`
  if (title.length <= 56) title += ' | Transakauto'
  return title
}

/** Âge en années (au moins un) depuis la mise en circulation, sinon depuis le 1er juillet de l'année modèle. */
export function listingAge(listing: Pick<Listing, 'year' | 'first_registration'>, now = new Date()): number | null {
  const start = listing.first_registration ? new Date(listing.first_registration) : listing.year ? new Date(`${listing.year}-07-01`) : null
  if (!start || Number.isNaN(start.getTime())) return null
  return Math.max(1, (now.getTime() - start.getTime()) / (365.25 * 24 * 3600 * 1000))
}

/** Transmission intégrale lue dans le titre : xDrive, quattro, 4Matic, 4Motion, 4x4, AWD… */
export const allWheelDrive = (listing: Pick<Listing, 'title' | 'model'>): boolean =>
  /\b(4X4|XDRIVE|QUATTRO|4MATIC|4MOTION|AWD|ALL ?ROAD|4XE|SQ4|4WD|ALL4|4CONTROL)\b/i.test(`${listing.title} ${listing.model ?? ''}`)

/**
 * Points clés d'une fiche, déduits des données : kilométrage annuel, ancienneté,
 * motorisation, boîte, transmission, places. Factuel uniquement, rien d'inventé.
 */
export function listingHighlights(listing: Listing): string[] {
  const out: string[] = []
  const age = listingAge(listing)
  if (listing.mileage != null && age) {
    const perYear = Math.round(listing.mileage / age / 100) * 100
    if (listing.mileage < 30000) out.push(`Très faible kilométrage : ${formatKm(listing.mileage)}`)
    else if (perYear < 12000) out.push(`${formatKm(listing.mileage)}, soit environ ${formatKm(perYear)} par an (moins que la moyenne nationale)`)
    else out.push(`${formatKm(listing.mileage)}, soit environ ${formatKm(perYear)} par an`)
  }
  if (age && age <= 3) out.push('Véhicule récent : moins de 3 ans')
  else if (age && age >= 30) out.push('Plus de 30 ans : éligible au certificat d’immatriculation « véhicule de collection »')
  const energy = listing.energy?.toLowerCase() ?? ''
  if (energy.includes('rechargeable')) out.push('Hybride rechargeable : trajets quotidiens en électrique, longs trajets sans contrainte')
  else if (energy.includes('hybride')) out.push('Motorisation hybride : consommation réduite en ville')
  else if (energy.includes('lectrique')) out.push('100 % électrique')
  if (listing.din_power) out.push(`${listing.din_power} ch${listing.fiscal_power ? ` (${listing.fiscal_power} CV fiscaux)` : ''}`)
  if (listing.transmission) out.push(`Boîte ${listing.transmission.toLowerCase()}`)
  if (allWheelDrive(listing)) out.push('Quatre roues motrices')
  if ((listing.seats ?? 0) >= 7 || /\b[78] PLACES\b/i.test(listing.title)) out.push(`${listing.seats && listing.seats >= 7 ? listing.seats : 7} places`)
  out.push('Garantie 3 mois moteur, boîte et pont incluse · extension possible de 6 à 36 mois')
  return out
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

/**
 * Balise meta description d'une fiche : nom, faits, prix et agence tiennent
 * toujours ; les arguments s'ajoutent tant que l'ensemble reste sous 160
 * caractères, pour ne pas être tronquée dans les résultats.
 */
export function listingSeoDescription(listing: Listing): string {
  const facts = listingFacts(listing)
  const sold = listing.status !== 'active'
  let out = `${listingName(listing)}${facts.length ? ` : ${facts.join(', ')}` : ''}. ${
    sold ? 'Vendue par' : listing.price == null ? 'En vente à' : `${formatPrice(listing.price)} à`
  } l'agence Transakauto de Montluçon (Allier).`
  if (out.length > 160) out = out.replace(' (Allier)', '')
  for (const extra of ['Garantie 3 mois incluse.', 'Paiement sécurisé.', 'Essai sur rendez-vous.', 'Photos et prix à jour.']) {
    if (out.length + extra.length + 1 > 160) break
    out += ` ${extra}`
  }
  return out
}

/** Texte de présentation de la fiche (deux paragraphes), construit à partir des données du véhicule. */
export function listingIntro(listing: Listing): string[] {
  const name = listingName(listing)
  const body = listingBodyFacet(listing)
  const sold = listing.status !== 'active'
  const fem = body ? body.det === 'cette' : false
  const subject = body ? `${body.det} ${body.one} ${name}` : `ce ${name}`
  const age = listingAge(listing)
  const perYear = listing.mileage != null && age ? Math.round(listing.mileage / age / 100) * 100 : null
  const engineBits = [listing.energy?.toLowerCase(), listing.din_power ? `de ${listing.din_power} ch` : null, listing.fiscal_power ? `(${listing.fiscal_power} CV fiscaux)` : null].filter(Boolean)
  const bodyBits = [listing.color ? `carrosserie ${colorFem(listing.color)}` : null, listing.doors ? `${listing.doors} portes` : null, listing.seats ? `${listing.seats} places` : null].filter(
    (value): value is string => Boolean(value),
  )
  const first = [
    `${subject.charAt(0).toUpperCase()}${subject.slice(1)}`,
    listing.first_registration ? `, mis${fem ? 'e' : ''} en circulation le ${formatDateFr(listing.first_registration)}` : listing.year ? `, millésime ${listing.year}` : '',
    listing.mileage != null ? `, affiche ${formatKm(listing.mileage)}${perYear && age && age >= 1.5 ? ` (environ ${formatKm(perYear)} par an)` : ''}.` : '.',
    engineBits.length ? ` Motorisation ${engineBits.join(' ')}` : '',
    listing.transmission ? `${engineBits.length ? ', associée à' : ' Associée à'} une boîte ${listing.transmission.toLowerCase()}` : '',
    allWheelDrive(listing) ? ' et à quatre roues motrices' : '',
    engineBits.length || listing.transmission ? '.' : '',
    bodyBits.length ? ` ${bodyBits.join(', ').replace(/^c/, 'C')}.` : '',
  ].join('')
  const price =
    listing.price == null
      ? 'prix sur demande'
      : formatPrice(listing.price)
  const second = sold
    ? `Ce véhicule était proposé à ${price} par l'agence Transakauto de Montluçon, ${SITE.address.street}. Il a trouvé preneur : les véhicules similaires ci-dessous sont disponibles, et l'agence peut rechercher le même modèle pour vous.`
    : `${fem ? 'Elle' : 'Il'} est en vente à ${price} à l'agence Transakauto de Montluçon, ${SITE.address.street} (Allier), et se visite et s'essaie sur rendez-vous. La vente comprend une garantie 3 mois moteur, boîte et pont, un paiement sécurisé et l'accompagnement d'un conseiller jusqu'à la remise des clés. Nos acheteurs viennent de Montluçon et de ses environs, de l'Allier, du Cher, de la Creuse et de toute la France : la vente à distance est possible.`
  return [first, second]
}

/** Couleur accordée au féminin (« carrosserie grise »). */
function colorFem(color: string): string {
  const value = color.trim().toLowerCase()
  const table: Record<string, string> = { gris: 'grise', blanc: 'blanche', noir: 'noire', vert: 'verte', bleu: 'bleue', violet: 'violette', brun: 'brune', doré: 'dorée', argenté: 'argentée' }
  return table[value] ?? value
}

/** Questions-réponses propres à la fiche (affichées et déclarées en FAQPage). */
export function listingFaq(listing: Listing): { q: string; a: string }[] {
  const name = listingName(listing)
  const sold = listing.status !== 'active'
  const out: { q: string; a: string }[] = []
  if (!sold && listing.price != null) {
    out.push({
      q: `Quel est le prix de cette ${name} ?`,
      // Montant des frais retiré du site le 21/12/2026 (demande de Théo) : seul le prix du véhicule est annoncé.
      a: `Le véhicule est affiché ${formatPrice(listing.price)}, hors carte grise et hors frais d'intermédiation. Le détail est précisé par l'agence avant tout engagement.`,
    })
  }
  out.push({
    q: `Peut-on voir et essayer cette ${name} à Montluçon ?`,
    a: sold
      ? `Ce véhicule a été vendu. L'agence Transakauto de Montluçon, ${SITE.address.street}, présente d'autres véhicules du même type et peut rechercher le même modèle pour vous : appelez le ${SITE.phoneDisplay}.`
      : `Oui, sur rendez-vous à l'agence Transakauto de Montluçon, ${SITE.address.street}. Appelez le ${SITE.phoneDisplay} ou écrivez à ${SITE.email} en indiquant la référence ${listing.source_ref}.`,
  })
  out.push({
    q: `Quelle garantie accompagne ce véhicule ?`,
    a: `Une garantie 3 mois moteur, boîte et pont est incluse. Une extension de garantie mécanique de 6 à 36 mois est proposée en option lors de la vente.`,
  })
  out.push({
    q: `Comment se passent le paiement et la livraison hors de l'Allier ?`,
    a: `Le règlement passe par une plateforme de paiement sécurisé : les fonds sont bloqués jusqu'à la remise du véhicule et des documents. Les acheteurs éloignés peuvent conclure la vente à distance ; l'agence les oriente pour l'acheminement du véhicule.`,
  })
  out.push({
    q: `Puis-je faire reprendre ma voiture actuelle ?`,
    a: `Oui. L'agence estime gratuitement votre véhicule et vous propose soit une reprise, soit une vente accompagnée pour en tirer le meilleur prix.`,
  })
  return out
}

// --- Familles de véhicules (pages carrosserie, énergie, boîte) ---------------------

export type FacetKind = 'carrosserie' | 'energie' | 'boite'

export interface Facet {
  kind: FacetKind
  slug: string
  /** Libellé court, pour les puces de navigation : « SUV et 4x4 ». */
  label: string
  /** Intitulé de la page, sans la ville : « SUV et 4x4 d'occasion ». */
  title: string
  /** Formulation au singulier avec son déterminant, pour les textes : « ce SUV ». */
  det: string
  one: string
  test: (listing: Listing) => boolean
}

const bodyFacet = (slug: string, style: string, label: string, det: string, one: string): Facet => ({
  kind: 'carrosserie',
  slug,
  label,
  title: `${label} d'occasion`,
  det,
  one,
  test: (listing) => bodyStyle(listing) === style,
})

const energyOf = (listing: Listing) => (listing.energy ?? '').toLowerCase()

export const FACETS: Facet[] = [
  bodyFacet('suv', 'SUV', 'SUV et 4x4', 'ce', 'SUV'),
  bodyFacet('citadine', 'HATCHBACK', 'Citadines et compactes', 'cette', 'citadine'),
  bodyFacet('berline', 'SEDAN', 'Berlines', 'cette', 'berline'),
  bodyFacet('break', 'WAGON', 'Breaks', 'ce', 'break'),
  bodyFacet('coupe', 'COUPE', 'Coupés', 'ce', 'coupé'),
  bodyFacet('cabriolet', 'CONVERTIBLE', 'Cabriolets', 'ce', 'cabriolet'),
  bodyFacet('monospace', 'MINIVAN', 'Monospaces', 'ce', 'monospace'),
  bodyFacet('utilitaire', 'VAN', 'Utilitaires', 'cet', 'utilitaire'),
  bodyFacet('pick-up', 'TRUCK', 'Pick-up', 'ce', 'pick-up'),
  { kind: 'energie', slug: 'essence', label: 'Essence', title: "Voitures essence d'occasion", det: 'cette', one: 'essence', test: (l) => /essence|sans plomb/.test(energyOf(l)) && !energyOf(l).includes('hybride') },
  { kind: 'energie', slug: 'diesel', label: 'Diesel', title: "Voitures diesel d'occasion", det: 'cette', one: 'diesel', test: (l) => /diesel|gazole/.test(energyOf(l)) && !energyOf(l).includes('hybride') },
  { kind: 'energie', slug: 'hybride', label: 'Hybrides', title: "Voitures hybrides d'occasion", det: 'cette', one: 'hybride', test: (l) => energyOf(l).includes('hybride') },
  { kind: 'energie', slug: 'hybride-rechargeable', label: 'Hybrides rechargeables', title: "Hybrides rechargeables d'occasion", det: 'cette', one: 'hybride rechargeable', test: (l) => energyOf(l).includes('rechargeable') },
  { kind: 'energie', slug: 'electrique', label: 'Électriques', title: "Voitures électriques d'occasion", det: 'cette', one: 'électrique', test: (l) => /lectrique/.test(energyOf(l)) && !energyOf(l).includes('hybride') },
  { kind: 'boite', slug: 'automatique', label: 'Boîte automatique', title: "Voitures d'occasion à boîte automatique", det: 'cette', one: 'automatique', test: (l) => /auto/i.test(l.transmission ?? '') },
  { kind: 'boite', slug: 'manuelle', label: 'Boîte manuelle', title: "Voitures d'occasion à boîte manuelle", det: 'cette', one: 'manuelle', test: (l) => /manu/i.test(l.transmission ?? '') },
]

export const facetPath = (facet: Pick<Facet, 'kind' | 'slug'>): string => `/${facet.kind}/${facet.slug}`

export const findFacet = (kind: FacetKind, slug: string): Facet | undefined => FACETS.find((facet) => facet.kind === kind && facet.slug === slug)

/** Les familles auxquelles une annonce appartient (une carrosserie, une ou deux énergies, une boîte). */
export const listingFacets = (listing: Listing): Facet[] => FACETS.filter((facet) => facet.test(listing))

export const listingBodyFacet = (listing: Listing): Facet | undefined => FACETS.find((facet) => facet.kind === 'carrosserie' && facet.test(listing))

/** Familles non vides, avec leur nombre de véhicules. */
export function facetCounts(listings: Listing[], kind?: FacetKind): { facet: Facet; count: number }[] {
  return FACETS.filter((facet) => !kind || facet.kind === kind)
    .map((facet) => ({ facet, count: listings.filter(facet.test).length }))
    .filter((entry) => entry.count > 0)
}

// --- Indexation des fiches vendues ---------------------------------------------------

/** Une fiche vendue reste indexable trente jours (elle garde son trafic et renvoie vers les véhicules similaires), puis sort de l'index. */
export const SOLD_INDEX_DAYS = 30

export function listingIndexable(listing: Pick<Listing, 'status' | 'removed_at' | 'updated_at'>, now = new Date()): boolean {
  if (listing.status === 'active') return true
  const removed = new Date(listing.removed_at ?? listing.updated_at).getTime()
  return Number.isFinite(removed) && now.getTime() - removed < SOLD_INDEX_DAYS * 24 * 3600 * 1000
}

export function listingUnavailableAfter(listing: Pick<Listing, 'status' | 'removed_at' | 'updated_at'>): string | undefined {
  if (listing.status === 'active') return undefined
  const removed = new Date(listing.removed_at ?? listing.updated_at)
  return new Date(removed.getTime() + SOLD_INDEX_DAYS * 24 * 3600 * 1000).toISOString()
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

// --- Données structurées -------------------------------------------------------------

export const DEALER_ID = `${ANNONCES_URL}/#agence`
export const WEBSITE_ID = `${ANNONCES_URL}/#site`

/** L'agence (AutoDealer), référencée par @id depuis chaque offre. */
export function dealerJsonLd() {
  return {
    '@type': 'AutoDealer',
    '@id': DEALER_ID,
    name: SITE.name,
    legalName: SITE.legalName,
    url: ANNONCES_URL,
    telephone: SITE.phone,
    email: SITE.email,
    image: `${SITE.url}/opengraph-image`,
    logo: `${SITE.url}/transakauto-logo.png`,
    priceRange: '€€',
    currenciesAccepted: 'EUR',
    paymentAccepted: 'Virement sécurisé',
    address: { '@type': 'PostalAddress', streetAddress: SITE.address.street, postalCode: SITE.address.postalCode, addressLocality: SITE.address.city, addressRegion: 'Allier', addressCountry: 'FR' },
    geo: { '@type': 'GeoCoordinates', latitude: SITE.geo.latitude, longitude: SITE.geo.longitude },
    openingHoursSpecification: [
      { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], opens: '10:00', closes: '19:00' },
    ],
    areaServed: [...SITE_AREAS],
    sameAs: [SITE.url, ...SITE.profiles],
    parentOrganization: { '@type': 'Organization', name: 'Transakauto', url: 'https://www.transakauto.com' },
  }
}

export function websiteJsonLd() {
  return {
    '@type': 'WebSite',
    '@id': WEBSITE_ID,
    name: `${SITE.name} – voitures d'occasion`,
    url: ANNONCES_URL,
    inLanguage: 'fr-FR',
    publisher: { '@id': DEALER_ID },
  }
}

const isoDate = (date: Date) => date.toISOString().slice(0, 10)

/** Légende des photos : le nom du véhicule et la ville, pour la recherche d'images. */
export const photoAlt = (listing: Pick<Listing, 'title' | 'brand' | 'model'>, index: number): string =>
  `${listingName(listing)} d'occasion à Montluçon – photo ${index + 1}`

/**
 * Données structurées d'une fiche, en un graphe : agence, site, véhicule
 * (Car + Product, pour les extraits enrichis « produit »), offre avec le
 * détail des prix, fil d'Ariane, page et FAQ.
 */
export function listingJsonLd(listing: Listing) {
  const url = listingUrl(listing)
  const name = listingName(listing)
  const sold = listing.status !== 'active'
  const body = listingBodyFacet(listing)
  const images = listing.photos.slice(0, 12).map((photo, index) => ({
    '@type': 'ImageObject',
    contentUrl: photo,
    url: photo,
    caption: photoAlt(listing, index),
    representativeOfPage: index === 0 || undefined,
  }))
  const priceSpecification = [
    listing.price == null ? null : { '@type': 'UnitPriceSpecification', name: 'Prix du véhicule (hors carte grise)', price: listing.price, priceCurrency: 'EUR' },
  ].filter(Boolean)
  const car = {
    '@type': ['Car', 'Product'],
    '@id': `${url}#vehicule`,
    name,
    alternateName: humanTitle(listing.title),
    description: listingIntro(listing).join(' '),
    sku: listing.source_ref,
    url,
    image: images,
    brand: listing.brand ? { '@type': 'Brand', name: brandLabel(listing.brand) } : undefined,
    manufacturer: listing.brand ? { '@type': 'Organization', name: brandLabel(listing.brand) } : undefined,
    model: listing.model ? humanTitle(listing.model) : undefined,
    vehicleModelDate: listing.year ?? undefined,
    productionDate: listing.year ? String(listing.year) : undefined,
    dateVehicleFirstRegistered: listing.first_registration ?? undefined,
    mileageFromOdometer: listing.mileage == null ? undefined : { '@type': 'QuantitativeValue', value: listing.mileage, unitCode: 'KMT' },
    fuelType: listing.energy ?? undefined,
    vehicleTransmission: listing.transmission ?? undefined,
    driveWheelConfiguration: allWheelDrive(listing) ? 'https://schema.org/AllWheelDriveConfiguration' : undefined,
    bodyType: body?.one ?? undefined,
    color: listing.color ?? undefined,
    numberOfDoors: listing.doors ?? undefined,
    seatingCapacity: listing.seats ?? undefined,
    vehicleEngine: listing.din_power
      ? { '@type': 'EngineSpecification', enginePower: { '@type': 'QuantitativeValue', value: listing.din_power, unitCode: 'BHP' }, fuelType: listing.energy ?? undefined }
      : undefined,
    additionalProperty: listing.fiscal_power ? [{ '@type': 'PropertyValue', name: 'Puissance fiscale', value: listing.fiscal_power, unitText: 'CV' }] : undefined,
    itemCondition: 'https://schema.org/UsedCondition',
    offers:
      listing.price == null
        ? undefined
        : {
            '@type': 'Offer',
            '@id': `${url}#offre`,
            url,
            price: listing.price,
            priceCurrency: 'EUR',
            priceSpecification,
            priceValidUntil: sold ? undefined : isoDate(new Date(Date.now() + 30 * 24 * 3600 * 1000)),
            availability: sold ? 'https://schema.org/SoldOut' : 'https://schema.org/InStock',
            itemCondition: 'https://schema.org/UsedCondition',
            itemOffered: { '@id': `${url}#vehicule` },
            seller: { '@id': DEALER_ID },
            availableAtOrFrom: { '@id': DEALER_ID },
            eligibleRegion: { '@type': 'Country', name: 'FR' },
            businessFunction: 'http://purl.org/goodrelations/v1#Sell',
            validFrom: listing.first_seen_at,
          },
  }
  const breadcrumb = {
    '@type': 'BreadcrumbList',
    '@id': `${url}#ariane`,
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: "Voitures d'occasion à Montluçon", item: ANNONCES_URL },
      ...(listing.brand ? [{ '@type': 'ListItem', position: 2, name: `${brandLabel(listing.brand)} d'occasion`, item: `${ANNONCES_URL}${brandPath(listing.brand)}` }] : []),
      ...(listing.brand && listing.model
        ? [{ '@type': 'ListItem', position: 3, name: `${modelFullName(listing.brand, listing.model)} d'occasion`, item: `${ANNONCES_URL}${modelPath(listing.brand, listing.model)}` }]
        : []),
      { '@type': 'ListItem', position: listing.brand ? (listing.model ? 4 : 3) : 2, name, item: url },
    ],
  }
  const page = {
    '@type': 'ItemPage',
    '@id': `${url}#page`,
    url,
    name: listingSeoTitle(listing),
    description: listingSeoDescription(listing),
    inLanguage: 'fr-FR',
    isPartOf: { '@id': WEBSITE_ID },
    about: { '@id': `${url}#vehicule` },
    mainEntity: { '@id': `${url}#vehicule` },
    primaryImageOfPage: images[0],
    breadcrumb: { '@id': `${url}#ariane` },
    datePublished: listing.first_seen_at,
    dateModified: listing.updated_at,
  }
  const faq = {
    '@type': 'FAQPage',
    '@id': `${url}#faq`,
    mainEntity: listingFaq(listing).map((item) => ({ '@type': 'Question', name: item.q, acceptedAnswer: { '@type': 'Answer', text: item.a } })),
  }
  return { '@graph': [dealerJsonLd(), websiteJsonLd(), car, breadcrumb, page, faq] }
}
