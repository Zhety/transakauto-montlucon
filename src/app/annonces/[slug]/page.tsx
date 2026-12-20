import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, permanentRedirect } from 'next/navigation'
import { preload } from 'react-dom'
import { Gallery } from '@/components/annonces/gallery'
import { ListingCard } from '@/components/annonces/listing-card'
import { MetaViewContent } from '@/components/annonces/meta-pixel'
import { SiteEvents } from '@/components/annonces/site-events'
import { JsonLd } from '@/components/json-ld'
import {
  brandLabel,
  brandPath,
  cleanDescription,
  facetPath,
  formatDateFr,
  formatPrice,
  listingFacets,
  listingFaq,
  listingHighlights,
  listingIndexable,
  listingIntro,
  listingJsonLd,
  listingName,
  listingSeoDescription,
  listingSeoTitle,
  listingSpecs,
  listingTagline,
  listingUnavailableAfter,
  listingUrl,
  photoAlt,
} from '@/lib/listings'
import { jpegPhotoUrl } from '@/lib/social'
import { getLandingPage } from '@/lib/landing-pages'
import { fetchListingBySlug, fetchSimilarListings } from '@/lib/listings-data'
import { SITE } from '@/lib/site'

export const revalidate = 600

type Params = Promise<{ slug: string }>

/**
 * Fiche d'un véhicule. Tout ce qui compte pour le référencement est calculé
 * dans lib/listings : nom compact, title et description calibrés, texte de
 * présentation, points clés, FAQ et graphe schema.org (Car + Product, Offer,
 * AutoDealer, fil d'Ariane, ItemPage, FAQPage). Une fiche vendue reste
 * indexable trente jours puis sort de l'index (unavailable_after).
 */
/** Pages du site principal : un lien vers l'une d'elles sur le sous-domaine annonces est renvoyé vers le site, pas vers une « annonce introuvable ». */
const SITE_ROUTES = new Set(['estimation', 'reprise', 'merci', 'mentions-legales', 'confidentialite'])

/**
 * Annonce du slug, ou sortie immédiate : redirection définitive vers le site
 * principal si le slug est une de ses pages, sinon 404. Appelé dès
 * `generateMetadata` pour que le statut parte avant le début de la page
 * (sinon Next diffuse un 200 avec une page « introuvable », vue par Google
 * comme une page noindex).
 */
async function listingOrLeave(slug: string) {
  const listing = await fetchListingBySlug(slug)
  if (listing) return listing
  if (SITE_ROUTES.has(slug) || getLandingPage(slug)) permanentRedirect(`${SITE.url}/${slug}`)
  notFound()
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params
  const listing = await listingOrLeave(slug)
  const title = listingSeoTitle(listing)
  const description = listingSeoDescription(listing)
  const url = listingUrl(listing)
  const sold = listing.status !== 'active'
  const images = listing.photos.slice(0, 4).map((photo, index) => ({ url: jpegPhotoUrl(photo), width: 1600, height: 1200, alt: photoAlt(listing, index) }))
  const indexable = process.env.NEXT_PUBLIC_NOINDEX !== 'true' && listingIndexable(listing)
  const directives = {
    index: true,
    follow: true,
    'max-image-preview': 'large' as const,
    'max-snippet': -1,
    'max-video-preview': -1,
    ...(listingUnavailableAfter(listing) ? { unavailable_after: listingUnavailableAfter(listing) } : {}),
  }
  const product: Record<string, string> = {
    'product:condition': 'used',
    'product:availability': sold ? 'out of stock' : 'in stock',
    'product:retailer_item_id': listing.source_ref,
    'og:updated_time': listing.updated_at,
  }
  if (listing.price != null) {
    product['product:price:amount'] = String(listing.price)
    product['product:price:currency'] = 'EUR'
  }
  if (listing.brand) product['product:brand'] = brandLabel(listing.brand)
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    robots: indexable ? { ...directives, googleBot: directives } : { index: false, follow: true },
    openGraph: { type: 'website', locale: 'fr_FR', siteName: SITE.name, title, description, url, images },
    twitter: { card: 'summary_large_image', title, description, images: images.map((item) => item.url) },
    other: product,
  }
}

const contactSubject = (name: string, ref: string) => encodeURIComponent(`Véhicule ${name} (réf. ${ref})`)

