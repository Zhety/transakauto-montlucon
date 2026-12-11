import { formatKm, listingUrl, type Listing } from '@/lib/listings'
import { fetchActiveListings } from '@/lib/listings-data'
import { SITE } from '@/lib/site'

export const revalidate = 600

/**
 * Flux « véhicules » pour le catalogue Meta (Commerce Manager → catalogue de
 * type Véhicules → source de données « flux planifié »). Format XML
 * `<listings><listing>` de la référence Automotive Inventory Ads : champs
 * obligatoires vehicle_id, title, description, url, make, model, year,
 * mileage, image, body_style, price, exterior_color, state_of_vehicle,
 * address, latitude, longitude.
 *
 * URL : https://annonces.transakautomontlucon.com/flux/meta.xml
 */

const escape = (value: string | number | null | undefined): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

/** Carrosserie déduite du titre : le site du réseau ne la donne pas. */
function bodyStyle(listing: Listing): string {
  const text = `${listing.title} ${listing.model ?? ''}`.toUpperCase()
  const rules: [RegExp, string][] = [
    [/CABRIO|ROADSTER|SPIDER|SPYDER|DECAPOTABLE|DÉCAPOTABLE|ELISE/, 'CONVERTIBLE'],
    [/PICK.?UP|NAVARA|HILUX|RANGER|L200|AMAROK|DOUBLE CABINE/, 'TRUCK'],
    [/\bBREAK\b|ESTATE|SW\b|TOURING|AVANT\b|VARIANT|TOURER|SPORTS? TOURER|\bST\b|\bSPORTBREAK\b/, 'WAGON'],
    [/MONOSPACE|SCENIC|ESPACE|TOURAN|SHARAN|GALAXY|C4 PICASSO|GRAND C4|SPACETOURER|TRAVELLER|ZAFIRA|5008|7 PLACES|8 PLACES/, 'MINIVAN'],
    [/\bVAN\b|UTILITAIRE|FOURGON|CADDY|KANGOO|BERLINGO|PARTNER|TRANSIT|VITO|TRAFIC|JUMPY|EXPERT|VIVARO/, 'VAN'],
    [/COUPE|COUPÉ|GRANTURISMO|M440I|\bGT\b|A110|911|TT\b/, 'COUPE'],
    [/SUV|4X4|XDRIVE|4MOTION|QUATTRO|4MATIC|CROSS|COMPASS|TIGUAN|KUGA|QASHQAI|CAPTUR|KADJAR|3008|2008|5008|X[1-7]\b|Q[2-8]\b|GL[ABCES]\b|MACAN|CAYENNE|KAMIQ|KAROQ|KODIAQ|FORMENTOR|ATECA|ARONA|T-ROC|T-CROSS|JUKE|DUSTER|C5 AIRCROSS|C3 AIRCROSS|RAV4|CR-V|HR-V|TUCSON|SPORTAGE|XC[469]0|EVOQUE|DISCOVERY|DEFENDER|RANGE ROVER|ECOSPORT|PUMA\b/, 'SUV'],
    [/\b(108|208|308|C1|C3|CLIO|TWINGO|POLO|GOLF|IBIZA|LEON|FABIA|YARIS|AYGO|FIESTA|FOCUS|CORSA|ASTRA|I10|I20|I30|PICANTO|RIO|CEED|MICRA|SWIFT|SAXO|SERIE 1|CLASSE A|A1|A3|UP|MINI|PANDA|500|PUNTO|TIPO|SANDERO|MEGANE|CIVIC|JAZZ|MAZDA ?[23]|AURIS|COROLLA|MOKKA)\b/, 'HATCHBACK'],
    [/BERLINE|SEDAN|SERIE [3457]|CLASSE [CES]|A[4-8]\b|PASSAT|INSIGNIA|MONDEO|508|TALISMAN|QUATTROPORTE|GHIBLI|OCTAVIA|SUPERB|MODEL 3|MODEL S|ACCORD|CAMRY|XF\b|XE\b|S60|S90|C-CLASS|E-CLASS/, 'SEDAN'],
  ]
  for (const [pattern, style] of rules) if (pattern.test(text)) return style
  return 'OTHER'
}

function fuelType(energy: string | null): string | null {
  if (!energy) return null
  const value = energy.toLowerCase()
  if (value.includes('diesel') || value.includes('gazole')) return 'DIESEL'
  if (value.includes('électrique') || value.includes('electrique')) return 'ELECTRIC'
  if (value.includes('hybride')) return 'HYBRID'
  if (value.includes('essence') || value.includes('sans plomb')) return 'GASOLINE'
  if (value.includes('gpl') || value.includes('ethanol') || value.includes('éthanol') || value.includes('e85')) return 'FLEX'
  return 'OTHER'
}

function transmission(value: string | null): string | null {
  if (!value) return null
  if (/auto/i.test(value)) return 'AUTOMATIC'
  if (/manu/i.test(value)) return 'MANUAL'
  return null
}

