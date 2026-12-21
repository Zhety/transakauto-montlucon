import type { Metadata } from 'next'
import Link from 'next/link'
import { permanentRedirect } from 'next/navigation'
import { ListingCard } from '@/components/annonces/listing-card'
import { JsonLd } from '@/components/json-ld'
import {
  ANNONCES_URL,
  brandCounts,
  brandLabel,
  brandPath,
  brandSlug,
  DEALER_ID,
  dealerJsonLd,
  fitDescription,
  formatPrice,
  listingIndexable,
  listingName,
  listingPath,
  listingUrl,
  modelCounts,
  modelFullName,
  modelLabel,
  modelPath,
  modelSlug,
  WEBSITE_ID,
  websiteJsonLd,
  type Listing,
} from '@/lib/listings'
import { fetchActiveListings, fetchRemovedListings } from '@/lib/listings-data'
import { SITE } from '@/lib/site'

/**
 * Page « marque » (/marque/bmw) et page « modèle » (/marque/bmw/x2) : une
 * entrée indexable par requête (« BMW occasion Montluçon », « BMW X2 occasion
 * Montluçon »). Rien n'est déclaré à la main : la page existe dès qu'un
 * véhicule de la marque ou du modèle entre en stock, et elle reste en place
 * après la vente (dernières vendues, autres véhicules proches, recherche sur
 * demande) pour ne pas perdre son référencement entre deux arrivages. Sans
 * stock, elle reste indexée 30 jours après la dernière vente, puis passe en
 * noindex jusqu'au prochain véhicule.
 */
const SOLD_WINDOW_DAYS = 30
const DAY = 86_400_000

const monthYear = (iso: string | null | undefined): string | null => {
  if (!iso) return null
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'Europe/Paris' }).format(date)
}

const soldAt = (listing: Listing): string => listing.removed_at ?? listing.updated_at

interface Stock {
  /** « BMW » ou « BMW X2 ». */
  name: string
  brand: string
  brandSlug: string
  model: string | null
  path: string
  url: string
  all: Listing[]
  listings: Listing[]
  sold: Listing[]
  /** Autres véhicules de la marque en stock (page modèle), ou derniers arrivages quand la page est vide. */
  fallback: Listing[]
  indexable: boolean
}

async function loadStock(marque: string, modele?: string): Promise<Stock | null> {
  const [all, removed] = await Promise.all([fetchActiveListings(), fetchRemovedListings()])
  const match = (listing: Listing) =>
    Boolean(listing.brand) && brandSlug(listing.brand!) === marque && (modele === undefined || (Boolean(listing.model) && modelSlug(listing.model!) === modele))
  const listings = all.filter(match)
  const sold = removed.filter(match)
  const sample = listings[0] ?? sold[0]
  if (!sample?.brand) return null
  const brand = brandLabel(sample.brand)
  const model = modele === undefined ? null : modelLabel(sample.model!)
  const path = modele === undefined ? brandPath(sample.brand) : modelPath(sample.brand, sample.model!)
  const sameBrand = all.filter((listing) => listing.brand && brandSlug(listing.brand) === marque && !listings.includes(listing))
  const fallback = modele !== undefined && sameBrand.length ? sameBrand : listings.length ? [] : all.slice(0, 8)
  const lastSale = sold[0] ? new Date(soldAt(sold[0])).getTime() : 0
  return {
    name: modele === undefined ? brand : modelFullName(sample.brand, sample.model!),
    brand,
    brandSlug: marque,
    model,
    path,
    url: `${ANNONCES_URL}${path}`,
    all,
    listings,
    sold,
    fallback,
    indexable: listings.length > 0 || Date.now() - lastSale < SOLD_WINDOW_DAYS * DAY,
  }
}

const countLabel = (count: number) => `${count} véhicule${count > 1 ? 's' : ''}`

function priceFrom(listings: Listing[]): string {
  const prices = listings.map((listing) => listing.price).filter((value): value is number => value != null)
  if (!prices.length) return ''
  return listings.length > 1 ? ` à partir de ${formatPrice(Math.min(...prices))}` : ` à ${formatPrice(prices[0])}`
}

/** Ce qui distingue les véhicules de la page : les modèles d'une marque, ou les versions d'un modèle. */
function variety(stock: Stock): string[] {
  if (stock.model === null) return modelCounts(stock.listings).map((item) => item.model)
  return Array.from(new Set(stock.listings.map((listing) => listingName(listing))))
}

