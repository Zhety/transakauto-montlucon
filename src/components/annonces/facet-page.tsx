import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ListingCard } from '@/components/annonces/listing-card'
import { JsonLd } from '@/components/json-ld'
import {
  ANNONCES_URL,
  brandCounts,
  DEALER_ID,
  dealerJsonLd,
  facetCounts,
  facetPath,
  findFacet,
  fitDescription,
  formatPrice,
  listingName,
  listingUrl,
  WEBSITE_ID,
  websiteJsonLd,
  type Facet,
  type FacetKind,
  type Listing,
} from '@/lib/listings'
import { fetchActiveListings } from '@/lib/listings-data'
import { SITE } from '@/lib/site'

/**
 * Page « famille » : les voitures d'une carrosserie, d'une énergie ou d'une
 * boîte (« SUV d'occasion Montluçon », « voiture hybride occasion Montluçon »,
 * « boîte automatique occasion Montluçon »). Mêmes rôles que la page marque :
 * une entrée indexable par requête, et des liens vers chaque fiche. Elle sort
 * du plan du site dès qu'elle est vide.
 */
const KIND_LABEL: Record<FacetKind, string> = { carrosserie: 'Par type de véhicule', energie: 'Par énergie', boite: 'Par boîte de vitesses' }

async function facetListings(kind: FacetKind, slug: string): Promise<{ facet: Facet | undefined; all: Listing[]; listings: Listing[] }> {
  const facet = findFacet(kind, slug)
  const all = await fetchActiveListings()
  return { facet, all, listings: facet ? all.filter(facet.test) : [] }
}

const facetUrl = (facet: Facet) => `${ANNONCES_URL}${facetPath(facet)}`

function summary(facet: Facet, listings: Listing[]): { count: string; from: string; brands: string[]; models: string[] } {
  const prices = listings.map((listing) => listing.price).filter((value): value is number => value != null)
  return {
    count: `${listings.length} ${listings.length > 1 ? 'véhicules' : 'véhicule'}`,
    from: prices.length ? ` à partir de ${formatPrice(Math.min(...prices))}` : '',
    brands: brandCounts(listings).map((item) => item.brand),
    models: Array.from(new Set(listings.map((listing) => listingName(listing).split(' ').slice(0, 3).join(' ')))),
  }
}

export async function facetMetadata(kind: FacetKind, slug: string): Promise<Metadata> {
  const { facet, listings } = await facetListings(kind, slug)
  if (!facet || !listings.length) return { title: 'Page introuvable', robots: { index: false } }
  const { count, from, models } = summary(facet, listings)
  let title = `${facet.title} à Montluçon : ${count}`
  if (title.length > 70) title = `${facet.title} à Montluçon`
  if (title.length <= 56) title += ' | Transakauto'
  return {
    title: { absolute: title },
    description: fitDescription(`${facet.title} à l'agence Transakauto de Montluçon (Allier)${from} : ${models.slice(0, 3).join(', ')}.`),
    alternates: { canonical: facetUrl(facet) },
    robots: process.env.NEXT_PUBLIC_NOINDEX === 'true' ? { index: false } : { index: true, follow: true, 'max-image-preview': 'large' },
    openGraph: { type: 'website', locale: 'fr_FR', siteName: SITE.name, title: `${facet.title} à Montluçon`, url: facetUrl(facet), images: listings[0]?.photos.slice(0, 1) ?? [] },
  }
}

export async function FacetPage({ kind, slug }: { kind: FacetKind; slug: string }) {
  const { facet, all, listings } = await facetListings(kind, slug)
  if (!facet || !listings.length) notFound()
  const { count, from, brands, models } = summary(facet, listings)
  const siblings = facetCounts(all, kind).filter((entry) => entry.facet.slug !== slug)
  const others = (['carrosserie', 'energie', 'boite'] as FacetKind[]).filter((other) => other !== kind).flatMap((other) => facetCounts(all, other))
  const url = facetUrl(facet)

  return (
    <>
      <section className="bg-ink text-white">
        <div className="mx-auto max-w-7xl px-5 py-12 sm:py-16">
          <nav aria-label="Fil d'Ariane" className="text-[11px] uppercase tracking-[0.28em] text-accent">
            <Link href="/" className="hover:text-white">
              Nos véhicules
            </Link>
            <span className="mx-2 text-white/40">/</span>
            <span className="text-white/70">{facet.label}</span>
          </nav>
          <h1 className="mt-4 text-3xl font-light sm:text-5xl">
            <strong className="font-semibold">{facet.title}</strong> à Montluçon
          </h1>
          <p className="mt-5 max-w-2xl text-sm leading-relaxed text-white/70">
            {count}
            {from} en vente à l&apos;agence Transakauto de Montluçon{brands.length ? ` : ${brands.slice(0, 8).join(', ')}` : ''}
            {models.length ? `, dont ${models.slice(0, 5).join(', ')}` : ''}. Chaque véhicule est vendu avec une garantie 3 mois incluse, un paiement
            sécurisé et l&apos;accompagnement d&apos;un conseiller de l&apos;agence. Essai sur rendez-vous au {SITE.phoneDisplay}.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-10">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-lg font-semibold">
            {count} · {facet.label}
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

        {siblings.length > 0 && (
          <nav aria-label={KIND_LABEL[kind]} className="mt-14">
            <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-graphite">{KIND_LABEL[kind]}</h2>
            <ul className="mt-4 flex flex-wrap gap-2">
              {siblings.map((entry) => (
                <li key={entry.facet.slug}>
                  <Link href={facetPath(entry.facet)} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-4 py-2 text-sm hover:border-ink">
                    {entry.facet.label}
                    <span className="text-xs text-muted">{entry.count}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}

        {others.length > 0 && (
          <nav aria-label="Autres familles" className="mt-10">
            <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-graphite">Affiner</h2>
            <ul className="mt-4 flex flex-wrap gap-2">
              {others.map((entry) => (
                <li key={`${entry.facet.kind}-${entry.facet.slug}`}>
                  <Link href={facetPath(entry.facet)} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-4 py-2 text-sm hover:border-ink">
                    {entry.facet.label}
                    <span className="text-xs text-muted">{entry.count}</span>
                  </Link>
                </li>
              ))}
              {brandCounts(all).map((item) => (
                <li key={item.slug}>
                  <Link href={`/marque/${item.slug}`} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-4 py-2 text-sm hover:border-ink">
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
                { '@type': 'ListItem', position: 2, name: facet.title, item: url },
              ],
            },
            {
              '@type': 'CollectionPage',
              '@id': `${url}#page`,
              url,
              name: `${facet.title} à Montluçon`,
              inLanguage: 'fr-FR',
              isPartOf: { '@id': WEBSITE_ID },
              about: { '@id': DEALER_ID },
              breadcrumb: { '@id': `${url}#ariane` },
              mainEntity: {
                '@type': 'ItemList',
                name: `${facet.title} en vente à Montluçon`,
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
