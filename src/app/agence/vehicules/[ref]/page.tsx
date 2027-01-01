import { notFound, redirect } from 'next/navigation'
import { AccessDenied, AgencyShell } from '@/components/agence/shell'
import { VehicleView } from '@/components/agence/vehicle-view'
import { seesTeam } from '@/lib/agency'
import { countAlerts, currentAgencyBase, getAgencySession } from '@/lib/agency-auth'
import { agencyHref } from '@/lib/agency-path'
import type { Listing } from '@/lib/listings'
import type { SocialPost } from '@/lib/social'
import type { PlaquetteStatus } from '@/lib/plaquette/queue'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'
import type { ListingHistory, ListingPriceChange, VehiclePlaquette, VehicleSale } from '@/lib/vehicles'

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

  const [{ data: history }, { data: changes }, { data: posts }, { data: saleRows }, { data: plaquetteRows }, { data: sendRows }, alerts] = await Promise.all([
    admin.from('listing_histories').select('*').eq('listing_id', typed.id).maybeSingle(),
    admin.from('listing_price_changes').select('*').eq('listing_id', typed.id).order('changed_at', { ascending: false }).limit(20),
    admin.from('social_posts').select('*').eq('listing_id', typed.id).order('created_at', { ascending: false }),
    admin.from('agency_sales').select('id, sold_at, draft, seller:agency_users!agency_sales_seller_id_fkey(first_name, last_name)').eq('source_ref', sourceRef).order('sold_at', { ascending: false }),
    admin.from('plaquettes').select('id, created_at, status, pdf_path, pdf_filename, error, finished_at').eq('ref', sourceRef).order('created_at', { ascending: false }).limit(10),
    admin.from('prospect_mails').select('sent_at, trial, source').eq('vo_ref', sourceRef).eq('status', 'envoye').order('sent_at', { ascending: false }).limit(200),
    seesTeam(session.user) ? countAlerts() : Promise.resolve(0),
  ])

  const sales: VehicleSale[] = (saleRows ?? []).map((row) => {
    const seller = (Array.isArray(row.seller) ? row.seller[0] : row.seller) as { first_name: string | null; last_name: string | null } | null
    return { id: row.id as string, sold_at: row.sold_at as string, draft: Boolean(row.draft), seller_name: seller ? [seller.first_name, seller.last_name].filter(Boolean).join(' ') : null }
  })

  // Un seul appel de signature pour les PDF prêts (voir queue-server).
  const readyPaths = (plaquetteRows ?? []).filter((row) => row.status === 'prete' && row.pdf_path).map((row) => row.pdf_path as string)
  const signed = new Map<string, string>()
  if (readyPaths.length) {
    const { data } = await admin.storage.from('plaquettes').createSignedUrls(readyPaths, 3600)
    for (const item of data ?? []) if (item.path && item.signedUrl) signed.set(item.path, item.signedUrl)
  }
  const plaquettes: VehiclePlaquette[] = (plaquetteRows ?? []).map((row) => {
    const url = row.pdf_path ? signed.get(row.pdf_path as string) : undefined
    return {
      id: row.id as string,
      created_at: row.created_at as string,
      status: row.status as PlaquetteStatus,
      error: (row.error as string | null) ?? null,
      download_url: url ? `${url}&download=${encodeURIComponent((row.pdf_filename as string | null) ?? 'plaquette.pdf')}` : null,
    }
  })

  return (
    <AgencyShell user={session.user} base={base} alerts={alerts}>
      <VehicleView
        listing={typed}
        history={(history as ListingHistory | null) ?? null}
        changes={(changes ?? []) as ListingPriceChange[]}
        posts={(posts ?? []) as SocialPost[]}
        sales={sales}
        plaquettes={plaquettes}
        plaquetteSends={(sendRows ?? []).map((row) => ({ sent_at: row.sent_at as string, trial: Boolean(row.trial), source: row.source as string }))}
        listBase={agencyHref(base, 'vehicules')}
        publicationsHref={agencyHref(base, 'publications')}
        ventesHref={agencyHref(base, 'ventes')}
      />
    </AgencyShell>
  )
}
