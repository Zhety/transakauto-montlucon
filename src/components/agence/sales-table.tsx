'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import { type AgencySale, type AgencySaleDocument, type AgencyUser, agentShare, buyerName, computeSale, docsRequired, dossierValidated, formatDay, formatEuros, greenKinds, requiredKinds, sumSales } from '@/lib/agency'
import { createBrowserSupabase } from '@/lib/supabase'
import { DossierDots } from './documents'
import { ReviewCell } from './review-modal'
import { CheckChip, IconPaperclip, Money, describeError, linkBtn, tdCls, tdRight, thCls, thRight } from './ui'

/** La pièce la plus parlante d'une vente : un écart avant un conforme, le plus récent sinon. */
export function leadDocument(docs: AgencySaleDocument[] | undefined): AgencySaleDocument | null {
  if (!docs?.length) return null
  const rank = { ecart: 0, doute: 1, illisible: 1, erreur: 2, en_cours: 3, en_attente: 4, conforme: 5 }
  return [...docs].sort((a, b) => rank[a.check_status] - rank[b.check_status] || b.created_at.localeCompare(a.created_at))[0]
}

/**
 * État « facturée / terminée » d'une vente, réservé aux administrateurs (la base
 * refuse le changement aux autres rôles) : un bouton pour le poser, la date et
 * un lien pour le retirer une fois posé.
 */
