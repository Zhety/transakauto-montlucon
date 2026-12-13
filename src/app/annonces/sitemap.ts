import type { MetadataRoute } from 'next'
import { ANNONCES_URL, brandCounts, brandSlug, listingUrl } from '@/lib/listings'
import { fetchActiveListings } from '@/lib/listings-data'

/** Plan du site du sous-domaine annonces : la liste et chaque fiche en ligne. */
export const revalidate = 600

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const listings = await fetchActiveListings()
  const latest = listings.map((listing) => listing.updated_at).sort().at(-1)
  return [
    { url: ANNONCES_URL, lastModified: latest, changeFrequency: 'hourly', priority: 1 },
    ...brandCounts(listings).map((item) => ({
      url: `${ANNONCES_URL}/marque/${item.slug}`,
      lastModified: listings.filter((listing) => listing.brand && brandSlug(listing.brand) === item.slug).map((listing) => listing.updated_at).sort().at(-1),
      changeFrequency: 'daily' as const,
      priority: 0.7,
    })),
    ...listings.map((listing) => ({
      url: listingUrl(listing),
      lastModified: listing.updated_at,
      changeFrequency: 'daily' as const,
      priority: 0.8,
    })),
  ]
}