export async function stockMetadata(marque: string, modele?: string): Promise<Metadata> {
  const stock = await loadStock(marque, modele)
  // Marque ou modèle jamais vus : renvoi vers la page au-dessus (statut 308 émis avant la page).
  if (!stock) permanentRedirect(modele === undefined ? ANNONCES_URL : `${ANNONCES_URL}/marque/${marque}`)
  const { name, listings, sold } = stock
  let title = listings.length ? `${name} d'occasion à Montluçon : ${countLabel(listings.length)}` : `${name} d'occasion à Montluçon`
  // Au-delà de 70 caractères, le nombre de véhicules cède la place.
  if (title.length > 70) title = `${name} d'occasion à Montluçon`
  if (title.length <= 56) title += ' | Transakauto'
  const kinds = variety(stock)
  const description = listings.length
    ? fitDescription(`${name} d'occasion à l'agence Transakauto de Montluçon (Allier)${priceFrom(listings)}${kinds.length > 1 || stock.model === null ? ` : ${kinds.slice(0, 4).join(', ')}` : ''}.`)
    : fitDescription(
        `${name} d'occasion à Montluçon (Allier) : ${sold.length ? `dernière vente en ${monthYear(soldAt(sold[0]))}` : 'stock renouvelé chaque semaine'}. L'agence Transakauto recherche ce modèle pour vous.`,
      )
  const image = (listings[0] ?? stock.fallback[0])?.photos.slice(0, 1) ?? []
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: stock.url },
    robots: process.env.NEXT_PUBLIC_NOINDEX === 'true' || !stock.indexable ? { index: false, follow: true } : { index: true, follow: true, 'max-image-preview': 'large' },
    openGraph: { type: 'website', locale: 'fr_FR', siteName: SITE.name, title: `${name} d'occasion à Montluçon`, description, url: stock.url, images: image },
  }
}

const chip = 'inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-4 py-2 text-sm hover:border-ink'
const blockTitle = 'text-xs font-semibold uppercase tracking-[0.2em] text-graphite'

