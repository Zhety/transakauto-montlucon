import type { Metadata } from 'next'
import { ListingFilters } from '@/components/annonces/filters'
import { ListingCard } from '@/components/annonces/listing-card'
import { JsonLd } from '@/components/json-ld'
import Link from 'next/link'
import { ANNONCES_URL, applyFilters, brandCounts, dealerJsonLd, distinct, facetCounts, facetPath, listingName, listingUrl, parseFilters, websiteJsonLd, type FacetKind } from '@/lib/listings'
import { fetchActiveListings } from '@/lib/listings-data'
import { SITE } from '@/lib/site'

export const revalidate = 600

export const metadata: Metadata = {
  title: { absolute: "Voitures d'occasion à Montluçon (Allier) | Transakauto" },
  description:
    "Toutes les voitures d'occasion en vente à l'agence Transakauto de Montluçon (Allier) : garantie 3 mois incluse, paiement sécurisé, essai sur rendez-vous. Prix et photos à jour.",
  alternates: { canonical: ANNONCES_URL },
  openGraph: {
    type: 'website',
    locale: 'fr_FR',
    siteName: SITE.name,
    title: "Voitures d'occasion à Montluçon — Transakauto",
    url: ANNONCES_URL,
    images: [{ url: `${SITE.url}/opengraph-image`, width: 1200, height: 630 }],
  },
}

