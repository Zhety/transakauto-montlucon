import { redirect } from 'next/navigation'
import { currentAgencyBase } from '@/lib/agency-auth'
import { agencyHref } from '@/lib/agency-path'

/** Ancienne adresse des statistiques : tout est désormais sur l'accueil (Finances / Tableau de bord). */
export default async function AgencyStatsPage() {
  redirect(agencyHref(await currentAgencyBase(), ''))
}
