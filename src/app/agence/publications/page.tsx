import { redirect } from 'next/navigation'
import { PublicationsView } from '@/components/agence/publications-view'
import { AccessDenied, AgencyShell } from '@/components/agence/shell'
import { countAlerts, currentAgencyBase, getAgencySession } from '@/lib/agency-auth'
import { agencyHref } from '@/lib/agency-path'

export const dynamic = 'force-dynamic'

/** Onglet « Réseaux sociaux » : validation des publications Facebook / Instagram des annonces (administrateurs). */
export default async function AgencyPublicationsPage() {
  const base = await currentAgencyBase()
  const session = await getAgencySession()
  if (session.status === 'anonymous') redirect(agencyHref(base, 'login'))
  if (session.status === 'unknown') return <AccessDenied email={session.email} base={base} />
  if (session.user.role !== 'admin') redirect(agencyHref(base, ''))

  return (
    <AgencyShell user={session.user} base={base} alerts={await countAlerts()}>
      <PublicationsView />
    </AgencyShell>
  )
}