export async function StockPage({ marque, modele }: { marque: string; modele?: string }) {
  const stock = await loadStock(marque, modele)
  if (!stock) permanentRedirect(modele === undefined ? ANNONCES_URL : `${ANNONCES_URL}/marque/${marque}`)
  const { name, brand, model, all, listings, sold, fallback, url } = stock
  const brandModels = modelCounts(all.filter((listing) => listing.brand && brandSlug(listing.brand) === marque))
  const siblings = model === null ? brandModels : brandModels.filter((item) => item.path !== stock.path)
  const otherBrands = brandCounts(all).filter((item) => item.slug !== marque)
  const kinds = variety(stock)
  const recentlySold = sold.slice(0, 6)
  const lastSold = monthYear(sold[0] ? soldAt(sold[0]) : null)
  const brandUrl = `${ANNONCES_URL}/marque/${marque}`

  return (
    <>
      <section className="bg-ink text-white">
        <div className="mx-auto max-w-7xl px-5 py-12 sm:py-16">
          <nav aria-label="Fil d'Ariane" className="text-[11px] uppercase tracking-[0.28em] text-accent">
            <Link href="/" className="hover:text-white">
              Nos véhicules
            </Link>
            <span className="mx-2 text-white/40">/</span>
            {model === null ? (
              <span className="text-white/70">{brand}</span>
            ) : (
              <>
                <Link href={`/marque/${marque}`} className="hover:text-white">
                  {brand}
                </Link>
                <span className="mx-2 text-white/40">/</span>
                <span className="text-white/70">{model}</span>
              </>
            )}
          </nav>
          <h1 className="mt-4 text-3xl font-light sm:text-5xl">
            <strong className="font-semibold">{name}</strong> d&apos;occasion à Montluçon
          </h1>
          {listings.length > 0 ? (
            <p className="mt-5 max-w-2xl text-sm leading-relaxed text-white/70">
              {listings.length} {name} en vente à l&apos;agence Transakauto de Montluçon
              {priceFrom(listings)}
              {kinds.length > 1 || model === null ? ` : ${kinds.slice(0, 8).join(', ')}` : ''}. Chaque véhicule est vendu avec une garantie 3 mois incluse,
              un paiement sécurisé et l&apos;accompagnement d&apos;un conseiller de l&apos;agence. Essai sur rendez-vous au {SITE.phoneDisplay}.
            </p>
          ) : (
            <p className="mt-5 max-w-2xl text-sm leading-relaxed text-white/70">
              Pas de {name} en vente à l&apos;agence Transakauto de Montluçon aujourd&apos;hui
              {lastSold ? ` : dernière vente en ${lastSold}` : ''}. Le stock change chaque semaine, et l&apos;agence peut rechercher{' '}
              {model === null ? 'le véhicule de cette marque qu’il vous faut' : 'ce modèle pour vous'}. Appelez le{' '}
              <a href={`tel:${SITE.phone.replace(/\s/g, '')}`} className="font-semibold text-white underline underline-offset-2">
                {SITE.phoneDisplay}
              </a>{' '}
              pour décrire le véhicule que vous cherchez.
            </p>
          )}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-10">
        {listings.length > 0 && (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 className="text-lg font-semibold">
                {countLabel(listings.length)} {name}
              </h2>
              <p className="text-xs text-muted">Prix hors carte grise et hors frais d&apos;intermédiation</p>
            </div>
            <ul className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {listings.map((listing, index) => (
                <li key={listing.id}>
                  <ListingCard listing={listing} priority={index < 4} />
                </li>
              ))}
            </ul>
          </>
        )}

        {fallback.length > 0 && (
          <div className={listings.length ? 'mt-14' : ''}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 className="text-lg font-semibold">{model !== null && fallback[0].brand && brandSlug(fallback[0].brand) === marque ? `Autres véhicules ${brand} en vente à l'agence` : "Derniers véhicules arrivés à l'agence"}</h2>
              <p className="text-xs text-muted">Prix hors carte grise et hors frais d&apos;intermédiation</p>
            </div>
            <ul className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {fallback.slice(0, 8).map((listing, index) => (
                <li key={listing.id}>
                  <ListingCard listing={listing} priority={!listings.length && index < 4} />
                </li>
              ))}
            </ul>
          </div>
        )}

        {recentlySold.length > 0 && (
          <div className="mt-14">
            <h2 className={blockTitle}>{name} : dernières ventes de l&apos;agence</h2>
            <ul className="mt-4 space-y-1.5 text-sm text-graphite">
              {recentlySold.map((listing) => {
                const label = `${listingName(listing)}${listing.year ? ` ${listing.year}` : ''}`
                const when = monthYear(soldAt(listing))
                return (
                  <li key={listing.id}>
                    {listingIndexable(listing) ? (
                      <Link href={listingPath(listing)} className="font-medium text-ink underline-offset-2 hover:underline">
                        {label}
                      </Link>
                    ) : (
                      <span className="font-medium text-ink">{label}</span>
                    )}
                    {when ? `, vente conclue en ${when}` : ', vente conclue'}
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        {siblings.length > 0 && (
          <nav aria-label={`Modèles ${brand}`} className="mt-14">
            <h2 className={blockTitle}>{model === null ? `Modèles ${brand} en vente à l'agence` : `Autres modèles ${brand} en vente à l'agence`}</h2>
            <ul className="mt-4 flex flex-wrap gap-2">
              {siblings.map((item) => (
                <li key={item.path}>
                  <Link href={item.path} className={chip}>
                    {item.name}
                    <span className="text-xs text-muted">{item.count}</span>
                  </Link>
                </li>
              ))}
              {model !== null && (
                <li>
                  <Link href={`/marque/${marque}`} className={chip}>
                    Tous les véhicules {brand}
                  </Link>
                </li>
              )}
            </ul>
          </nav>
        )}

        {otherBrands.length > 0 && (
          <nav aria-label="Autres marques" className="mt-14">
            <h2 className={blockTitle}>Autres marques en vente à l&apos;agence</h2>
            <ul className="mt-4 flex flex-wrap gap-2">
              {otherBrands.map((item) => (
                <li key={item.brand}>
                  <Link href={`/marque/${item.slug}`} className={chip}>
                    {item.brand}
                    <span className="text-xs text-muted">{item.count}</span>
                  </Link>
                </li>
              ))}
              <li>
                <Link href="/" className="inline-flex items-center rounded-full bg-ink px-4 py-2 text-sm text-white">
                  Toutes les annonces
                </Link>
              </li>
            </ul>
          </nav>
        )}
      </section>

      <JsonLd
        data={{
          '@graph': [
            dealerJsonLd(),
            websiteJsonLd(),
            {
              '@type': 'BreadcrumbList',
              '@id': `${url}#ariane`,
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: "Voitures d'occasion à Montluçon", item: ANNONCES_URL },
                { '@type': 'ListItem', position: 2, name: `${brand} d'occasion`, item: brandUrl },
                ...(model === null ? [] : [{ '@type': 'ListItem', position: 3, name: `${name} d'occasion`, item: url }]),
              ],
            },
            {
              '@type': 'CollectionPage',
              '@id': `${url}#page`,
              url,
              name: `${name} d'occasion à Montluçon`,
              inLanguage: 'fr-FR',
              isPartOf: { '@id': WEBSITE_ID },
              about: { '@id': DEALER_ID },
              breadcrumb: { '@id': `${url}#ariane` },
              mainEntity: {
                '@type': 'ItemList',
                name: `${name} d'occasion en vente à Montluçon`,
                numberOfItems: listings.length,
                itemListElement: listings.map((listing, index) => ({
                  '@type': 'ListItem',
                  position: index + 1,
                  url: listingUrl(listing),
                  name: listingName(listing),
                  image: listing.photos[0],
                })),
              },
            },
          ],
        }}
      />
    </>
  )
}
