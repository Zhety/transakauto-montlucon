import { redirect } from 'next/navigation'
import { AccessDenied, AgencyShell } from '@/components/agence/shell'
import { VisitorsView } from '@/components/agence/visitors-view'
import { countAlerts, currentAgencyBase, getAgencySession } from '@/lib/agency-auth'
import { agencyHref } from '@/lib/agency-path'
import { SITE } from '@/lib/site'

export const dynamic = 'force-dynamic'

/** Onglet « Visiteurs » : qui vient sur le site et les annonces, et quelles pages sont vues (administrateurs). Chiffres chargés côté client via /api/agence/visiteurs. */
export default async function AgencyVisitorsPage() {
  const base = await currentAgencyBase()
  const session = await getAgencySession()
  if (session.status === 'anonymous') redirect(agencyHref(base, 'login'))
  if (session.status === 'unknown') return <AccessDenied email={session.email} base={base} />
  if (session.user.role !== 'admin') redirect(agencyHref(base, ''))

  return (
    <AgencyShell user={session.user} base={base} alerts={await countAlerts()}>
      <VisitorsView siteUrl={SITE.url} stockUrl={SITE.stockUrl} />
    </AgencyShell>
  )
}
