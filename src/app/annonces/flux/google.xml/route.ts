import { bodyStyle, humanTitle, listingName, listingSeoDescription, listingUrl, type Listing } from '@/lib/listings'
import { fetchActiveListings } from '@/lib/listings-data'
import { SITE } from '@/lib/site'

export const revalidate = 600

/**
 * Flux « annonces de véhicules » pour Google Merchant Center (RSS 2.0,
 * espace de noms g:, mêmes conventions que les flux Shopping). Attributs
 * obligatoires : id, google_product_category 916, vehicle_fulfillment, link,
 * image_link, price, brand, model, year, mileage, color, condition. Le VIN
 * est facultatif en France ; l'id (référence réseau) figure sur la fiche.
 *
 * Vente « en magasin » uniquement, avec le code de la fiche d'établissement
 * Google (GOOGLE_STORE_CODE) et un link_template. L'option « online » est
 * réservée aux comptes approuvés pour la livraison dans tout le pays :
 * déclarée sans approbation, elle rend tout le flux inéligible (décembre 2026).
 *
 * URL : https://annonces.transakautomontlucon.com/flux/google.xml
 */

const STORE_CODE = process.env.GOOGLE_STORE_CODE ?? ''

const escape = (value: string | number | null | undefined): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const BODY: Record<string, string> = {
  SUV: 'suv',
  HATCHBACK: 'hatchback',
  SEDAN: 'sedan',
  WAGON: 'station_wagon',
  COUPE: 'coupe',
  CONVERTIBLE: 'convertible',
  MINIVAN: 'minivan',
  VAN: 'full_size_van',
  TRUCK: 'truck',
}

/** Options qui déclenchent à tort le filtre « tabac et produits associés » de Merchant Center (cendrier, allume-cigare, pack fumeur). */
const TOBACCO = /fumeur|cigar|cendrier|tabac|briquet/i

/**
 * Photos écartées du flux Google : son filtre « tabac » refuse une annonce dès
 * qu'une image montre une cigarette, même sur un autocollant « interdit de
 * fumer » (Jaguar XFR, bas de porte, décembre 2026). Identifiant final de l'URL mytransak.
 */
const EXCLUDED_PHOTOS = new Set(['01a09fe8-27f5-7f3b-86e3-9b6e14040fdf'])
const feedPhotos = (listing: Listing): string[] => listing.photos.filter((photo) => !EXCLUDED_PHOTOS.has(photo.split('/').pop() ?? ''))

function engine(energy: string | null): string | null {
  if (!energy) return null
  const value = energy.toLowerCase()
  if (value.includes('rechargeable') || value.includes('plug')) return 'plug-in_hybrid'
  if (value.includes('hybride')) return 'hybrid'
  if (value.includes('diesel') || value.includes('gazole')) return 'diesel'
  if (value.includes('électrique') || value.includes('electrique')) return 'electric'
  if (value.includes('essence') || value.includes('sans plomb')) return 'petrol'
  if (value.includes('gpl')) return 'lpg'
  if (value.includes('gnv') || value.includes('méthane')) return 'methane'
  return 'other'
}

/** Modèle sans finition : le champ modèle du réseau, sinon le deuxième mot du titre. */
function model(listing: Listing): string {
  if (listing.model) return humanTitle(listing.model)
  const words = listing.title.split(/\s+/)
  return humanTitle(words[1] ?? words[0])
}

function item(listing: Listing): string {
  const url = `${listingUrl(listing)}?utm_source=google&utm_medium=vehicle_ads`
  const lines: string[] = [
    `<g:id>${escape(listing.source_ref)}</g:id>`,
    // Forme recommandée par Google pour les véhicules : nom compact puis millésime (« Nissan X-Trail 1.5 Hybride 213 ch 2023 »).
    `<g:title>${escape(`${listingName(listing)}${listing.year ? ` ${listing.year}` : ''}`)}</g:title>`,
    `<g:description>${escape(listingSeoDescription(listing))}</g:description>`,
    `<g:google_product_category>916</g:google_product_category>`,
    `<g:link>${escape(url)}</g:link>`,
  ]
  if (STORE_CODE) {
    lines.push(
      `<g:vehicle_fulfillment><g:option>in_store</g:option><g:store_code>${escape(STORE_CODE)}</g:store_code></g:vehicle_fulfillment>`,
      `<g:link_template>${escape(url)}&amp;store={store_code}</g:link_template>`,
    )
  } else {
    // Sans code magasin, Google exige au moins une option : « en magasin » sans code reste accepté en diagnostic.
    lines.push(`<g:vehicle_fulfillment><g:option>in_store</g:option></g:vehicle_fulfillment>`)
  }
  const photos = feedPhotos(listing)
  lines.push(`<g:image_link>${escape(photos[0])}</g:image_link>`)
  for (const photo of photos.slice(1, 11)) lines.push(`<g:additional_image_link>${escape(photo)}</g:additional_image_link>`)
  lines.push(
    `<g:price>${(listing.price ?? 0).toFixed(2)} EUR</g:price>`,
    `<g:vehicle_price_type>vehicle_base_price</g:vehicle_price_type>`,
    `<g:brand>${escape(listing.brand ? humanTitle(listing.brand) : listing.title.split(/\s+/)[0])}</g:brand>`,
    `<g:model>${escape(model(listing))}</g:model>`,
    `<g:year>${listing.year ?? (listing.first_registration ? listing.first_registration.slice(0, 4) : new Date().getFullYear())}</g:year>`,
    `<g:mileage>${listing.mileage ?? 0} KM</g:mileage>`,
    `<g:color>${escape(listing.color ?? 'Autre')}</g:color>`,
    `<g:condition>Used</g:condition>`,
  )
  const fuel = engine(listing.energy)
  if (fuel) lines.push(`<g:engine>${fuel}</g:engine>`)
  const body = BODY[bodyStyle(listing)]
  if (body) lines.push(`<g:body_style>${body}</g:body_style>`)
  if (listing.first_registration) lines.push(`<g:date_first_registered>${listing.first_registration.slice(0, 7)}</g:date_first_registered>`)
  for (const option of listing.equipment.filter((item) => !TOBACCO.test(item)).slice(0, 200)) lines.push(`<g:vehicle_option>${escape(option.slice(0, 256))}</g:vehicle_option>`)
  if (listing.brand) lines.push(`<g:custom_label_0>${escape(humanTitle(listing.brand))}</g:custom_label_0>`)
  if (listing.transmission) lines.push(`<g:custom_label_1>${escape(listing.transmission)}</g:custom_label_1>`)
  return `<item>\n${lines.map((line) => `  ${line}`).join('\n')}\n</item>`
}

export async function GET() {
  const listings = (await fetchActiveListings()).filter((listing) => feedPhotos(listing).length > 0 && listing.price && listing.mileage != null)
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
<title>${escape(SITE.name)} — véhicules en vente</title>
<link>${escape(listingUrl({ slug: '' }).replace(/\/$/, ''))}</link>
<description>Voitures d'occasion en vente à l'agence Transakauto de Montluçon.</description>
${listings.map(item).join('\n')}
</channel>
</rss>
`
  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=600' },
  })
}