function InvoiceCell({ sale, userId, onChanged }: { sale: AgencySale; userId?: string; onChanged: (sale: AgencySale) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function set(invoiced: boolean) {
    if (!invoiced && !window.confirm('Retirer l’état « facturée / terminée » de cette vente ?')) return
    setBusy(true)
    setError(null)
    const { data, error: dbError } = await createBrowserSupabase()
      .from('agency_sales')
      .update({ invoiced_at: invoiced ? new Date().toISOString() : null, invoiced_by: invoiced ? (userId ?? null) : null })
      .eq('id', sale.id)
      .select('*')
      .single()
    setBusy(false)
    if (dbError || !data) return setError(describeError(dbError ?? "la base n'a rien enregistré"))
    onChanged(data as AgencySale)
  }

  if (sale.draft) return <span className="text-xs text-muted">—</span>
  return (
    <>
      {sale.invoiced_at ? (
        <>
          <span className="inline-block rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">Facturée / terminée</span>
          <span className="mt-0.5 block text-[11px] text-muted">
            le {new Date(sale.invoiced_at).toLocaleDateString('fr-FR')} ·{' '}
            <button type="button" onClick={() => void set(false)} disabled={busy} className="cursor-pointer underline-offset-2 hover:text-ink hover:underline">
              annuler
            </button>
          </span>
        </>
      ) : (
        <button type="button" onClick={() => void set(true)} disabled={busy} className="cursor-pointer whitespace-nowrap rounded-full border border-line bg-white px-2.5 py-1 text-xs font-medium text-graphite transition-colors hover:border-ink hover:text-ink disabled:opacity-60">
          {busy ? 'Enregistrement…' : 'Passer en facturée'}
        </button>
      )}
      {error && <span className="mt-0.5 block max-w-40 whitespace-normal text-[11px] text-red-700">{error}</span>}
    </>
  )
}

/**
 * Tableau des ventes d'un mois. `mode` : « commercial » (sa commission),
 * « referent » (colonne commercial et commission de chacun, sans les coûts ni le
 * net agence) ou « admin » (commercial, coûts, net agence).
 */
export function SalesTable({
  sales,
  mode,
  users,
  userId,
  documents,
  onEdit,
  onRemove,
  onReview,
  onInvoiced,
  onPreview,
  emptyText = 'Aucune vente.',
}: {
  sales: AgencySale[]
  mode: 'commercial' | 'referent' | 'admin'
  users?: Map<string, AgencyUser>
  /** Commercial connecté : sa part sur les ventes scindées, modification de ses seules ventes. */
  userId?: string
  documents: Map<string, AgencySaleDocument[]>
  onEdit?: (sale: AgencySale) => void
  onRemove?: (sale: AgencySale) => void
  /** Saisie des avis Google (vendeur, acheteur) de la vente. */
  onReview?: (sale: AgencySale) => void
  /** Administrateur : la vente vient de passer en « facturée / terminée » (ou d'en sortir). Affiche la colonne. */
  onInvoiced?: (sale: AgencySale) => void
  onPreview: (doc: AgencySaleDocument) => void
  emptyText?: string
}) {
  if (sales.length === 0) return <p className="mt-3 text-sm text-muted">{emptyText}</p>
  const admin = mode === 'admin'
  const team = mode !== 'commercial'
  const actions = Boolean(onEdit || onRemove)
  const invoicing = admin && Boolean(onInvoiced)
  // Fiche véhicule de l'espace agence : même base que la page courante (/agence sur le domaine principal, rien sur agence.).
  const pathname = usePathname()
  const vehiclesBase = `${pathname.startsWith('/agence') ? '/agence' : ''}/vehicules`
  // La commission du commercial n'apparaît (et n'est comptée) que sur les dossiers validés : toutes les pièces exigées au vert.
  // Les brouillons ne comptent dans aucun total.
  const counted = sales.filter((sale) => !sale.draft)
  const drafts = sales.length - counted.length
  const visible = (sale: AgencySale) => !sale.draft && dossierValidated(sale, documents.get(sale.id))
  const totals = sumSales(counted)
  const visibleTotals = sumSales(sales.filter(visible))
  // Part du commercial connecté (moitié sur une vente scindée) ; l'admin et le référent voient le total versé.
  const share = (sale: AgencySale, figures: ReturnType<typeof computeSale>) => (team ? figures.agentCommission : agentShare(sale, figures))
  const visibleCommission = sales.filter(visible).reduce((sum, sale) => sum + share(sale, computeSale(sale)), 0)
  const hidden = counted.length - sales.filter(visible).length

  return (
    <div className="-mx-5 mt-3 overflow-x-auto px-5">
      <table className={`w-full text-[13px] ${admin ? (invoicing ? 'min-w-[1540px]' : 'min-w-[1400px]') : team ? 'min-w-[1180px]' : 'min-w-[1080px]'}`}>
        <thead>
          <tr className="border-b border-line">
            <th className={thCls}>Date</th>
            {team && <th className={thCls}>Commercial</th>}
            <th className={thCls}>Véhicule</th>
            <th className={thCls}>Vendeur / Acheteur</th>
            <th className={thCls}>Dossier</th>
            <th className={thCls} title="Avis Google du vendeur (V) et de l'acheteur (A)">Avis</th>
            {invoicing && <th className={thCls} title="Vente facturée et terminée, état posé par un administrateur">Facturation</th>}
            <th className={thRight}>Total TTC</th>
            <th className={thRight}>CA HT</th>
            <th className={thRight} title="Prix de vente TTC de la garantie (marge + achat)">Garantie vendue</th>
            <th className={thRight} title="Prix d'achat de la garantie">Achat garantie</th>
            <th className={thRight} title="Taxe sur la garantie : 18 % de la marge (vente − achat)">TCA</th>
            {admin ? (
              <th className={thRight} title="Retirés du CA HT avant partage : TCA + achat de la garantie + Cash Sentinel + nettoyage">
                Coûts déduits
              </th>
            ) : (
              <th className={thRight}>Marge garantie</th>
            )}
            <th className={thRight}>{team ? 'Agent' : 'Commission'}</th>
            {admin && <th className={thRight}>Net agence</th>}
            {actions && <th className={thCls} />}
          </tr>
        </thead>
        <tbody>
          {sales.map((sale) => {
            const figures = computeSale(sale)
            const docs = documents.get(sale.id) ?? []
            const lead = leadDocument(docs)
            const seller = users?.get(sale.seller_id)
            const complete = visible(sale)
            const kinds = requiredKinds(sale).length
            const green = greenKinds(sale, docs).length
            const partner = sale.split_with ? users?.get(sale.split_with) : undefined
            const splitLabel = sale.split_with ? (userId && sale.split_with === userId ? `scindée avec ${seller?.first_name ?? '…'}` : `scindée avec ${partner?.first_name ?? '…'}`) : null
            const mine = admin || !userId || sale.seller_id === userId
            return (
              <tr key={sale.id} className={`border-b border-line/70 last:border-0 ${sale.draft ? 'bg-amber-50/40' : ''}`}>
                <td className={`${tdCls} whitespace-nowrap`}>
                  {formatDay(sale.sold_at)}
                  {sale.draft && <span className="block text-[10px] font-semibold uppercase tracking-wide text-amber-700">Brouillon</span>}
                </td>
                {team && <td className={`${tdCls} whitespace-nowrap`}>{seller ? seller.first_name : '—'}</td>}
                <td className={`${tdCls} max-w-64`}>
                  <span className="block truncate font-medium" title={sale.vehicle}>{sale.vehicle}</span>
                  {sale.source_ref && (
                    <Link href={`${vehiclesBase}/${sale.source_ref}`} className="font-mono text-[11px] text-accent-ink hover:underline">
                      {sale.source_ref}
                    </Link>
                  )}
                  <span className="block truncate text-xs text-muted" title={sale.comment ?? undefined}>
                    {sale.plate ?? ''}
                    {sale.comment ? `${sale.plate ? ' · ' : ''}${sale.comment}` : ''}
                  </span>
                  {splitLabel && <span className="block text-xs font-medium text-accent-ink">Vente {splitLabel}</span>}
                  {sale.eplaque && (
                    <span className={`block text-xs ${sale.eplaque_done_at ? 'text-muted' : 'text-amber-800'}`} title={sale.eplaque_done_at ? 'Dossier Eplaque terminé, carte grise reçue' : 'Dossier Eplaque en cours'}>
                      Eplaque {sale.eplaque_ref ? `n° ${sale.eplaque_ref}` : 'sans n° de dossier'} · {sale.eplaque_done_at ? 'terminé' : 'en cours'}
                    </span>
                  )}
                </td>
                <td className={`${tdCls} max-w-56`}>
                  {sale.vendor_name || buyerName(sale) ? (
                    <>
                      <span className="block truncate text-xs text-graphite" title={[sale.vendor_name, sale.vendor_address].filter(Boolean).join(' · ')}>
                        <span className="text-muted">V.</span> {sale.vendor_name ?? '—'}
                        {sale.vendor_address && <span className="text-muted"> · {sale.vendor_address}</span>}
                      </span>
                      <span className="block truncate text-xs" title={[buyerName(sale), sale.buyer_address].filter(Boolean).join(' · ')}>
                        <span className="text-muted">A.</span> <span className="font-medium">{buyerName(sale) ?? '—'}</span>
                        {sale.buyer_address && <span className="text-muted"> · {sale.buyer_address}</span>}
                      </span>
                    </>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </td>
                <td className={`${tdCls} whitespace-nowrap`}>
                  {docsRequired(sale) ? (
                    <DossierDots sale={sale} documents={docs} onPick={(kind, doc) => (doc ? onPreview(doc) : onEdit?.(sale))} />
                  ) : lead ? (
                    <button type="button" onClick={() => onPreview(lead)} className="inline-flex items-center gap-1.5" title={`${docs.length} pièce${docs.length > 1 ? 's' : ''} · aperçu`}>
                      <CheckChip status={lead.check_status} reviewed={Boolean(lead.reviewed_at)} />
                      {docs.length > 1 && <span className="text-xs text-muted">+{docs.length - 1}</span>}
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs text-muted" title="Aucun justificatif déposé">
                      <IconPaperclip className="h-3.5 w-3.5" /> aucune
                    </span>
                  )}
                </td>
                <td className={`${tdCls} whitespace-nowrap`}>{sale.draft ? <span className="text-xs text-muted">—</span> : <ReviewCell sale={sale} onClick={onReview && mine ? () => onReview(sale) : undefined} />}</td>
                {invoicing && (
                  <td className={`${tdCls} whitespace-nowrap`}>
                    <InvoiceCell sale={sale} userId={userId} onChanged={onInvoiced!} />
                  </td>
                )}
                <td className={tdRight}>
                  <Money value={figures.totalTtc} />
                </td>
                <td className={tdRight}>
                  <Money value={figures.revenueHt} />
                </td>
                <td className={tdRight}>{Number(sale.warranty_extension) > 0 ? <Money value={Number(sale.warranty_extension)} /> : <span className="text-muted">—</span>}</td>
                <td className={`${tdRight} text-muted`}>{Number(sale.warranty_cost) > 0 ? <Money value={Number(sale.warranty_cost)} /> : '—'}</td>
                <td className={`${tdRight} text-muted`}>{figures.tca > 0 ? <Money value={figures.tca} /> : '—'}</td>
                {admin ? (
                  <td className={`${tdRight} text-muted`} title={`TCA ${formatEuros(figures.tca)} + garantie ${formatEuros(Number(sale.warranty_cost))} + Cash Sentinel ${formatEuros(figures.cashSentinel)} + nettoyage ${formatEuros(figures.cleaning)}`}>
                    <Money value={figures.deductions + figures.cleaning} />
                  </td>
                ) : (
                  <td className={tdRight}>{complete ? <Money value={figures.warrantyMargin} /> : <span className="text-muted">—</span>}</td>
                )}
                <td className={`${tdRight} ${admin ? '' : 'text-accent-ink'}`}>
                  {sale.draft ? (
                    <span className="text-xs font-normal text-muted" title="Brouillon : à compléter puis valider">à valider</span>
                  ) : complete ? (
                    <>
                      <Money value={share(sale, figures)} strong={!admin} />
                      {sale.split_with && <span className="block text-xs font-normal text-muted">{team ? 'à partager ½ / ½' : 'ma moitié'}</span>}
                    </>
                  ) : (
                    <span className="whitespace-nowrap text-xs font-normal text-muted" title="La commission apparaît quand toutes les pièces du dossier sont au vert">
                      {green}/{kinds} au vert
                    </span>
                  )}
                </td>
                {admin && (
                  <td className={`${tdRight} text-accent-ink`}>
                    <Money value={figures.agencyNet} strong />
                  </td>
                )}
                {actions && (
                  <td className={`${tdRight} whitespace-nowrap`}>
                    {onEdit && mine && (
                      <button type="button" onClick={() => onEdit(sale)} className={linkBtn}>
                        Modifier
                      </button>
                    )}
                    {onRemove && mine && (
                      <button type="button" onClick={() => onRemove(sale)} className="ml-3 text-red-600 underline-offset-2 hover:underline">
                        Supprimer
                      </button>
                    )}
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
        <tfoot>
          <tr className="border-t border-line font-semibold">
            <td className={tdCls} colSpan={(team ? 6 : 5) + (invoicing ? 1 : 0)}>
              Total · {counted.length} vente{counted.length > 1 ? 's' : ''}
              {drafts > 0 && <span className="ml-2 text-xs font-normal text-muted">+ {drafts} brouillon{drafts > 1 ? 's' : ''} non compté{drafts > 1 ? 's' : ''}</span>}
              {hidden > 0 && <span className="ml-2 text-xs font-normal text-muted">commission hors {hidden} dossier{hidden > 1 ? 's' : ''} non validé{hidden > 1 ? 's' : ''}</span>}
            </td>
            <td className={tdRight}>
              <Money value={totals.totalTtc} />
            </td>
            <td className={tdRight}>
              <Money value={totals.revenueHt} />
            </td>
            <td className={tdRight}>
              <Money value={counted.reduce((sum, sale) => sum + Number(sale.warranty_extension), 0)} />
            </td>
            <td className={tdRight}>
              <Money value={counted.reduce((sum, sale) => sum + Number(sale.warranty_cost), 0)} />
            </td>
            <td className={tdRight}>
              <Money value={totals.tca} />
            </td>
            <td className={tdRight}>{admin ? <Money value={totals.deductions + totals.cleaning} /> : <Money value={visibleTotals.warrantyMargin} />}</td>
            <td className={`${tdRight} ${admin ? '' : 'text-accent-ink'}`}>
              <Money value={visibleCommission} />
            </td>
            {admin && (
              <td className={`${tdRight} text-accent-ink`}>
                <Money value={totals.agencyNet} />
              </td>
            )}
            {actions && <td />}
          </tr>
        </tfoot>
      </table>
    </div>
  )
}
