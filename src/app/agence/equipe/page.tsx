import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { AccessDenied, AgencyShell } from '@/components/agence/shell'
import { TeamManager } from '@/components/agence/team-manager'
import type { AgencyUser } from '@/lib/agency'
import { countAlerts, currentAgencyBase, getAgencySession } from '@/lib/agency-auth'
import { agencyHref } from '@/lib/agency-path'
import { createServerSupabase } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

export default async function AgencyTeamPage() {
  const base = await currentAgencyBase()
  const session = await getAgencySession()
  if (session.status === 'anonymous') redirect(agencyHref(base, 'login'))
  if (session.status === 'unknown') return <AccessDenied email={session.email} base={base} />
  if (session.user.role !== 'admin') redirect(agencyHref(base, ''))

  const supabase = createServerSupabase(await cookies())
  const { data: users } = await supabase.from('agency_users').select('*').order('first_name')

  return (
    <AgencyShell user={session.user} base={base} alerts={await countAlerts()}>
      <TeamManager initialUsers={(users ?? []) as AgencyUser[]} currentId={session.user.id} />
    </AgencyShell>
  )
}
