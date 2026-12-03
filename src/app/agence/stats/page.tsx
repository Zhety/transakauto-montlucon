import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { AccessDenied, AgencyShell } from '@/components/agence/shell'
import { StatsView } from '@/components/agence/stats-view'
import type { AgencyCost, AgencySale, AgencyUser } from '@/lib/agency'
import { countAlerts, currentAgencyBase, getAgencySession } from '@/lib/agency-auth'
import { agencyHref } from '@/lib/agency-path'
import { createServerSupabase } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

export default async function AgencyStatsPage() {
  const base = await currentAgencyBase()
  const session = await getAgencySession()
  if (session.status === 'anonymous') redirect(agencyHref(base, 'login'))
  if (session.status === 'unknown') return <AccessDenied email={session.email} base={base} />
  if (session.user.role !== 'admin') redirect(agencyHref(base, ''))

  const supabase = createServerSupabase(await cookies())
  const [{ data: sales }, { data: users }, { data: costs }, alerts] = await Promise.all([
    supabase.from('agency_sales').select('*').order('sold_at', { ascending: false }),
    supabase.from('agency_users').select('*').order('first_name'),
    supabase.from('agency_costs').select('*').order('month'),
    countAlerts(),
  ])

  return (
    <AgencyShell user={session.user} base={base} alerts={alerts}>
      <StatsView sales={(sales ?? []) as AgencySale[]} users={(users ?? []) as AgencyUser[]} costs={(costs ?? []) as AgencyCost[]} />
    </AgencyShell>
  )
}
