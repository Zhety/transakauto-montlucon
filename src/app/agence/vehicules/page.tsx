import { redirect } from 'next/navigation'
import { AccessDenied, AgencyShell } from '@/components/agence/shell'
import { VehiclesView } from '@/components/agence/vehicles-view'
import { seesTeam } from '@/lib/agency'
import { countAlerts, currentAgencyBase, getAgencySession } from '@/lib/agency-auth'
import { agencyHref } from '@/lib/agency-path'
import type { Listing } from '@/lib/listings'
import { plaquetteSendsByRef } from '@/lib/prospect-mails'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'
import type { ListingHistory, VehicleRow } from '@/lib/vehicles'

export const dynamic = 'force-dynamic'

const LISTING_FIELDS = 'id, source_ref, slug, title, brand, model, price, mileage, year, energy, transmission, color, photos, status, first_seen_at, removed_at, price_previous, price_changed_at'

/** Les véhicules en ligne et ceux retirés depuis moins de 30 jours, avec l'état de leur historique d'entretien. */
async function loadRows(): Promise<VehicleRow[]> {
  if (!canWriteLeads) return []
  const admin = createAdminSupabase()
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const [{ data: listings, error }, { data: histories }, { data: sales }, { data: ready }, sends] = await Promise.all([
    admin.from('listings').select(LISTING_FIELDS).or(`status.eq.active,removed_at.gte.${since}`).order('first_seen_at', { ascending: false }).order('source_ref', { ascending: false }),
    admin.from('listing_histories').select('listing_id, status, read_at, history'),
    admin.from('agency_sales').select('source_ref, sold_at').not('source_ref', 'is', null).eq('draft', false),
    admin.from('plaquettes').select('ref').eq('status', 'prete').not('ref', 'is', null).limit(5000),
    plaquetteSendsByRef(admin),
  ])
  const readyRefs = new Set((ready ?? []).map((row) => row.ref as string))
  const soldByRef = new Map((sales ?? []).map((row) => [row.source_ref as string, row.sold_at as string]))
  if (error) throw new Error(`Véhicules indisponibles : ${error.message}`)
  const byListing = new Map((histories ?? []).map((row) => [row.listing_id as string, row as Pick<ListingHistory, 'listing_id' | 'status' | 'read_at' | 'history'>]))
  return ((listings ?? []) as unknown as (Listing & { price_previous: number | null; price_changed_at: string | null })[]).map((listing) => {
    const history = byListing.get(listing.id)
    return {
      ...listing,
      history_status: history?.status ?? null,
      history_read_at: history?.read_at ?? null,
      history_items: (history?.history?.maintenance?.items.length ?? 0) + (history?.history?.inspection ? 1 : 0),
      sold_at: soldByRef.get(listing.source_ref) ?? null,
      plaquette_ready: readyRefs.has(listing.source_ref),
      plaquette_sends: sends.get(listing.source_ref)?.sent ?? 0,
    }
  })
}

/** Onglet « Véhicules » : le stock du site annonces, son historique d'entretien et ses baisses de prix (toute l'équipe). */
export default async function AgencyVehiclesPage() {
  const base = await currentAgencyBase()
  const session = await getAgencySession()
  if (session.status === 'anonymous') redirect(agencyHref(base, 'login'))
  if (session.status === 'unknown') return <AccessDenied email={session.email} base={base} />

  const [rows, alerts] = await Promise.all([loadRows(), seesTeam(session.user) ? countAlerts() : Promise.resolve(0)])

  return (
    <AgencyShell user={session.user} base={base} alerts={alerts}>
      <VehiclesView rows={rows} detailBase={agencyHref(base, 'vehicules')} />
    </AgencyShell>
  )
}
