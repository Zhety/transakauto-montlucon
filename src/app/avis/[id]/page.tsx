import type { Metadata } from 'next'
import Image from 'next/image'
import { notFound } from 'next/navigation'
import { ReviewPage } from '@/components/review-page'
import { REVIEW_LINK_KEY } from '@/lib/review-request'
import { SITE } from '@/lib/site'
import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'
import logo from '../../../../public/transakauto-logo.png'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Votre avis',
  // Page ouverte depuis un mail, propre à chaque destinataire : jamais dans les résultats de recherche.
  robots: { index: false, follow: false },
}

/**
 * Page d'avis ouverte depuis le mail de demande d'avis (`/avis/<id>`).
 * Cinq étoiles : à 5 la personne est conduite sur la fiche Google de l'agence,
 * de 1 à 4 elle écrit un commentaire qui reste dans l'espace agence.
 * Rien de personnel n'est affiché : l'identifiant ne sert qu'à rattacher la note à la vente.
 */
export default async function AvisPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || !canWriteLeads) notFound()

  const admin = createAdminSupabase()
  const [{ data: found }, { data: setting }] = await Promise.all([
    admin.from('review_requests').select('id, stars, comment').eq('id', id).maybeSingle(),
    admin.from('agency_settings').select('value').eq('key', REVIEW_LINK_KEY).maybeSingle(),
  ])
  if (!found) notFound()
  // Clic sur le lien du mail : la page s'ouvre, on le compte (suivi de l'espace agence).
  await admin.rpc('review_request_opened', { request_id: id, what: 'page' }).then(
    () => undefined,
    () => undefined,
  )
  const google = typeof setting?.value === 'string' && /^https:\/\//.test(setting.value.trim()) ? setting.value.trim() : null

  return (
    <main className="flex min-h-dvh flex-col items-center bg-paper px-4 py-8 sm:justify-center sm:py-12">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-line bg-card shadow-sm">
        <div className="flex items-center gap-3 bg-ink px-6 py-5">
          <Image src={logo} alt="Transakauto" height={38} priority className="h-8 w-auto" />
          <span className="border-l border-white/25 pl-3 text-[11px] font-medium uppercase tracking-[0.28em] text-white/70">Montluçon</span>
        </div>
        <div className="h-1 bg-accent" />
        <ReviewPage id={found.id as string} agency={SITE.name} google={google} initialStars={(found.stars as number | null) ?? 0} closed={Boolean(found.comment)} />
      </div>
      <p className="mt-5 text-center text-xs text-muted">
        {SITE.name} · {SITE.address.street}, {SITE.address.postalCode} {SITE.address.city}
      </p>
    </main>
  )
}
