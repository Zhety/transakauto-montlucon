import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { SalesHistory } from '@/components/agence/sales-history'
import { AccessDenied, AgencyShell } from '@/components/agence/shell'
import { type AgencySale, type AgencySaleDocument, type AgencyUser, seesTeam } from '@/lib/agency'
import { countAlerts, currentAgencyBase, getAgencySession } from '@/lib/agency-auth'
import { agencyHref } from '@/lib/agency-path'
import { createServerSupabase } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

/** Onglet « Ventes » : tout l'historique, les pièces, l'ajout et la modification. */
export default async function AgencySalesPage() {
  const base = await currentAgencyBase()
  const session = await getAgencySession()
  if (session.status === 'anonymous') redirect(agencyHref(base, 'login'))
  if (session.status === 'unknown') return <AccessDenied email={session.email} base={base} />

  const { user } = session
  const isAdmin = seesTeam(user)
  const supabase = createServerSupabase(await cookies())
  const [{ data: sales }, { data: documents }, { data: users }, alerts] = await Promise.all([
    supabase.from('agency_sales').select('*').order('sold_at', { ascending: false }),
    supabase.from('agency_sale_documents').select('*').order('created_at', { ascending: false }),
    supabase.from('agency_users').select('*').order('first_name'),
    isAdmin ? countAlerts() : Promise.resolve(0),
  ])

  return (
    <AgencyShell user={user} base={base} alerts={alerts}>
      <SalesHistory initialSales={(sales ?? []) as AgencySale[]} initialDocuments={(documents ?? []) as AgencySaleDocument[]} user={user} users={(users ?? []) as AgencyUser[]} />
    </AgencyShell>
  )
}
