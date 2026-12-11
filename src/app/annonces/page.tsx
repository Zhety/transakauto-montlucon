import type { Metadata } from 'next'
import { ListingFilters } from '@/components/annonces/filters'
import { ListingCard } from '@/components/annonces/listing-card'
import { JsonLd } from '@/components/json-ld'
import { ANNONCES_URL, applyFilters, distinct, listingUrl, parseFilters } from '@/lib/listings'
import { fetchActiveListings } from '@/lib/listings-data'
import { SITE } from '@/lib/site'

export const revalidate = 600

export const metadata: Metadata = {
  title: "Voitures d'occasion à Montluçon : nos véhicules en vente",
  alternates: { canonical: ANNONCES_URL },
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>

export default async function AnnoncesPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams
  const filters = parseFilters(params)
  const all = await fetchActiveListings()
  const shown = applyFilters(all, filters)
  const active = Boolean(filters.brand || filters.energy || filters.transmission || filters.priceMax)

  return (
    <>
      <section className="bg-ink text-white">
        <div className="mx-auto max-w-7xl px-5 py-14 text-center sm:py-20">
          <p className="text-[11px] font-medium uppercase tracking-[0.28em] text-accent">
            Transakauto Montluçon : achat et vente de voitures d&apos;occasion dans l&apos;Allier
          </p>
          <h1 className="mt-4 text-3xl font-light sm:text-5xl">
            Trouvez le véhicule <strong className="font-semibold">qui vous correspond</strong>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-sm leading-relaxed text-white/70">
            Les voitures ci-dessous appartiennent à des particuliers qui nous ont confié leur vente. Vous achetez la voiture
            d&apos;un particulier, avec l&apos;accompagnement de l&apos;agence : dossier vérifié, garantie 3 mois comprise dans les
            frais d&apos;intermédiation, paiement sécurisé.
          </p>
          <div className="mt-6 inline-flex items-center gap-3 rounded-full bg-white px-5 py-2.5 text-left text-ink">
            <span className="text-accent" aria-hidden>
              ●
            </span>
            <span className="text-sm">
              <strong className="block text-xs uppercase tracking-wide">Transakauto Montluçon</strong>
              {SITE.address.street}, {SITE.address.postalCode} {SITE.address.city}
            </span>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5">
        <div className="-mt-7 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-3xl border border-line bg-white px-6 py-3 text-center text-sm shadow-sm sm:rounded-full">
          <span>Vous avez un modèle en particulier en tête ?</span>
          <strong>Transakauto recherche pour vous !</strong>
          <a href={`tel:${SITE.phone.replace(/\s/g, '')}`} className="font-semibold text-accent-ink underline-offset-2 hover:underline">
            {SITE.phoneDisplay}
          </a>
        </div>

        <div className="mt-8">
          <ListingFilters
            filters={filters}
            brands={distinct(all, 'brand')}
            energies={distinct(all, 'energy')}
            transmissions={distinct(all, 'transmission')}
            active={active}
          />
        </div>

        <div className="mt-8 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="whitespace-nowrap text-lg font-semibold">
            {shown.length} véhicule{shown.length > 1 ? 's' : ''}
            {active && all.length !== shown.length ? ` sur ${all.length}` : ''}
          </h2>
          <p className="text-xs text-muted">Prix hors carte grise et hors frais d&apos;intermédiation</p>
        </div>

        {shown.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-dashed border-line bg-white p-10 text-center text-sm text-graphite">
            {all.length === 0
              ? "Les annonces sont en cours de publication. Appelez l'agence pour connaître les véhicules disponibles."
              : 'Aucun véhicule ne correspond à ces critères. Élargissez la recherche ou appelez-nous : nous recherchons pour vous.'}
          </div>
        ) : (
          <ul className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {shown.map((listing, index) => (
              <li key={listing.id}>
                <ListingCard listing={listing} priority={index < 4} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <JsonLd
        data={{
          '@type': 'ItemList',
          name: "Voitures d'occasion en vente à Montluçon",
          numberOfItems: shown.length,
          itemListElement: shown.slice(0, 50).map((listing, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            url: listingUrl(listing),
            name: listing.title,
          })),
        }}
      />
    </>
  )
}