const FAQ = [
  {
    q: 'Que comprennent les frais d’intermédiation ?',
    a: 'Ils couvrent le courtage, le nettoyage du véhicule, une garantie 3 mois moteur, boîte et pont, et la plateforme de paiement sécurisé. Ils s’ajoutent au prix affiché et sont indiqués sur chaque fiche. Une garantie mécanique de 6 à 36 mois est possible en option.',
  },
  {
    q: 'Quels documents sont remis avec la voiture ?',
    a: 'La carte grise, le contrôle technique de moins de six mois, le certificat de situation administrative, le certificat de cession et les factures d’entretien disponibles. Le conseiller les passe en revue avec vous lors de la remise des clés.',
  },
  {
    q: 'Peut-on essayer une voiture avant d’acheter ?',
    a: 'Bien sûr. Les véhicules se visitent et s’essaient sur rendez-vous à Montluçon, 56 rue Eugène Sue. Appelez le 06 14 90 25 48 ou écrivez-nous depuis la fiche du véhicule.',
  },
  {
    q: 'Livrez-vous en dehors de Montluçon ?',
    a: 'Nos acheteurs viennent de toute la France. Nous organisons la vente à distance avec paiement sécurisé, et pouvons vous orienter pour l’acheminement du véhicule.',
  },
  {
    q: 'Comment se passe le paiement ?',
    a: 'Le règlement passe par une plateforme de paiement sécurisé : les fonds sont bloqués jusqu’à la remise du véhicule et des documents, ce qui protège l’acheteur comme le vendeur.',
  },
]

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
        <div className="mx-auto max-w-7xl px-5 pb-12 pt-8 text-center sm:pb-14 sm:pt-10">
          <p className="text-[11px] font-medium uppercase tracking-[0.28em] text-accent">
            Transakauto Montluçon : achat et vente de voitures d&apos;occasion dans l&apos;Allier
          </p>
          <h1 className="mt-3 text-3xl font-light sm:text-4xl">
            Voitures d&apos;occasion <strong className="font-semibold">à Montluçon</strong>
          </h1>
          <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-white/70">
            Des voitures d&apos;occasion vendues par l&apos;agence Transakauto de Montluçon, avec un conseiller qui vous accompagne
            de l&apos;essai à la remise des clés : garantie 3 mois incluse, paiement sécurisé.
          </p>
          <div className="mt-5 inline-flex items-center gap-3 rounded-full bg-white px-5 py-2.5 text-left text-ink">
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
          <span>Vous avez un modèle précis en tête ?</span>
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

        {!active && brandCounts(all).length > 1 && (
          <nav aria-label="Par marque" className="mt-12">
            <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-graphite">Nos voitures d&apos;occasion par marque</h2>
            <ul className="mt-4 flex flex-wrap gap-2">
              {brandCounts(all).map((item) => (
                <li key={item.brand}>
                  <Link href={`/marque/${item.slug}`} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-4 py-2 text-sm hover:border-ink">
                    {item.brand} d&apos;occasion
                    <span className="text-xs text-muted">{item.count}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}

        {!active &&
          (
            [
              ['carrosserie', 'Par type de véhicule'],
              ['energie', 'Par énergie'],
              ['boite', 'Par boîte de vitesses'],
            ] as [FacetKind, string][]
          ).map(([kind, label]) => {
            const entries = facetCounts(all, kind)
            if (entries.length < 2) return null
            return (
              <nav key={kind} aria-label={label} className="mt-8">
                <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-graphite">{label}</h2>
                <ul className="mt-4 flex flex-wrap gap-2">
                  {entries.map((entry) => (
                    <li key={entry.facet.slug}>
                      <Link href={facetPath(entry.facet)} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-4 py-2 text-sm hover:border-ink">
                        {entry.facet.label}
                        <span className="text-xs text-muted">{entry.count}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            )
          })}
      </section>

      <section className="mx-auto mt-16 max-w-7xl px-5">
        <div className="grid gap-10 lg:grid-cols-5">
          <div className="space-y-4 text-sm leading-relaxed text-graphite lg:col-span-3">
            <h2 className="text-xl font-semibold text-ink">Acheter une voiture d&apos;occasion à Montluçon avec Transakauto</h2>
            <p>
              Transakauto Montluçon est une agence d&apos;intermédiation automobile installée 56 rue Eugène Sue. Les voitures présentées
              ici sont en vente à l&apos;agence : citadines, berlines, SUV, breaks et utilitaires, essence, diesel, hybrides ou
              électriques, de toutes marques. Les prix sont ceux du vendeur, les frais d&apos;intermédiation sont annoncés sur chaque
              fiche, sans surprise.
            </p>
            <p>
              Chaque achat comprend une garantie 3 mois moteur, boîte et pont, et le règlement passe par une plateforme de paiement
              sécurisé. Un conseiller de l&apos;agence vous accompagne sur place à Montluçon, de l&apos;essai à la remise des clés.
            </p>
            <p>
              Nos acheteurs viennent de l&apos;Allier, du Cher, de la Creuse et de toute la France. Les annonces sont mises à jour
              plusieurs fois par jour : une voiture affichée ici est disponible. Vous ne trouvez pas le modèle recherché ?{' '}
              <a href={`tel:${SITE.phone.replace(/\s/g, '')}`} className="font-medium text-accent-ink underline-offset-2 hover:underline">
                Appelez-nous
              </a>
              , nous le cherchons pour vous. Et si vous avez un véhicule à{' '}
              <a href={`${SITE.url}/estimation`} className="font-medium text-accent-ink underline-offset-2 hover:underline">
                vendre
              </a>
              , l&apos;agence s&apos;en occupe aussi.
            </p>
          </div>
          <div className="lg:col-span-2">
            <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-graphite">Questions fréquentes</h2>
            <dl className="mt-4 divide-y divide-line rounded-2xl border border-line bg-white">
              {FAQ.map((item) => (
                <details key={item.q} className="group px-5 py-3">
                  <summary className="cursor-pointer list-none text-sm font-semibold text-ink marker:content-none">
                    <dt className="inline">{item.q}</dt>
                  </summary>
                  <dd className="mt-2 text-sm leading-relaxed text-graphite">{item.a}</dd>
                </details>
              ))}
            </dl>
          </div>
        </div>
      </section>

      <JsonLd data={{ '@graph': [dealerJsonLd(), websiteJsonLd()] }} />
      <JsonLd
        data={{
          '@type': 'FAQPage',
          mainEntity: FAQ.map((item) => ({ '@type': 'Question', name: item.q, acceptedAnswer: { '@type': 'Answer', text: item.a } })),
        }}
      />

      <JsonLd
        data={{
          '@type': 'ItemList',
          name: "Voitures d'occasion en vente à Montluçon",
          numberOfItems: shown.length,
          itemListElement: shown.slice(0, 50).map((listing, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            url: listingUrl(listing),
            name: listingName(listing),
            image: listing.photos[0],
          })),
        }}
      />
    </>
  )
}
