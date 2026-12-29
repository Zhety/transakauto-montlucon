import { redirect } from 'next/navigation'
import { RankingView } from '@/components/agence/ranking-view'
import { AccessDenied, AgencyShell } from '@/components/agence/shell'
import { seesTeam } from '@/lib/agency'
import { countAlerts, currentAgencyBase, getAgencySession } from '@/lib/agency-auth'
import { agencyHref } from '@/lib/agency-path'

export const dynamic = 'force-dynamic'

/** Onglet « Classement » : chiffres commerciaux de tous les commerciaux, toutes agences confondues, ouvert à toute l'équipe. Chiffres chargés côté client via /api/agence/classement. */
export default async function AgencyRankingPage() {
  const base = await currentAgencyBase()
  const session = await getAgencySession()
  if (session.status === 'anonymous') redirect(agencyHref(base, 'login'))
  if (session.status === 'unknown') return <AccessDenied email={session.email} base={base} />

  return (
    <AgencyShell user={session.user} base={base} alerts={seesTeam(session.user) ? await countAlerts() : 0}>
      <RankingView userId={session.user.id} />
    </AgencyShell>
  )
}
