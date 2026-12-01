'use client'

import { useCallback, useMemo, useState } from 'react'
import { type AgencySale, type AgencySaleDocument, type AgencyUser, CHECK_STATUS_LABEL, agencyUserName, formatDay, formatEuros, needsReview } from '@/lib/agency'
import { createBrowserSupabase } from '@/lib/supabase'
import { CheckTable, DocumentPreview, formatSize } from './documents'
import { CheckChip, ErrorBanner, IconChevron, cardCls, describeError, ghostBtn, linkBtn, primaryBtn } from './ui'

/**
 * Page « Alertes » des administrateurs : les justificatifs lus par l'agent du
 * Mac, écarts en tête. L'admin ouvre l'aperçu, compare, puis marque « vérifié »
 * (avec une note s'il veut). La pastille du menu compte les pièces non vues.
 */
export function AlertsView({
  initialDocuments,
  sales,
  users,
  user,
  workerSeenAt,
}: {
  initialDocuments: AgencySaleDocument[]
  sales: AgencySale[]
  users: AgencyUser[]
  user: AgencyUser
  workerSeenAt: string | null
}) {
  const [documents, setDocuments] = useState(initialDocuments)
  const [preview, setPreview] = useState<AgencySaleDocument | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'a_controler' | 'tout'>('a_controler')

  const saleById = useMemo(() => new Map(sales.map((sale) => [sale.id, sale])), [sales])
  const userById = useMemo(() => new Map(users.map((item) => [item.id, item])), [users])

  const rank = (doc: AgencySaleDocument) => (needsReview(doc) ? 0 : doc.check_status === 'en_attente' || doc.check_status === 'en_cours' ? 1 : doc.reviewed_at ? 3 : 2)
  const shown = useMemo(
    () =>
      documents
        .filter((doc) => filter === 'tout' || needsReview(doc) || doc.check_status === 'en_attente' || doc.check_status === 'en_cours')
        .sort((a, b) => rank(a) - rank(b) || b.created_at.localeCompare(a.created_at)),
    [documents, filter],
  )
  const toReview = documents.filter(needsReview).length
  const online = workerSeenAt ? Date.now() - new Date(workerSeenAt).getTime() < 3 * 60 * 1000 : false

  async function review(doc: AgencySaleDocument, note: string | null) {
    setError(null)
    const values = { reviewed_at: new Date().toISOString(), reviewed_by: user.id, review_note: note }
    const { data, error: dbError } = await createBrowserSupabase().from('agency_sale_documents').update(values).eq('id', doc.id).select('*').single()
    if (dbError || !data) return setError(describeError(dbError ?? 'la base n\'a rien modifié'))
    setDocuments((list) => list.map((item) => (item.id === doc.id ? (data as AgencySaleDocument) : item)))
  }

  async function reopen(doc: AgencySaleDocument) {
    setError(null)
    const { data, error: dbError } = await createBrowserSupabase()
      .from('agency_sale_documents')
      .update({ reviewed_at: null, reviewed_by: null, review_note: null })
      .eq('id', doc.id)
      .select('*')
      .single()
    if (dbError || !data) return setError(describeError(dbError ?? 'la base n\'a rien modifié'))
    setDocuments((list) => list.map((item) => (item.id === doc.id ? (data as AgencySaleDocument) : item)))
  }

  async function recheck(doc: AgencySaleDocument) {
    setError(null)
    const { data, error: dbError } = await createBrowserSupabase()
      .from('agency_sale_documents')
      .update({ check_status: 'en_attente', check_error: null, reviewed_at: null, reviewed_by: null, review_note: null })
      .eq('id', doc.id)
      .select('*')
      .single()
    if (dbError || !data) return setError(describeError(dbError ?? 'la base n\'a rien modifié'))
    setDocuments((list) => list.map((item) => (item.id === doc.id ? (data as AgencySaleDocument) : item)))
  }

  const closePreview = useCallback(() => setPreview(null), [])

  return (
    <div className="space-y-6">
      <ErrorBanner message={error} onClose={() => setError(null)} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Alertes</h1>
          <p className="text-sm text-muted">
            {toReview > 0 ? `${toReview} pièce${toReview > 1 ? 's' : ''} à contrôler visuellement.` : 'Aucune pièce à contrôler.'}{' '}
            <span className={`inline-flex items-center gap-1.5 ${online ? 'text-emerald-700' : 'text-muted'}`}>
              <span className={`inline-block h-2 w-2 rounded-full ${online ? 'bg-emerald-500' : 'bg-line'}`} />
              Agent factures {online ? 'connecté' : workerSeenAt ? `hors ligne (vu le ${formatDay(workerSeenAt)})` : 'jamais connecté'}
            </span>
          </p>
        </div>
        <div className="inline-flex overflow-hidden rounded-full border border-line bg-white text-sm">
          {(['a_controler', 'tout'] as const).map((key) => (
            <button key={key} type="button" onClick={() => setFilter(key)} className={`px-4 py-2 transition-colors ${filter === key ? 'bg-ink text-white' : 'text-graphite hover:bg-paper'}`}>
              {key === 'a_controler' ? 'À contrôler' : 'Toutes les pièces'}
            </button>
          ))}
        </div>
      </div>

      {shown.length === 0 ? (
        <section className={cardCls}>
          <p className="text-sm text-muted">
            {filter === 'tout' ? 'Aucun justificatif déposé pour l\'instant.' : 'Rien à contrôler : tous les justificatifs lus sont conformes ou déjà vérifiés.'}
          </p>
        </section>
      ) : (
        <ul className="space-y-3">
          {shown.map((doc) => {
            const sale = saleById.get(doc.sale_id)
            const seller = sale ? userById.get(sale.seller_id) : undefined
            const expanded = open === doc.id
            const result = doc.check_result
            const attention = needsReview(doc)
            return (
              <li key={doc.id} className={`${cardCls} ${attention ? 'border-amber-300' : ''}`}>
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CheckChip status={doc.check_status} reviewed={Boolean(doc.reviewed_at)} full />
                      <span className="text-xs text-muted">déposée le {formatDay(doc.created_at)}</span>
                    </div>
                    <p className="mt-1.5 font-medium">
                      {sale ? sale.vehicle : 'Vente supprimée'}
                      {sale?.plate && <span className="ml-2 text-sm text-muted">{sale.plate}</span>}
                    </p>
                    <p className="text-sm text-muted">
                      {seller ? agencyUserName(seller) : 'Commercial inconnu'}
                      {sale && ` · vente du ${formatDay(sale.sold_at)} · ${formatEuros(Number(sale.road_fees_ttc) + Number(sale.intermediation_ttc))} TTC`}
                      {' · '}
                      {doc.filename} ({formatSize(doc.size_bytes)})
                    </p>
                    {result?.summary && <p className="mt-2 text-sm text-graphite">{result.summary}</p>}
                    {doc.check_error && <p className="mt-2 text-sm text-red-700">{doc.check_error}</p>}
                    {doc.review_note && (
                      <p className="mt-2 text-sm text-graphite">
                        <span className="font-medium">Note : </span>
                        {doc.review_note}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => setPreview(doc)} className={ghostBtn}>
                      Aperçu
                    </button>
                    {result && (
                      <button type="button" onClick={() => setOpen(expanded ? null : doc.id)} className={`${ghostBtn} inline-flex items-center gap-1.5`}>
                        Détails <IconChevron direction={expanded ? 'up' : 'down'} className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {!doc.reviewed_at && (doc.check_status === 'ecart' || doc.check_status === 'illisible' || doc.check_status === 'erreur' || doc.check_status === 'conforme') && (
                      <button
                        type="button"
                        onClick={() => {
                          const note = window.prompt('Marquer comme vérifié. Une note (facultatif) :', '')
                          if (note === null) return
                          void review(doc, note.trim() || null)
                        }}
                        className={primaryBtn}
                      >
                        Vérifié
                      </button>
                    )}
                    {doc.reviewed_at && (
                      <button type="button" onClick={() => void reopen(doc)} className={linkBtn + ' text-sm'}>
                        Rouvrir
                      </button>
                    )}
                    {(doc.check_status === 'erreur' || doc.check_status === 'illisible' || doc.reviewed_at) && (
                      <button type="button" onClick={() => void recheck(doc)} className={linkBtn + ' text-sm'} title="Renvoyer la pièce à l'agent">
                        Revérifier
                      </button>
                    )}
                  </div>
                </div>
                {expanded && result && (
                  <div className="mt-4 grid gap-4 border-t border-line pt-4 lg:grid-cols-2">
                    <div>
                      <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Comparaison · {result.documentType || CHECK_STATUS_LABEL[doc.check_status]}</p>
                      <CheckTable checks={result.checks} />
                    </div>
                    {result.extracted.lines.length > 0 && (
                      <div>
                        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Lignes relevées dans le document</p>
                        <ul className="list-disc space-y-0.5 pl-4 text-xs text-graphite">
                          {result.extracted.lines.map((line, index) => (
                            <li key={index}>{line}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {preview && <DocumentPreview doc={preview} subtitle={saleById.get(preview.sale_id)?.vehicle} onClose={closePreview} />}
    </div>
  )
}
