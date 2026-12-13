import { notFound, redirect } from 'next/navigation'
import { AccessDenied, AgencyShell } from '@/components/agence/shell'
import { VehicleView } from '@/components/agence/vehicle-view'
import { countAlerts, currentAgencyBase, getAgencySession } from '@/lib/agency-auth'
import { agencyHref } from '@/lib/agency-path'
import type { Listing } from '@/lib/listings'
import type { SocialPost } from '@/lib/social'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'
import type { ListingHistory, ListingPriceChange } from '@/lib/vehicles'

export const dynamic = 'force-dynamic'

/** Fiche d'un véhicule du stock : caractéristiques, historique d'entretien à copier, prix et publications. */
export default async function AgencyVehiclePage({ params }: { params: Promise<{ ref: string }> }) {
  const base = await currentAgencyBase()
  const session = await getAgencySession()
  if (session.status === 'anonymous') redirect(agencyHref(base, 'login'))
  if (session.status === 'unknown') return <AccessDenied email={session.email} base={base} />
  if (!canWriteLeads) notFound()

  const { ref } = await params
  const sourceRef = ref.toUpperCase()
  if (!/^VO\d{4,12}$/.test(sourceRef)) notFound()

  const admin = createAdminSupabase()
  const { data: listing } = await admin.from('listings').select('*').eq('source_ref', sourceRef).maybeSingle()
  if (!listing) notFound()
  const typed = listing as Listing & { price_previous: number | null; price_changed_at: string | null }

  const [{ data: history }, { data: changes }, { data: posts }, alerts] = await Promise.all([
    admin.from('listing_histories').select('*').eq('listing_id', typed.id).maybeSingle(),
    admin.from('listing_price_changes').select('*').eq('listing_id', typed.id).order('changed_at', { ascending: false }).limit(20),
    admin.from('social_posts').select('*').eq('listing_id', typed.id).order('created_at', { ascending: false }),
    session.user.role === 'admin' ? countAlerts() : Promise.resolve(0),
  ])

  return (
    <AgencyShell user={session.user} base={base} alerts={alerts}>
      <VehicleView
        listing={typed}
        history={(history as ListingHistory | null) ?? null}
        changes={(changes ?? []) as ListingPriceChange[]}
        posts={(posts ?? []) as SocialPost[]}
        listBase={agencyHref(base, 'vehicules')}
        publicationsHref={agencyHref(base, 'publications')}
      />
    </AgencyShell>
  )
}
