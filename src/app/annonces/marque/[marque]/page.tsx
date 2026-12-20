import type { Metadata } from 'next'
import Link from 'next/link'
import { permanentRedirect } from 'next/navigation'
import { ListingCard } from '@/components/annonces/listing-card'
import { JsonLd } from '@/components/json-ld'
import { ANNONCES_URL, brandCounts, brandLabel, brandPath, brandSlug, formatPrice, humanTitle, listingName, listingUrl } from '@/lib/listings'
import { fetchActiveListings } from '@/lib/listings-data'
import { SITE } from '@/lib/site'

export const revalidate = 600

type Params = Promise<{ marque: string }>

/**
 * Page « marque » : toutes les voitures d'une marque en vente à l'agence,
 * indexable (une requête type « BMW occasion Montluçon »). Elle disparaît
 * du plan du site quand la marque n'a plus de véhicule en ligne, et son URL
 * renvoie alors vers la liste (plutôt qu'une 404 signalée par Search Console),
 * dès `generateMetadata` pour que le statut parte avant la page.
 */
async function brandListings(slug: string) {
  const all = await fetchActiveListings()
  const listings = all.filter((listing) => listing.brand && brandSlug(listing.brand) === slug)
  const brand = listings[0]?.brand ? brandLabel(listings[0].brand) : null
  return { all, brand, listings }
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { marque } = await params
  const { brand, listings } = await brandListings(marque)
  if (!brand) permanentRedirect(ANNONCES_URL)
  const prices = listings.map((listing) => listing.price).filter((value): value is number => value != null)
  const from = prices.length ? ` à partir de ${formatPrice(Math.min(...prices))}` : ''
  return {
    title: { absolute: `${brand} d'occasion à Montluçon : ${listings.length} véhicule${listings.length > 1 ? 's' : ''} | Transakauto` },
    description: `${brand} d'occasion en vente à l'agence Transakauto de Montluçon (Allier)${from} : ${Array.from(
      new Set(listings.map((listing) => humanTitle(listing.model ?? listing.title.split(' ').slice(1, 3).join(' ')))),
    )
      .slice(0, 4)
      .join(', ')}. Garantie 3 mois incluse, paiement sécurisé, visibles sur rendez-vous.`,
    alternates: { canonical: `${ANNONCES_URL}${brandPath(brand)}` },
    openGraph: { title: `${brand} d'occasion à Montluçon`, url: `${ANNONCES_URL}${brandPath(brand)}`, images: listings[0]?.photos.slice(0, 1) ?? [] },
  }
}

export default async function BrandPage({ params }: { params: Params }) {
  const { marque } = await params
  const { all, brand, listings } = await brandListings(marque)
  if (!brand) permanentRedirect(ANNONCES_URL)
  const others = brandCounts(all).filter((item) => item.slug !== marque)
  const models = Array.from(new Set(listings.map((listing) => listing.model).filter((value): value is string => Boolean(value)).map(humanTitle)))

  return (
    <>
      <section className="bg-ink text-white">
        <div className="mx-auto max-w-7xl px-5 py-12 sm:py-16">
          <nav aria-label="Fil d'Ariane" className="text-[11px] uppercase tracking-[0.28em] text-accent">
            <Link href="/" className="hover:text-white">
              Nos véhicules
            </Link>
            <span className="mx-2 text-white/40">/</span>
            <span className="text-white/70">{brand}</span>
          </nav>
          <h1 className="mt-4 text-3xl font-light sm:text-5xl">
            <strong className="font-semibold">{brand}</strong> d&apos;occasion à Montluçon
          </h1>
          <p className="mt-5 max-w-2xl text-sm leading-relaxed text-white/70">
            {listings.length} {brand} en vente à l&apos;agence Transakauto de Montluçon{models.length ? ` : ${models.join(', ')}` : ''}. Chaque
            véhicule est vendu avec une garantie 3 mois incluse, un paiement sécurisé et l&apos;accompagnement d&apos;un conseiller de
            l&apos;agence. Essai sur rendez-vous au {SITE.phoneDisplay}.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-10">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-lg font-semibold">
            {listings.length} véhicule{listings.length > 1 ? 's' : ''} {brand}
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

        {others.length > 0 && (
          <div className="mt-14">
            <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-graphite">Autres marques en vente à l&apos;agence</h2>
            <ul className="mt-4 flex flex-wrap gap-2">
              {others.map((item) => (
                <li key={item.brand}>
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
          </div>
        )}
      </section>

      <JsonLd
        data={{
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: "Voitures d'occasion à Montluçon", item: ANNONCES_URL },
            { '@type': 'ListItem', position: 2, name: `${brand} d'occasion`, item: `${ANNONCES_URL}${brandPath(brand)}` },
          ],
        }}
      />
      <JsonLd
        data={{
          '@type': 'ItemList',
          name: `${brand} d'occasion en vente à Montluçon`,
          numberOfItems: listings.length,
          itemListElement: listings.map((listing, index) => ({ '@type': 'ListItem', position: index + 1, url: listingUrl(listing), name: listingName(listing), image: listing.photos[0] })),
        }}
      />
    </>
  )
}
