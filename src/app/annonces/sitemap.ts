import type { MetadataRoute } from 'next'
import { ANNONCES_URL, brandCounts, brandSlug, facetCounts, facetPath, listingUrl, modelCounts, modelPath } from '@/lib/listings'
import { fetchActiveListings } from '@/lib/listings-data'

/**
 * Plan du site du sous-domaine annonces : la liste, les pages marque, modèle et
 * famille (carrosserie, énergie, boîte) non vides, et chaque fiche en ligne
 * avec ses premières photos (indexation des images).
 */
export const revalidate = 600

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const listings = await fetchActiveListings()
  const latest = listings.map((listing) => listing.updated_at).sort().at(-1)
  const latestOf = (subset: typeof listings) => subset.map((listing) => listing.updated_at).sort().at(-1) ?? latest
  return [
    { url: ANNONCES_URL, lastModified: latest, changeFrequency: 'hourly', priority: 1 },
    ...brandCounts(listings).map((item) => ({
      url: `${ANNONCES_URL}/marque/${item.slug}`,
      lastModified: latestOf(listings.filter((listing) => listing.brand && brandSlug(listing.brand) === item.slug)),
      changeFrequency: 'daily' as const,
      priority: 0.7,
    })),
    ...modelCounts(listings).map((item) => ({
      url: `${ANNONCES_URL}${item.path}`,
      lastModified: latestOf(listings.filter((listing) => listing.brand && listing.model && modelPath(listing.brand, listing.model) === item.path)),
      changeFrequency: 'daily' as const,
      priority: 0.7,
    })),
    ...facetCounts(listings).map((entry) => ({
      url: `${ANNONCES_URL}${facetPath(entry.facet)}`,
      lastModified: latestOf(listings.filter(entry.facet.test)),
      changeFrequency: 'daily' as const,
      priority: 0.7,
    })),
    ...listings.map((listing) => ({
      url: listingUrl(listing),
      lastModified: listing.updated_at,
      changeFrequency: 'daily' as const,
      priority: 0.8,
      images: listing.photos.slice(0, 6),
    })),
  ]
}
