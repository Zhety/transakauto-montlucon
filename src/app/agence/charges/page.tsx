import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { CostsManager } from '@/components/agence/costs-manager'
import { AccessDenied, AgencyShell } from '@/components/agence/shell'
import { type AgencyAppointment, type AgencyCost, type AgencySale, parseSettings } from '@/lib/agency'
import { countAlerts, currentAgencyBase, getAgencySession } from '@/lib/agency-auth'
import { agencyHref } from '@/lib/agency-path'
import { createServerSupabase } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

export default async function AgencyCostsPage() {
  const base = await currentAgencyBase()
  const session = await getAgencySession()
  if (session.status === 'anonymous') redirect(agencyHref(base, 'login'))
  if (session.status === 'unknown') return <AccessDenied email={session.email} base={base} />
  if (session.user.role !== 'admin') redirect(agencyHref(base, ''))

  const supabase = createServerSupabase(await cookies())
  const [{ data: costs }, { data: sales }, { data: appointments }, { data: settings }] = await Promise.all([
    supabase.from('agency_costs').select('*').order('month'),
    supabase.from('agency_sales').select('sold_at, road_fees_ttc, intermediation_ttc'),
    supabase.from('agency_appointments').select('scheduled_at'),
    supabase.from('agency_settings').select('key, value'),
  ])

  return (
    <AgencyShell user={session.user} base={base} alerts={await countAlerts()}>
      <CostsManager
        initialCosts={(costs ?? []) as AgencyCost[]}
        sales={(sales ?? []) as Pick<AgencySale, 'sold_at' | 'road_fees_ttc' | 'intermediation_ttc'>[]}
        appointments={(appointments ?? []) as Pick<AgencyAppointment, 'scheduled_at'>[]}
        rdvPrice={parseSettings(settings).call_center_rdv_price_ht}
      />
    </AgencyShell>
  )
}
