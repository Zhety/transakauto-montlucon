'use client'

import { useEffect, useMemo, useState } from 'react'
import { type AgencySale, type AgencyUser, REVIEW_PARTY_LABEL, agencyUserName, formatRate } from '@/lib/agency'
import { type ReviewRequest, partyName } from '@/lib/review-request'
import { createBrowserSupabase } from '@/lib/supabase'
import { Stars } from './review-modal'
import { Kpi, cardCls, linkBtn, tdCls, thCls } from './ui'

const stamp = (iso: string) => new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

/** Étape franchie (date, et nombre de fois au-delà d'une) ou tiret. */
function Step({ at, count }: { at: string | null; count?: number }) {
  if (!at) return <span className="text-muted">—</span>
  return (
    <span className="whitespace-nowrap">
      <span className="text-emerald-700">✓</span> {stamp(at)}
      {count && count > 1 ? <span className="text-muted"> · {count} fois</span> : null}
    </span>
  )
}

const LIMIT = 8

/**
 * Suivi des demandes d'avis envoyées par e-mail sur la période : combien de
 * mails ouverts, de liens cliqués, de notes données, et le détail personne par
 * personne. Un commercial voit les demandes de ses ventes, l'équipe de direction
 * toutes (la base applique la règle). Rien ne s'affiche tant qu'aucune demande n'existe.
 */
type Props = { sales: AgencySale[]; users: Map<string, AgencyUser>; bounds: { from: string; to: string }; label: string; team: boolean }

export function ReviewRequestsCard(props: Props) {
  const [requests, setRequests] = useState<ReviewRequest[]>([])

  useEffect(() => {
    let alive = true
    createBrowserSupabase()
      .from('review_requests')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(1000)
      .then(({ data }) => {
        if (alive && data) setRequests(data as ReviewRequest[])
      })
    return () => {
      alive = false
    }
  }, [])

  return <ReviewRequestsView {...props} requests={requests} />
}

