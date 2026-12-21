import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { AlertsView } from '@/components/agence/alerts-view'
import { AccessDenied, AgencyShell } from '@/components/agence/shell'
import { type AgencySale, type AgencySaleDocument, type AgencyUser, seesTeam } from '@/lib/agency'
import { countAlerts, currentAgencyBase, getAgencySession } from '@/lib/agency-auth'
import { agencyHref } from '@/lib/agency-path'
import { createAdminSupabase, createServerSupabase } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

export default async function AgencyAlertsPage() {
  const base = await currentAgencyBase()
  const session = await getAgencySession()
  if (session.status === 'anonymous') redirect(agencyHref(base, 'login'))
  if (session.status === 'unknown') return <AccessDenied email={session.email} base={base} />
  if (!seesTeam(session.user)) redirect(agencyHref(base, ''))

  const supabase = createServerSupabase(await cookies())
  const [{ data: documents }, { data: sales }, { data: users }, { data: worker }, alerts] = await Promise.all([
    supabase.from('agency_sale_documents').select('*').order('created_at', { ascending: false }),
    supabase.from('agency_sales').select('*'),
    supabase.from('agency_users').select('*'),
    createAdminSupabase().from('plaquette_worker').select('seen_at').eq('id', 'facture').maybeSingle(),
    countAlerts(),
  ])

  return (
    <AgencyShell user={session.user} base={base} alerts={alerts}>
      <AlertsView
        initialDocuments={(documents ?? []) as AgencySaleDocument[]}
        sales={(sales ?? []) as AgencySale[]}
        users={(users ?? []) as AgencyUser[]}
        user={session.user}
        workerSeenAt={(worker?.seen_at as string | undefined) ?? null}
      />
    </AgencyShell>
  )
}
