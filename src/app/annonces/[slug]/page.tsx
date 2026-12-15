import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Gallery } from '@/components/annonces/gallery'
import { ListingCard } from '@/components/annonces/listing-card'
import { MetaViewContent } from '@/components/annonces/meta-pixel'
import { SiteEvents } from '@/components/annonces/site-events'
import { JsonLd } from '@/components/json-ld'
import { ANNONCES_URL, brandLabel, brandPath, cleanDescription, formatKm, formatPrice, humanTitle, listingJsonLd, listingSeoDescription, listingSeoTitle, listingSpecs, listingUrl, shortTitle } from '@/lib/listings'
import { jpegPhotoUrl } from '@/lib/social'
import { fetchListingBySlug, fetchSimilarListings } from '@/lib/listings-data'
import { SITE } from '@/lib/site'

export const revalidate = 600

type Params = Promise<{ slug: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params
  const listing = await fetchListingBySlug(slug)
  if (!listing) return { title: 'Annonce introuvable', robots: { index: false } }
  const title = listingSeoTitle(listing)
  const description = listingSeoDescription(listing)
  const image = listing.photos[0] ? [{ url: jpegPhotoUrl(listing.photos[0]), width: 1600, height: 1200, alt: humanTitle(listing.title) }] : []
  return {
    title: { absolute: `${title} | Transakauto` },
    description,
    alternates: { canonical: listingUrl(listing) },
    robots: listing.status === 'active' ? undefined : { index: false, follow: true },
    openGraph: { title, description, url: listingUrl(listing), images: image, type: 'website' },
    twitter: { card: 'summary_large_image', title, description, images: image.map((item) => item.url) },
  }
}

const contactSubject = (title: string, ref: string) => encodeURIComponent(`Véhicule ${title} (réf. ${ref})`)

