import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { ObjectivesView } from '@/components/agence/objectives-view'
import { AccessDenied, AgencyShell } from '@/components/agence/shell'
import { type AgencyAppointment, type AgencySale, type AgencyUser, seesTeam } from '@/lib/agency'
import { countAlerts, currentAgencyBase, getAgencySession } from '@/lib/agency-auth'
import { agencyHref } from '@/lib/agency-path'
import { createServerSupabase } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

/** Onglet « Objectifs » : entrées en mandat, garanties vendues, avis Google. */
export default async function AgencyObjectivesPage() {
  const base = await currentAgencyBase()
  const session = await getAgencySession()
  if (session.status === 'anonymous') redirect(agencyHref(base, 'login'))
  if (session.status === 'unknown') return <AccessDenied email={session.email} base={base} />

  const { user } = session
  const isAdmin = seesTeam(user)
  // RLS : un commercial ne reçoit que ses ventes et ses RDV.
  const supabase = createServerSupabase(await cookies())
  const [{ data: sales }, { data: users }, { data: appointments }, alerts] = await Promise.all([
    supabase.from('agency_sales').select('*').order('sold_at', { ascending: false }),
    supabase.from('agency_users').select('*').order('first_name'),
    supabase.from('agency_appointments').select('*').order('scheduled_at', { ascending: false }),
    isAdmin ? countAlerts() : Promise.resolve(0),
  ])

  return (
    <AgencyShell user={user} base={base} alerts={alerts}>
      <ObjectivesView user={user} users={(users ?? []) as AgencyUser[]} initialSales={(sales ?? []) as AgencySale[]} appointments={(appointments ?? []) as AgencyAppointment[]} base={base} />
    </AgencyShell>
  )
}