export default async function ListingPage({ params }: { params: Params }) {
  const { slug } = await params
  const listing = await listingOrLeave(slug)
  if (listing.photos[0]) preload(listing.photos[0], { as: 'image', fetchPriority: 'high' })

  const similar = await fetchSimilarListings(listing)
  const specs = listingSpecs(listing)
  const sold = listing.status !== 'active'
  const name = listingName(listing)
  const tagline = listingTagline(listing)
  const description = cleanDescription(listing.description)
  const highlights = listingHighlights(listing)
  const intro = listingIntro(listing)
  const faq = listingFaq(listing)
  const facets = listingFacets(listing)
  const tel = `tel:${SITE.phone.replace(/\s/g, '')}`
  const mail = `mailto:${SITE.email}?subject=${contactSubject(name, listing.source_ref)}`

  return (
    <article>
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
            <h1 className="mt-3 text-2xl font-semibold leading-snug sm:text-3xl">{name}</h1>
            {tagline && <p className="mt-2 text-sm leading-relaxed text-white/75">{tagline}</p>}
            <p className="mt-1 text-xs uppercase tracking-[0.2em] text-accent">Voiture d&apos;occasion à Montluçon{listing.year ? ` · ${listing.year}` : ''}</p>
            <p className="mt-5 text-4xl font-semibold">{sold ? 'Vendue' : formatPrice(listing.price)}</p>
            {!sold && listing.fees != null && (
              <p className="mt-1 text-sm text-white/60">
                + {formatPrice(listing.fees)} de frais d&apos;intermédiation
                {listing.total_price != null ? `, soit ${formatPrice(listing.total_price)} clés en main (hors carte grise)` : ''}
              </p>
            )}
            {sold && (
              <p className="mt-2 max-w-md text-sm text-white/70">
                Ce véhicule a trouvé preneur. Les véhicules similaires ci-dessous sont disponibles, et l&apos;agence peut rechercher le même modèle
                pour vous.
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
            <p className="mt-4 text-xs text-white/50">
              Référence {listing.source_ref} · En ligne depuis le {formatDateFr(listing.first_seen_at)} · Actualisée le {formatDateFr(listing.updated_at)} ·
              Véhicule visible uniquement sur rendez-vous.
            </p>
          </div>
          <Gallery photos={listing.photos} name={name} />
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-12">
        <div className="grid gap-8 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-graphite">Points clés</h2>
            <ul className="mt-4 space-y-2 text-sm text-ink">
              {highlights.map((item) => (
                <li key={item} className="flex gap-2">
                  <span className="text-accent" aria-hidden>
                    ✓
                  </span>
                  {item}
                </li>
              ))}
            </ul>

            <h2 className="mt-10 text-xs font-semibold uppercase tracking-[0.2em] text-graphite">Fiche technique</h2>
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
            <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-graphite">{name} d&apos;occasion à Montluçon</h2>
            {intro.map((paragraph) => (
              <p key={paragraph.slice(0, 40)} className="mt-4 text-sm leading-relaxed text-graphite">
                {paragraph}
              </p>
            ))}
            <p className="mt-4 text-sm leading-relaxed text-graphite">
              Voir aussi{' '}
              {facets.map((facet) => (
                <span key={facet.slug}>
                  <Link href={facetPath(facet)} className="font-medium text-accent-ink underline-offset-2 hover:underline">
                    {facet.kind === 'boite' ? `nos voitures d'occasion à ${facet.label.toLowerCase()}` : facet.kind === 'energie' ? `nos voitures ${facet.label.toLowerCase()} d'occasion` : `nos ${facet.label} d'occasion`}
                  </Link>
                  ,{' '}
                </span>
              ))}
              {listing.brand && (
                <>
                  <Link href={brandPath(listing.brand)} className="font-medium text-accent-ink underline-offset-2 hover:underline">
                    nos {brandLabel(listing.brand)} d&apos;occasion
                  </Link>{' '}
                  et{' '}
                </>
              )}
              <Link href="/" className="font-medium text-accent-ink underline-offset-2 hover:underline">
                toutes les voitures d&apos;occasion en vente à Montluçon
              </Link>
              .
            </p>

            {listing.equipment.length > 0 && (
              <>
                <h2 className="mt-10 text-xs font-semibold uppercase tracking-[0.2em] text-graphite">
                  Équipements ({listing.equipment.length})
                </h2>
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

            {description && (
              <>
                <h2 className="mt-10 text-xs font-semibold uppercase tracking-[0.2em] text-graphite">Infos agence</h2>
                <div className="mt-4 whitespace-pre-line text-sm leading-relaxed text-graphite">{description}</div>
              </>
            )}

            <h2 className="mt-10 text-xs font-semibold uppercase tracking-[0.2em] text-graphite">Questions fréquentes sur ce véhicule</h2>
            <dl className="mt-4 divide-y divide-line rounded-2xl border border-line bg-white">
              {faq.map((item, index) => (
                <details key={item.q} className="group px-5 py-3" open={index === 0}>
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

      {similar.length > 0 && (
        <section className="mx-auto max-w-7xl px-5">
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg font-semibold">Véhicules similaires en vente à Montluçon</h2>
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
      <MetaViewContent vehicleId={listing.source_ref} price={listing.price} title={listing.title} />
      <SiteEvents sourceRef={listing.source_ref} />
    </article>
  )
}
