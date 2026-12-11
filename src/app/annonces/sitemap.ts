import type { MetadataRoute } from 'next'
import { ANNONCES_URL, listingUrl } from '@/lib/listings'
import { fetchActiveListings } from '@/lib/listings-data'

/** Plan du site du sous-domaine annonces : la liste et chaque fiche en ligne. */
export const revalidate = 600

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const listings = await fetchActiveListings()
  return [
    { url: ANNONCES_URL, changeFrequency: 'hourly', priority: 1 },
    ...listings.map((listing) => ({
      url: listingUrl(listing),
      lastModified: listing.updated_at,
      changeFrequency: 'daily' as const,
      priority: 0.8,
    })),
  ]
}
