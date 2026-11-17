import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { AdminDashboard } from '@/components/agence/admin-dashboard'
import { SalesView } from '@/components/agence/sales-view'
import { AccessDenied, AgencyShell } from '@/components/agence/shell'
import type { AgencyCost, AgencySale, AgencyUser } from '@/lib/agency'
import { currentAgencyBase, getAgencySession } from '@/lib/agency-auth'
import { agencyHref } from '@/lib/agency-path'
import { createServerSupabase } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

export default async function AgencyHomePage() {
  const base = await currentAgencyBase()
  const session = await getAgencySession()
  if (session.status === 'anonymous') redirect(agencyHref(base, 'login'))
  if (session.status === 'unknown') return <AccessDenied email={session.email} base={base} />

  const { user } = session
  // Lectures soumises à RLS : un commercial ne reçoit que ses ventes.
  const supabase = createServerSupabase(await cookies())
  const isAdmin = user.role === 'admin'

  const [{ data: sales }, { data: users }, { data: costs }] = await Promise.all([
    supabase.from('agency_sales').select('*').order('sold_at', { ascending: false }),
    isAdmin ? supabase.from('agency_users').select('*').order('first_name') : Promise.resolve({ data: [] as AgencyUser[] }),
    isAdmin ? supabase.from('agency_costs').select('*').order('month') : Promise.resolve({ data: [] as AgencyCost[] }),
  ])

  return (
    <AgencyShell user={user} base={base}>
      {isAdmin ? (
        <AdminDashboard
          initialSales={(sales ?? []) as AgencySale[]}
          users={(users ?? []) as AgencyUser[]}
          costs={(costs ?? []) as AgencyCost[]}
          user={user}
          base={base}
        />
      ) : (
        <SalesView initialSales={(sales ?? []) as AgencySale[]} user={user} />
      )}
    </AgencyShell>
  )
}
