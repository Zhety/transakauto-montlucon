import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { AccessDenied, AgencyShell } from '@/components/agence/shell'
import { StatsView } from '@/components/agence/stats-view'
import type { AgencyCost, AgencySale, AgencySaleDocument, AgencyUser } from '@/lib/agency'
import { countAlerts, currentAgencyBase, getAgencySession } from '@/lib/agency-auth'
import { agencyHref } from '@/lib/agency-path'
import { createServerSupabase } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

export default async function AgencyStatsPage() {
  const base = await currentAgencyBase()
  const session = await getAgencySession()
  if (session.status === 'anonymous') redirect(agencyHref(base, 'login'))
  if (session.status === 'unknown') return <AccessDenied email={session.email} base={base} />
  const isAdmin = session.user.role === 'admin'

  // Lectures soumises à RLS : un commercial ne reçoit que ses ventes (et celles scindées avec lui).
  const supabase = createServerSupabase(await cookies())
  const [{ data: sales }, { data: users }, { data: costs }, { data: documents }, alerts] = await Promise.all([
    supabase.from('agency_sales').select('*').order('sold_at', { ascending: false }),
    supabase.from('agency_users').select('*').order('first_name'),
    isAdmin ? supabase.from('agency_costs').select('*').order('month') : Promise.resolve({ data: [] as AgencyCost[] }),
    isAdmin ? Promise.resolve({ data: [] as AgencySaleDocument[] }) : supabase.from('agency_sale_documents').select('*'),
    isAdmin ? countAlerts() : Promise.resolve(0),
  ])

  return (
    <AgencyShell user={session.user} base={base} alerts={alerts}>
      <StatsView
        user={session.user}
        sales={(sales ?? []) as AgencySale[]}
        users={(users ?? []) as AgencyUser[]}
        costs={(costs ?? []) as AgencyCost[]}
        documents={(documents ?? []) as AgencySaleDocument[]}
      />
    </AgencyShell>
  )
}
