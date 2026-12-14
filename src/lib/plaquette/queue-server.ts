import { canWriteLeads, createAdminSupabase } from '@/lib/supabase'
import type { PlaquetteQueueState, PlaquetteRequest, PlaquetteStatus } from './queue'

/** Les 30 dernières demandes, avec un lien signé pour celles qui sont prêtes. Serveur uniquement. */
export async function listPlaquetteRequests(): Promise<PlaquetteQueueState> {
  if (!canWriteLeads) return { requests: [], workerSeenAt: null, error: 'Supabase non configuré' }
  const admin = createAdminSupabase()

  const [{ data: rows, error }, { data: members }, { data: worker }, { data: agencyUsers }] = await Promise.all([
    admin
      .from('plaquettes')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(30),
    admin.from('members').select('id, first_name, last_name'),
    admin.from('plaquette_worker').select('seen_at').eq('id', 'mac').maybeSingle(),
    admin.from('agency_users').select('id, first_name, last_name'),
  ])

  if (error) {
    const missing = /relation .*plaquettes|schema cache/i.test(error.message)
    return {
      requests: [],
      workerSeenAt: null,
      error: missing
        ? 'La file d’attente n’existe pas encore : exécutez supabase/migrations/008_plaquettes.sql dans Supabase → SQL Editor.'
        : error.message,
    }
  }

  const names = new Map(
    [...(members ?? []), ...(agencyUsers ?? [])].map((member) => [member.id as string, [member.first_name, member.last_name].filter(Boolean).join(' ')]),
  )

  // Un seul appel au stockage pour tous les liens : signer les PDF un par un
  // en parallèle saturait le pool de connexions de l'API Storage (« Too many
  // connections issued to the database ») et faisait échouer les dépôts du
  // worker au même instant.
  const readyPaths = (rows ?? [])
    .filter((row) => row.status === 'prete' && row.pdf_path)
    .map((row) => row.pdf_path as string)
  const signedByPath = new Map<string, string>()
  if (readyPaths.length) {
    const { data: signed } = await admin.storage.from('plaquettes').createSignedUrls(readyPaths, 3600)
    for (const item of signed ?? []) {
      if (item.path && item.signedUrl) signedByPath.set(item.path, item.signedUrl)
    }
  }

  const requests: PlaquetteRequest[] = (rows ?? []).map((row) => {
    let downloadUrl: string | null = null
    if (row.status === 'prete' && row.pdf_path) {
      const signedUrl = signedByPath.get(row.pdf_path as string)
      if (signedUrl) {
        const filename = row.pdf_filename as string | null
        downloadUrl = filename ? `${signedUrl}&download=${encodeURIComponent(filename)}` : signedUrl
      }
    }
    return {
      id: row.id as string,
      created_at: row.created_at as string,
      status: row.status as PlaquetteStatus,
      url: row.url as string,
      road_fees_eur: (row.road_fees_eur as number | null | undefined) ?? null,
      ref: (row.ref as string | null) ?? null,
      title: (row.title as string | null) ?? null,
      agent: (row.agent as string | null) ?? null,
      note: (row.note as string | null) ?? null,
      error: (row.error as string | null) ?? null,
      pdf_filename: (row.pdf_filename as string | null) ?? null,
      download_url: downloadUrl,
      requested_by_name: names.get((row.requested_by ?? row.requested_by_agency) as string) ?? null,
      started_at: (row.started_at as string | null) ?? null,
      finished_at: (row.finished_at as string | null) ?? null,
    }
  })

  return { requests, workerSeenAt: (worker?.seen_at as string | undefined) ?? null, error: null }
}
