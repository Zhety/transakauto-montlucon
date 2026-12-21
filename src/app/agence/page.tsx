import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { DashboardView } from '@/components/agence/dashboard-view'
import { AccessDenied, AgencyShell } from '@/components/agence/shell'
import { type AgencyAppointment, type AgencyCost, type AgencySale, type AgencySaleDocument, type AgencyUser, parseSettings, seesTeam } from '@/lib/agency'
import { EMPTY_ACTIVITY } from '@/lib/agency-activity'
import { loadAgencyActivity } from '@/lib/agency-activity-server'
import { countAlerts, currentAgencyBase, getAgencySession } from '@/lib/agency-auth'
import { agencyHref } from '@/lib/agency-path'
import { createServerSupabase } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

/** Accueil : « Finances » pour un commercial, « Tableau de bord » pour un admin. */
export default async function AgencyHomePage() {
  const base = await currentAgencyBase()
  const session = await getAgencySession()
  if (session.status === 'anonymous') redirect(agencyHref(base, 'login'))
  if (session.status === 'unknown') return <AccessDenied email={session.email} base={base} />

  const { user } = session
  const isAdmin = user.role === 'admin'
  // Référent : les chiffres de l'équipe (leads, plaquettes, pastille Contrôles) sans les charges.
  const team = seesTeam(user)
  // Lectures soumises à RLS : un commercial ne reçoit que ses ventes (et celles scindées avec lui).
  const supabase = createServerSupabase(await cookies())
  const [{ data: sales }, { data: users }, { data: costs }, { data: documents }, { data: appointments }, { data: settings }, alerts] = await Promise.all([
    supabase.from('agency_sales').select('*').order('sold_at', { ascending: false }),
    supabase.from('agency_users').select('*').order('first_name'),
    isAdmin ? supabase.from('agency_costs').select('*').order('month') : Promise.resolve({ data: [] as AgencyCost[] }),
    supabase.from('agency_sale_documents').select('*').order('created_at', { ascending: false }),
    supabase.from('agency_appointments').select('*'),
    supabase.from('agency_settings').select('key, value'),
    team ? countAlerts() : Promise.resolve(0),
  ])
  // Leads du tableau et plaquettes PDF par commercial (administrateur et référent : lecture avec la clé de service).
  const activity = team ? await loadAgencyActivity((users ?? []) as AgencyUser[]) : EMPTY_ACTIVITY

  return (
    <AgencyShell user={user} base={base} alerts={alerts}>
      <DashboardView
        user={user}
        initialSales={(sales ?? []) as AgencySale[]}
        users={(users ?? []) as AgencyUser[]}
        costs={(costs ?? []) as AgencyCost[]}
        documents={(documents ?? []) as AgencySaleDocument[]}
        appointments={(appointments ?? []) as AgencyAppointment[]}
        settings={parseSettings(settings)}
        activity={activity}
        base={base}
      />
    </AgencyShell>
  )
}
