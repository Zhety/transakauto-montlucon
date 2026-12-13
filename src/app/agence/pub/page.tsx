import { redirect } from 'next/navigation'
import { PubView } from '@/components/agence/pub-view'
import { AccessDenied, AgencyShell } from '@/components/agence/shell'
import { countAlerts, currentAgencyBase, getAgencySession } from '@/lib/agency-auth'
import { agencyHref } from '@/lib/agency-path'
import { META_TOKEN_EXPIRES, metaAdsConfigured } from '@/lib/meta-ads'

export const dynamic = 'force-dynamic'

/** Onglet « Publicité » : résultats des campagnes Meta (administrateurs). Les chiffres sont chargés côté client via /api/agence/pub. */
export default async function AgencyAdsPage() {
  const base = await currentAgencyBase()
  const session = await getAgencySession()
  if (session.status === 'anonymous') redirect(agencyHref(base, 'login'))
  if (session.status === 'unknown') return <AccessDenied email={session.email} base={base} />
  if (session.user.role !== 'admin') redirect(agencyHref(base, ''))

  return (
    <AgencyShell user={session.user} base={base} alerts={await countAlerts()}>
      <PubView configured={metaAdsConfigured} tokenExpires={META_TOKEN_EXPIRES} />
    </AgencyShell>
  )
}
