import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { CommissionsView } from '@/components/agence/commissions-view'
import { AccessDenied, AgencyShell } from '@/components/agence/shell'
import { type AgencyAppointment, type AgencySale, type AgencyUser, parseSettings, seesTeam } from '@/lib/agency'
import { loadAgencyActivity } from '@/lib/agency-activity-server'
import { countAlerts, currentAgencyBase, getAgencySession } from '@/lib/agency-auth'
import { agencyHref } from '@/lib/agency-path'
import { parseLeadsOverrides } from '@/lib/commissions'
import { createServerSupabase } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

/** Relevés de commissionnement des commerciaux : règle actuelle, tableau TSK, 40 % après Leboncoin et leads. Administrateurs, et référents en lecture seule. */
export default async function AgencyCommissionsPage() {
  const base = await currentAgencyBase()
  const session = await getAgencySession()
  if (session.status === 'anonymous') redirect(agencyHref(base, 'login'))
  if (session.status === 'unknown') return <AccessDenied email={session.email} base={base} />
  if (!seesTeam(session.user)) redirect(agencyHref(base, ''))

  const supabase = createServerSupabase(await cookies())
  const [{ data: sales }, { data: users }, { data: appointments }, { data: settings }, alerts] = await Promise.all([
    supabase.from('agency_sales').select('*').order('sold_at', { ascending: false }),
    supabase.from('agency_users').select('*').order('first_name'),
    supabase.from('agency_appointments').select('id, seller_id, scheduled_at'),
    supabase.from('agency_settings').select('key, value'),
    countAlerts(),
  ])
  // Leads du tableau rattachés aux commerciaux, affichés à titre indicatif à côté des RDV call center.
  const activity = await loadAgencyActivity((users ?? []) as AgencyUser[])

  return (
    <AgencyShell user={session.user} base={base} alerts={alerts}>
      <CommissionsView
        sales={(sales ?? []) as AgencySale[]}
        users={(users ?? []) as AgencyUser[]}
        appointments={(appointments ?? []) as Pick<AgencyAppointment, 'id' | 'seller_id' | 'scheduled_at'>[]}
        settings={parseSettings(settings)}
        leadsOverrides={Object.fromEntries(parseLeadsOverrides(settings))}
        activity={activity}
        base={base}
        canEdit={session.user.role === 'admin'}
      />
    </AgencyShell>
  )
}
