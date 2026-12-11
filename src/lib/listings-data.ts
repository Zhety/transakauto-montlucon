import { createAdminSupabase, canWriteLeads } from '@/lib/supabase'
import type { Listing } from '@/lib/listings'

/**
 * Lecture des annonces côté serveur. Le client d'administration est utilisé
 * pour rester indépendant d'une session : les pages sont publiques et mises
 * en cache (revalidation à la synchronisation, et toutes les 10 minutes).
 */
export async function fetchActiveListings(): Promise<Listing[]> {
  if (!canWriteLeads) return []
  const { data, error } = await createAdminSupabase()
    .from('listings')
    .select('*')
    .eq('status', 'active')
    .order('first_seen_at', { ascending: false })
    // Même instant d'import pour tout le stock initial : second critère stable.
    .order('source_ref', { ascending: false })
  if (error) throw new Error(`Annonces indisponibles : ${error.message}`)
  return (data ?? []) as Listing[]
}

/** Une annonce par son slug, même retirée (la fiche affiche alors « vendu »). */
export async function fetchListingBySlug(slug: string): Promise<Listing | null> {
  if (!canWriteLeads) return null
  const { data, error } = await createAdminSupabase().from('listings').select('*').eq('slug', slug).maybeSingle()
  if (error) throw new Error(`Annonce indisponible : ${error.message}`)
  return (data as Listing | null) ?? null
}

/** Autres annonces en ligne de la même marque, puis les plus récentes. */
export async function fetchSimilarListings(listing: Listing, limit = 4): Promise<Listing[]> {
  const all = (await fetchActiveListings()).filter((other) => other.id !== listing.id)
  const same = all.filter((other) => other.brand && other.brand === listing.brand)
  const rest = all.filter((other) => !same.includes(other))
  return [...same, ...rest].slice(0, limit)
}