/** Le bloc lui-même, à partir des demandes déjà lues. */
export function ReviewRequestsView({ sales, users, bounds, label, team, requests }: Props & { requests: ReviewRequest[] }) {
  const [all, setAll] = useState(false)
  const saleById = useMemo(() => new Map(sales.map((sale) => [sale.id, sale])), [sales])
  // Demandes de la période, rattachées aux ventes affichées ; les essais (sans vente) ne sont montrés qu'à la direction.
  const rows = useMemo(
    () =>
      requests.filter((request) => {
        const day = new Date(request.created_at).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' })
        if (day < bounds.from || day > bounds.to) return false
        return request.sale_id ? saleById.has(request.sale_id) : team
      }),
    [requests, bounds.from, bounds.to, saleById, team],
  )

  if (requests.length === 0) return null

  const sent = rows.length
  const bounced = rows.filter((row) => row.bounced_at).length
  const mailOpened = rows.filter((row) => row.mail_opened_at || row.page_opened_at || row.stars).length
  const clicked = rows.filter((row) => row.page_opened_at || row.stars).length
  const rated = rows.filter((row) => row.stars).length
  const google = rows.filter((row) => row.stars === 5).length
  const low = rows.filter((row) => row.stars && row.stars < 5)
  const rate = (n: number) => (sent ? formatRate(n / sent) : '—')
  const shown = all ? rows : rows.slice(0, LIMIT)

  return (
    <section className={cardCls}>
      <h2 className="text-lg font-semibold tracking-tight">Demandes d&apos;avis par e-mail</h2>
      <p className="text-xs text-muted">{label} · demandes envoyées (date d&apos;envoi), ouvertures et clics. L&apos;ouverture du mail est indicative : certaines messageries ne la signalent pas.</p>
      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Demandes envoyées" value={String(sent)} hint={bounced ? `dont ${bounced} non remis${bounced > 1 ? 'es' : 'e'}` : 'mails partis'} tone={bounced ? 'bad' : 'default'} />
        <Kpi label="Mails ouverts" value={String(mailOpened)} hint={`${rate(mailOpened)} des envois`} />
        <Kpi label="Lien cliqué" value={String(clicked)} hint={`${rate(clicked)} des envois`} />
        <Kpi label="Notes données" value={String(rated)} hint={`${rate(rated)} des envois`} tone={rated ? 'accent' : 'default'} />
        <Kpi label="5 étoiles" value={String(google)} hint="conduits sur Google" tone={google ? 'good' : 'default'} />
        <Kpi label="Notes de 1 à 4" value={String(low.length)} hint={`${low.filter((row) => row.comment).length} commentaire${low.filter((row) => row.comment).length > 1 ? 's' : ''}`} tone={low.length ? 'bad' : 'default'} />
      </div>

      {sent === 0 ? (
        <p className="mt-4 text-sm text-muted">Aucune demande envoyée sur cette période.</p>
      ) : (
        <div className="-mx-5 mt-4 overflow-x-auto px-5">
          <table className="w-full min-w-[980px] text-[13px]">
            <thead>
              <tr className="border-b border-line">
                <th className={thCls}>Envoyée</th>
                <th className={thCls}>Personne</th>
                <th className={thCls}>Véhicule</th>
                {team && <th className={thCls}>Commercial</th>}
                <th className={thCls}>Mail ouvert</th>
                <th className={thCls}>Lien cliqué</th>
                <th className={thCls}>Note</th>
                <th className={thCls}>Suite</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => {
                const sale = row.sale_id ? saleById.get(row.sale_id) : undefined
                const seller = sale ? users.get(sale.seller_id) : undefined
                return (
                  <tr key={row.id} className="border-b border-line/60 last:border-0">
                    <td className={`${tdCls} whitespace-nowrap`}>{stamp(row.created_at)}</td>
                    <td className={tdCls}>
                      <span className="font-medium">{sale ? partyName(sale, row.party) ?? '—' : 'Essai'}</span>
                      <span className="block text-xs text-muted">
                        {REVIEW_PARTY_LABEL[row.party]} · {row.email}
                      </span>
                    </td>
                    <td className={tdCls}>{sale?.vehicle ?? <span className="text-muted">—</span>}</td>
                    {team && <td className={`${tdCls} whitespace-nowrap`}>{seller ? agencyUserName(seller) : <span className="text-muted">—</span>}</td>}
                    <td className={tdCls}>{row.bounced_at ? <span className="whitespace-nowrap text-red-700">Non remis : {row.bounce_reason ?? 'mail non remis'}</span> : <Step at={row.mail_opened_at} count={row.mail_opens} />}</td>
                    <td className={tdCls}>
                      <Step at={row.page_opened_at} count={row.page_opens} />
                    </td>
                    <td className={`${tdCls} whitespace-nowrap`}>{row.stars ? <Stars value={row.stars} size="text-xs" /> : <span className="text-muted">—</span>}</td>
                    <td className={`${tdCls} max-w-72`}>
                      {row.stars === 5 ? (
                        <span className="whitespace-nowrap text-emerald-700">Parti sur Google{row.google_at ? ` · ${stamp(row.google_at)}` : ''}</span>
                      ) : row.comment ? (
                        <span className="block whitespace-pre-wrap text-graphite" title={row.comment}>
                          « {row.comment.length > 140 ? `${row.comment.slice(0, 140)}…` : row.comment} »
                        </span>
                      ) : row.stars ? (
                        <span className="text-amber-700">Note restée chez nous, sans commentaire</span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {rows.length > LIMIT && (
            <button type="button" onClick={() => setAll((value) => !value)} className={`${linkBtn} mt-2 text-sm`}>
              {all ? 'Réduire la liste' : `Voir les ${rows.length} demandes`}
            </button>
          )}
        </div>
      )}
    </section>
  )
}