export default async function ListingPage({ params }: { params: Params }) {
  const { slug } = await params
  const listing = await fetchListingBySlug(slug)
  if (!listing) notFound()
  const similar = await fetchSimilarListings(listing)
  const specs = listingSpecs(listing)
  const sold = listing.status !== 'active'
  const description = cleanDescription(listing.description)
  const tel = `tel:${SITE.phone.replace(/\s/g, '')}`
  const mail = `mailto:${SITE.email}?subject=${contactSubject(listing.title, listing.source_ref)}`

  return (
    <>
      <section className="bg-ink text-white">
        <div className="mx-auto grid max-w-7xl gap-8 px-5 py-10 lg:grid-cols-2 lg:items-start lg:py-14">
          <div>
            <nav aria-label="Fil d'Ariane" className="text-[11px] uppercase tracking-[0.28em] text-accent">
              <Link href="/" className="hover:text-white">
                Nos véhicules
              </Link>
              {listing.brand && (
                <>
                  <span className="mx-2 text-white/40">/</span>
                  <Link href={brandPath(listing.brand)} className="hover:text-white">
                    {brandLabel(listing.brand)}
                  </Link>
                </>
              )}
            </nav>
            <h1 className="mt-3 text-2xl font-semibold leading-snug sm:text-3xl">{humanTitle(listing.title)}</h1>
            {listing.model && <p className="mt-2 text-lg uppercase tracking-wide text-accent">{listing.model}</p>}
            <p className="mt-5 text-4xl font-semibold">{sold ? 'Vendu' : formatPrice(listing.price)}</p>
            {!sold && listing.fees != null && (
              <p className="mt-1 text-sm text-white/60">
                + {formatPrice(listing.fees)} de frais d&apos;intermédiation
                {listing.total_price != null ? `, soit ${formatPrice(listing.total_price)} clés en main (hors carte grise)` : ''}
              </p>
            )}
            <ul className="mt-6 space-y-2 text-sm text-white/80">
              <li>
                {SITE.address.street}, {SITE.address.postalCode} {SITE.address.city}
              </li>
              <li>
                <a href={mail} className="hover:text-white">
                  {SITE.email}
                </a>
              </li>
              <li>
                <a href={tel} className="hover:text-white">
                  {SITE.phoneDisplay}
                </a>
              </li>
            </ul>
            <div className="mt-7 flex flex-wrap gap-3">
              <a
                href={tel}
                className="rounded-full bg-accent px-6 py-3 text-sm font-semibold uppercase tracking-wide text-white transition-transform hover:-translate-y-px"
              >
                Appeler l&apos;agence
              </a>
              <a
                href={mail}
                className="rounded-full border border-white/30 px-6 py-3 text-sm font-semibold uppercase tracking-wide text-white hover:border-white"
              >
                Écrire à l&apos;agence
              </a>
            </div>
            <p className="mt-4 text-xs text-white/50">Référence {listing.source_ref} · Véhicule visible uniquement sur rendez-vous.</p>
          </div>
          <Gallery photos={listing.photos} title={listing.title} />
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-12">
        <div className="grid gap-8 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-graphite">Informations principales</h2>
            <dl className="mt-4 divide-y divide-line rounded-2xl border border-line bg-white">
              {specs.map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-4 px-5 py-3 text-sm">
                  <dt className="uppercase text-muted">{row.label}</dt>
                  <dd className="font-semibold text-ink">{row.value}</dd>
                </div>
              ))}
            </dl>

            {!sold && listing.price != null && (
              <div className="mt-6 rounded-2xl bg-accent-soft p-5 text-sm">
                <h3 className="font-semibold text-accent-ink">Prix et frais</h3>
                <dl className="mt-3 space-y-1.5">
                  <div className="flex justify-between">
                    <dt>Prix du véhicule (hors carte grise)</dt>
                    <dd className="font-semibold">{formatPrice(listing.price)}</dd>
                  </div>
                  {listing.fees != null && (
                    <div className="flex justify-between">
                      <dt>Frais d&apos;intermédiation à la charge de l&apos;acheteur</dt>
                      <dd className="font-semibold">{formatPrice(listing.fees)}</dd>
                    </div>
                  )}
                  {listing.total_price != null && (
                    <div className="flex justify-between border-t border-accent/20 pt-2">
                      <dt>Prix total en cas d&apos;acquisition</dt>
                      <dd className="font-semibold">{formatPrice(listing.total_price)}</dd>
                    </div>
                  )}
                </dl>
                <p className="mt-3 text-xs leading-relaxed text-graphite">
                  Les frais d&apos;intermédiation comprennent le courtage, le nettoyage, une garantie 3 mois moteur, boîte et pont,
                  et la plateforme de paiement sécurisée. Garantie mécanique possible de 6 à 36 mois.
                </p>
              </div>
            )}
          </div>

          <div className="lg:col-span-3">
            {listing.equipment.length > 0 && (
              <>
                <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-graphite">Équipements</h2>
                <ul className="mt-4 grid gap-x-6 gap-y-1.5 text-sm text-ink sm:grid-cols-2">
                  {listing.equipment.map((item) => (
                    <li key={item} className="flex gap-2">
                      <span className="text-accent" aria-hidden>
                        •
                      </span>
                      {item}
                    </li>
                  ))}
                </ul>
              </>
            )}

            <h2 className={`text-xs font-semibold uppercase tracking-[0.2em] text-graphite ${listing.equipment.length ? 'mt-10' : ''}`}>
              {shortTitle(listing)} d&apos;occasion à Montluçon
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-graphite">
              Cette {shortTitle(listing)}
              {listing.year ? ` de ${listing.year}` : ''}
              {listing.mileage != null ? `, ${formatKm(listing.mileage)}` : ''}
              {listing.energy ? `, ${listing.energy.toLowerCase()}` : ''}
              {listing.transmission ? ` en boîte ${listing.transmission.toLowerCase()}` : ''}, est {sold ? 'passée' : ''} en vente à l&apos;agence Transakauto de
              Montluçon (Allier). Garantie 3 mois moteur, boîte et pont comprise, paiement sécurisé, accompagnement d&apos;un conseiller
              jusqu&apos;à la remise des clés. {sold ? 'Elle a trouvé preneur : ' : 'Visible et essayable sur rendez-vous. '}
              {listing.brand ? (
                <>
                  Voir aussi nos autres{' '}
                  <Link href={brandPath(listing.brand)} className="font-medium text-accent-ink underline-offset-2 hover:underline">
                    {brandLabel(listing.brand)} d&apos;occasion
                  </Link>{' '}
                  et{' '}
                </>
              ) : (
                <>Voir </>
              )}
              <Link href="/" className="font-medium text-accent-ink underline-offset-2 hover:underline">
                toutes les voitures en vente à Montluçon
              </Link>
              .
            </p>

            {description && (
              <>
                <h2 className="mt-10 text-xs font-semibold uppercase tracking-[0.2em] text-graphite">
                  Infos agence
                </h2>
                <div className="mt-4 whitespace-pre-line text-sm leading-relaxed text-graphite">{description}</div>
              </>
            )}
          </div>
        </div>
      </section>

      {similar.length > 0 && (
        <section className="mx-auto max-w-7xl px-5">
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg font-semibold">Véhicules similaires</h2>
            <Link href="/" className="text-sm font-medium text-accent-ink hover:underline">
              Toutes les annonces
            </Link>
          </div>
          <ul className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {similar.map((other) => (
              <li key={other.id}>
                <ListingCard listing={other} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <JsonLd data={listingJsonLd(listing) as unknown as Record<string, unknown>} />
      <JsonLd
        data={{
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: "Voitures d'occasion à Montluçon", item: ANNONCES_URL },
            ...(listing.brand ? [{ '@type': 'ListItem', position: 2, name: `${brandLabel(listing.brand)} d'occasion`, item: `${ANNONCES_URL}${brandPath(listing.brand)}` }] : []),
            { '@type': 'ListItem', position: listing.brand ? 3 : 2, name: humanTitle(listing.title), item: listingUrl(listing) },
          ],
        }}
      />
      <MetaViewContent vehicleId={listing.source_ref} price={listing.price} title={listing.title} />
      <SiteEvents sourceRef={listing.source_ref} />
    </>
  )
}
