import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { ProspectionView } from '@/components/agence/prospection-view'
import { AccessDenied, AgencyShell } from '@/components/agence/shell'
import { type AgencyAppointment, type AgencyUser, parseSettings } from '@/lib/agency'
import { countAlerts, currentAgencyBase, getAgencySession } from '@/lib/agency-auth'
import { agencyHref } from '@/lib/agency-path'
import { createServerSupabase } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

/** Prospection : rendez-vous du call center (les siens pour un commercial, tous pour un admin). */
export default async function AgencyProspectionPage() {
  const base = await currentAgencyBase()
  const session = await getAgencySession()
  if (session.status === 'anonymous') redirect(agencyHref(base, 'login'))
  if (session.status === 'unknown') return <AccessDenied email={session.email} base={base} />

  const { user } = session
  const isAdmin = user.role === 'admin'
  const supabase = createServerSupabase(await cookies())
  const [{ data: appointments }, { data: users }, { data: settings }, alerts] = await Promise.all([
    supabase.from('agency_appointments').select('*').order('scheduled_at', { ascending: false }),
    supabase.from('agency_users').select('*').order('first_name'),
    supabase.from('agency_settings').select('key, value'),
    isAdmin ? countAlerts() : Promise.resolve(0),
  ])

  return (
    <AgencyShell user={user} base={base} alerts={alerts}>
      <ProspectionView
        user={user}
        users={(users ?? []) as AgencyUser[]}
        initialAppointments={(appointments ?? []) as AgencyAppointment[]}
        initialSettings={{
          ...parseSettings(settings),
          // Réglages Google : la RLS ne les renvoie qu'aux admins.
          google_calendar_id: (settings ?? []).find((row) => row.key === 'google_calendar_id')?.value,
          google_service_account: (settings ?? []).find((row) => row.key === 'google_service_account')?.value,
        }}
      />
    </AgencyShell>
  )
}
