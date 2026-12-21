import { createAdminSupabase, canWriteLeads } from '@/lib/supabase'
import { type Listing, similarityScore } from '@/lib/listings'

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

/**
 * Les véhicules retirés de la vente les plus récents : ils font vivre les
 * pages marque et modèle après la vente (« dernière vendue en… »), le temps
 * qu'un autre véhicule du même modèle entre en stock.
 */
export async function fetchRemovedListings(limit = 300): Promise<Listing[]> {
  if (!canWriteLeads) return []
  const { data, error } = await createAdminSupabase()
    .from('listings')
    .select('*')
    .neq('status', 'active')
    .order('removed_at', { ascending: false, nullsFirst: false })
    .limit(limit)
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

/** Une annonce par sa référence réseau (demandes faites depuis une fiche). */
export async function fetchListingByRef(sourceRef: string): Promise<Listing | null> {
  if (!canWriteLeads) return null
  const { data, error } = await createAdminSupabase().from('listings').select('*').eq('source_ref', sourceRef).maybeSingle()
  if (error) throw new Error(`Annonce indisponible : ${error.message}`)
  return (data as Listing | null) ?? null
}

/** Véhicules similaires : même type de carrosserie et prix voisin avant tout, puis les plus récents. */
export async function fetchSimilarListings(listing: Listing, limit = 4): Promise<Listing[]> {
  const all = (await fetchActiveListings()).filter((other) => other.id !== listing.id)
  return all
    .map((other, index) => ({ other, score: similarityScore(listing, other), index }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.other)
}