/** Titre lisible : le réseau publie tout en capitales, Meta le déconseille. */
function titleCase(text: string): string {
  return text
    .toLowerCase()
    .replace(/(^|[\s\-/(])([a-zà-ÿ])/g, (match, before: string, letter: string) => before + letter.toUpperCase())
    .replace(/\b(Tdi|Tsi|Tfsi|Hdi|Dci|Cdi|Bluehdi|Dsg|Bva|Bvm|Cvt|Gt|Gti|Rs|Amg|Awd|Xdrive|4matic|Suv|Led|Gps|Abs|Esp|Usb|Hud|Jbl|Bmw|Ds|Vw|Mini|Ii|Iii|Iv|Vi|Vii|Ch|Cv)\b/g, (m) => m.toUpperCase())
    .replace(/\bCh\b/g, 'ch')
}

/** Descriptif sans lien ni texte promotionnel, formé à partir des données. */
function description(listing: Listing): string {
  const lines: string[] = []
  const facts = [
    listing.year ? `Année ${listing.year}` : null,
    listing.mileage != null ? formatKm(listing.mileage) : null,
    listing.energy,
    listing.transmission ? `Boîte ${listing.transmission.toLowerCase()}` : null,
    listing.color ? `Couleur ${listing.color.toLowerCase()}` : null,
    listing.din_power ? `${listing.din_power} ch` : null,
    listing.fiscal_power ? `${listing.fiscal_power} CV fiscaux` : null,
    listing.doors ? `${listing.doors} portes` : null,
  ].filter(Boolean)
  lines.push(`${titleCase(listing.title)}.`)
  if (facts.length) lines.push(facts.join(' · ') + '.')
  lines.push(
    `Véhicule d'occasion vendu par un particulier avec l'accompagnement de l'agence Transakauto de Montluçon : dossier vérifié, garantie 3 mois comprise dans les frais d'intermédiation${listing.fees != null ? ` (${listing.fees} €)` : ''}, paiement sécurisé. Visible sur rendez-vous à ${SITE.address.city}.`,
  )
  if (listing.equipment.length) lines.push(`Équipements : ${listing.equipment.slice(0, 40).join(', ')}.`)
  return lines.join('\n').slice(0, 4900)
}

function item(listing: Listing): string {
  const images = listing.photos.slice(0, 20)
  const fields: [string, string | number | null | undefined][] = [
    ['vehicle_id', listing.source_ref],
    ['title', titleCase(listing.title).slice(0, 500)],
    ['description', description(listing)],
    ['url', listingUrl(listing)],
    ['make', listing.brand ? titleCase(listing.brand) : 'Autre'],
    ['model', listing.model ? titleCase(listing.model) : titleCase(listing.title).split(' ').slice(1, 3).join(' ')],
    ['year', listing.year ?? new Date().getFullYear()],
    ['body_style', bodyStyle(listing)],
    ['fuel_type', fuelType(listing.energy)],
    ['transmission', transmission(listing.transmission)],
    ['price', `${listing.price ?? 0} EUR`],
    ['exterior_color', listing.color ?? 'Autre'],
    ['state_of_vehicle', 'USED'],
    ['condition', 'GOOD'],
    ['availability', 'AVAILABLE'],
    ['date_first_on_lot', listing.first_seen_at.slice(0, 10)],
    ['latitude', SITE.geo.latitude],
    ['longitude', SITE.geo.longitude],
    ['dealer_name', SITE.name],
    ['dealer_phone', SITE.phone],
    ['dealer_privacy_policy_url', `${SITE.url}/confidentialite`],
    ['stock_number', listing.source_ref],
    ['custom_label_0', listing.fees != null ? `Frais ${listing.fees} €` : null],
  ]
  const body = fields
    .filter(([, value]) => value !== null && value !== undefined && value !== '')
    .map(([name, value]) => `    <${name}>${escape(value)}</${name}>`)
  body.push(
    `    <mileage>\n      <value>${listing.mileage ?? 0}</value>\n      <unit>KM</unit>\n    </mileage>`,
    ...images.map((url) => `    <image>\n      <url>${escape(url)}</url>\n    </image>`),
    `    <address format="simple">\n      <component name="addr1">${escape(SITE.address.street)}</component>\n      <component name="city">${escape(SITE.address.city)}</component>\n      <component name="region">Auvergne-Rhône-Alpes</component>\n      <component name="postal_code">${SITE.address.postalCode}</component>\n      <component name="country">France</component>\n    </address>`,
  )
  return `  <listing>\n${body.join('\n')}\n  </listing>`
}

export async function GET() {
  const listings = (await fetchActiveListings()).filter((listing) => listing.photos.length > 0 && listing.price)
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<listings>\n  <title>${escape(SITE.name)} — véhicules en vente</title>\n  <link rel="self" href="${escape(listingUrl({ slug: 'flux/meta.xml' }))}"/>\n${listings.map(item).join('\n')}\n</listings>\n`
  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=600' },
  })
}
