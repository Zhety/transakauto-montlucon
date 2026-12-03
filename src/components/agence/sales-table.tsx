'use client'

import { type AgencySale, type AgencySaleDocument, type AgencyUser, buyerName, computeSale, docsRequired, dossierValidated, formatDay, greenKinds, sumSales } from '@/lib/agency'
import { DossierDots } from './documents'
import { CheckChip, IconPaperclip, Money, linkBtn, tdCls, tdRight, thCls, thRight } from './ui'

/** La pièce la plus parlante d'une vente : un écart avant un conforme, le plus récent sinon. */
export function leadDocument(docs: AgencySaleDocument[] | undefined): AgencySaleDocument | null {
  if (!docs?.length) return null
  const rank = { ecart: 0, doute: 1, illisible: 1, erreur: 2, en_cours: 3, en_attente: 4, conforme: 5 }
  return [...docs].sort((a, b) => rank[a.check_status] - rank[b.check_status] || b.created_at.localeCompare(a.created_at))[0]
}

/**
 * Tableau des ventes d'un mois. `mode` : « commercial » (sa commission) ou
 * « admin » (commercial, coûts, net agence).
 */
export function SalesTable({
  sales,
  mode,
  users,
  documents,
  onEdit,
  onRemove,
  onPreview,
  emptyText = 'Aucune vente.',
}: {
  sales: AgencySale[]
  mode: 'commercial' | 'admin'
  users?: Map<string, AgencyUser>
  documents: Map<string, AgencySaleDocument[]>
  onEdit?: (sale: AgencySale) => void
  onRemove?: (sale: AgencySale) => void
  onPreview: (doc: AgencySaleDocument) => void
  emptyText?: string
}) {
  if (sales.length === 0) return <p className="mt-3 text-sm text-muted">{emptyText}</p>
  const admin = mode === 'admin'
  const actions = Boolean(onEdit || onRemove)
  // La commission du commercial n'apparaît (et n'est comptée) que sur les dossiers validés : six pièces au vert.
  const visible = (sale: AgencySale) => dossierValidated(sale, documents.get(sale.id))
  const totals = sumSales(sales)
  const visibleTotals = sumSales(sales.filter(visible))
  const hidden = sales.length - sales.filter(visible).length

  return (
    <div className="-mx-5 mt-3 overflow-x-auto px-5">
      <table className={`w-full text-sm ${admin ? 'min-w-[960px]' : 'min-w-[760px]'}`}>
        <thead>
          <tr className="border-b border-line">
            <th className={thCls}>Date</th>
            {admin && <th className={thCls}>Commercial</th>}
            <th className={thCls}>Véhicule</th>
            <th className={thCls}>Vendeur / Acheteur</th>
            <th className={thCls}>Dossier</th>
            <th className={thRight}>Total TTC</th>
            <th className={thRight}>CA HT</th>
            {admin ? <th className={thRight}>Coûts</th> : <th className={thRight}>Marge garantie</th>}
            <th className={thRight}>{admin ? 'Agent' : 'Commission'}</th>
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
            const green = greenKinds(docs).length
            return (
              <tr key={sale.id} className="border-b border-line/70 last:border-0">
                <td className={`${tdCls} whitespace-nowrap`}>{formatDay(sale.sold_at)}</td>
                {admin && <td className={`${tdCls} whitespace-nowrap`}>{seller ? seller.first_name : '—'}</td>}
                <td className={tdCls}>
                  <span className="font-medium">{sale.vehicle}</span>
                  <span className="block text-xs text-muted">
                    {sale.plate ?? ''}
                    {sale.comment ? `${sale.plate ? ' · ' : ''}${sale.comment}` : ''}
                  </span>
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
                    <DossierDots documents={docs} onPick={(kind, doc) => (doc ? onPreview(doc) : onEdit?.(sale))} />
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
                <td className={tdRight}>
                  <Money value={figures.totalTtc} />
                </td>
                <td className={tdRight}>
                  <Money value={figures.revenueHt} />
                </td>
                {admin ? (
                  <td className={`${tdRight} text-muted`} title="TCA + garantie + Cash Sentinel + nettoyage">
                    <Money value={figures.deductions + figures.cleaning} />
                  </td>
                ) : (
                  <td className={tdRight}>{complete ? <Money value={figures.warrantyMargin} /> : <span className="text-muted">—</span>}</td>
                )}
                <td className={`${tdRight} ${admin ? '' : 'text-accent-ink'}`}>
                  {complete ? (
                    <Money value={figures.agentCommission} strong={!admin} />
                  ) : (
                    <span className="whitespace-nowrap text-xs font-normal text-muted" title="La commission apparaît quand les six pièces du dossier sont au vert">
                      {green}/6 au vert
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
                    {onEdit && (
                      <button type="button" onClick={() => onEdit(sale)} className={linkBtn}>
                        Modifier
                      </button>
                    )}
                    {onRemove && (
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
            <td className={tdCls} colSpan={admin ? 5 : 4}>
              Total · {sales.length} vente{sales.length > 1 ? 's' : ''}
              {hidden > 0 && <span className="ml-2 text-xs font-normal text-muted">commission hors {hidden} dossier{hidden > 1 ? 's' : ''} non validé{hidden > 1 ? 's' : ''}</span>}
            </td>
            <td className={tdRight}>
              <Money value={totals.totalTtc} />
            </td>
            <td className={tdRight}>
              <Money value={totals.revenueHt} />
            </td>
            <td className={tdRight}>{admin ? <Money value={totals.deductions + totals.cleaning} /> : <Money value={visibleTotals.warrantyMargin} />}</td>
            <td className={`${tdRight} ${admin ? '' : 'text-accent-ink'}`}>
              <Money value={visibleTotals.agentCommission} />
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
