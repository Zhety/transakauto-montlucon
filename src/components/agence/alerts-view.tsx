'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import {
  type AgencySale,
  type AgencySaleDocument,
  type AgencyUser,
  type DocumentKind,
  type Light,
  DOCUMENT_KIND_LABEL,
  DOCUMENT_KIND_SHORT,
  REQUIRED_KINDS,
  requiredKinds,
  ctWaived,
  docsRequired,
  documentHistory,
  documentLight,
  documentOfKind,
  formatDay,
  isCurrent,
  kindLight,
  needsReview,
  redeposited,
} from '@/lib/agency'
import { createBrowserSupabase } from '@/lib/supabase'
import { DocumentPreview, DocumentSlot, LightDot, deleteDocument, uploadDocument, useLiveDocuments } from './documents'
import { ErrorBanner, Modal, cardCls, describeError, fieldCls, ghostBtn, linkBtn, primaryBtn, tdCls, thCls } from './ui'

/**
 * Page « Contrôles » des administrateurs (en lecture seule pour un référent : il voit
 * les pièces, ne les valide pas) : une ligne par véhicule vendu (à
 * partir de novembre 2026) et un feu par pièce du dossier. Vert : la pièce
 * est là et l'agent la trouve conforme (ou un admin l'a contrôlée). Jaune :
 * écart, doute, document illisible ou erreur, à regarder. Rouge : pièce
 * absente. Gris : déposée, pas encore lue par l'agent. Une pièce déposée
 * plusieurs fois par le commercial passe aussi au jaune, avec le nombre de
 * dépôts : les anciennes versions restent consultables dans l'aperçu.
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
  const [slot, setSlot] = useState<{ sale: AgencySale; kind: DocumentKind } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState<'a_controler' | 'tous'>('a_controler')
  // Seul un administrateur contrôle, dépose, remplace ou retire une pièce (la base le vérifie aussi).
  const canEdit = user.role === 'admin'
  const replacePicker = useRef<HTMLInputElement>(null)
  const replaceAll = useCallback((list: AgencySaleDocument[]) => {
    setDocuments(list)
    setPreview((current) => (current ? list.find((item) => item.id === current.id) ?? current : current))
  }, [])
  useLiveDocuments(documents, replaceAll)

  const userById = useMemo(() => new Map(users.map((item) => [item.id, item])), [users])
  const saleById = useMemo(() => new Map(sales.map((sale) => [sale.id, sale])), [sales])
  const bySale = useMemo(() => {
    const map = new Map<string, AgencySaleDocument[]>()
    for (const doc of documents) map.set(doc.sale_id, [...(map.get(doc.sale_id) ?? []), doc])
    return map
  }, [documents])

  /** Feu de la colonne « Autres » : la pire des pièces libres, ou rien. */
  const othersLight = (docs: AgencySaleDocument[]): { light: Light | null; count: number; lead: AgencySaleDocument | null } => {
    const others = docs.filter((doc) => doc.kind === 'autre' && isCurrent(doc))
    if (!others.length) return { light: null, count: 0, lead: null }
    const order: Light[] = ['jaune', 'gris', 'vert']
    const sorted = [...others].sort((a, b) => order.indexOf(documentLight(a)) - order.indexOf(documentLight(b)))
    return { light: documentLight(sorted[0]), count: others.length, lead: sorted[0] }
  }

  const rows = useMemo(() => {
    return sales
      .filter((sale) => docsRequired(sale) && !sale.draft)
      .map((sale) => {
        const docs = bySale.get(sale.id) ?? []
        // Véhicule de moins de 4 ans : la colonne « CT » n'est pas exigée (feu absent). Vente déclarée sans CT avec justification : feu vert.
        const kinds = requiredKinds(sale)
        const lights = REQUIRED_KINDS.map((kind) => (kinds.includes(kind) ? kindLight(sale, docs, kind) : null))
        const others = othersLight(docs)
        const attention = lights.some((light) => light === 'jaune' || light === 'rouge') || others.light === 'jaune'
        return { sale, docs, lights, others, attention }
      })
      .filter((row) => filter === 'tous' || row.attention)
      .sort((a, b) => b.sale.sold_at.localeCompare(a.sale.sold_at) || b.sale.created_at.localeCompare(a.sale.created_at))
  }, [sales, bySale, filter])

  const toReview = documents.filter(needsReview).length
  const redeposits = documents.filter((doc) => redeposited(doc) && !doc.reviewed_at).length
  const incomplete = sales.filter((sale) => docsRequired(sale) && !sale.draft && requiredKinds(sale).some((kind) => !documentOfKind(bySale.get(sale.id), kind))).length
  const online = workerSeenAt ? Date.now() - new Date(workerSeenAt).getTime() < 3 * 60 * 1000 : false

  function replaceDoc(doc: AgencySaleDocument) {
    setDocuments((list) => list.map((item) => (item.id === doc.id ? doc : item)))
    setPreview((current) => (current?.id === doc.id ? doc : current))
  }

  async function update(doc: AgencySaleDocument, values: Partial<AgencySaleDocument>) {
    setError(null)
    const { data, error: dbError } = await createBrowserSupabase().from('agency_sale_documents').update(values).eq('id', doc.id).select('*').single()
    if (dbError || !data) return setError(describeError(dbError ?? 'la base n\'a rien modifié'))
    replaceDoc(data as AgencySaleDocument)
  }

  const review = (doc: AgencySaleDocument) => {
    const note = window.prompt('Marquer comme contrôlé. Une note (facultatif) :', '')
    if (note === null) return
    void update(doc, { reviewed_at: new Date().toISOString(), reviewed_by: user.id, review_note: note.trim() || null })
  }
  const reopen = (doc: AgencySaleDocument) => void update(doc, { reviewed_at: null, reviewed_by: null, review_note: null })
  const recheck = (doc: AgencySaleDocument) => void update(doc, { check_status: 'en_attente', check_error: null, reviewed_at: null, reviewed_by: null, review_note: null })
  /** Explique à l'agent pourquoi il lit mal la pièce, et la lui renvoie : mieux que « Contrôlé » pour dire « c'est bon ». */
  const recheckWithHint = (doc: AgencySaleDocument, hint: string) =>
    update(doc, { check_hint: hint.trim() || null, check_status: 'en_attente', check_error: null, reviewed_at: null, reviewed_by: null, review_note: null })

  async function remove(doc: AgencySaleDocument) {
    if (!window.confirm(`Retirer la pièce « ${doc.filename} » ?`)) return
    setError(null)
    try {
      const archived = await deleteDocument(doc.id)
      setDocuments((list) => (archived ? list.map((item) => (item.id === doc.id ? archived : item)) : list.filter((item) => item.id !== doc.id)))
      setPreview(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Suppression impossible.')
    }
  }

  async function upload(sale: AgencySale, kind: DocumentKind, files: File[]) {
    setBusy(true)
    setError(null)
    try {
      const { document, replaced } = await uploadDocument(sale.id, kind, files)
      const archived = new Map(replaced.map((item) => [item.id, item]))
      setDocuments((list) => [document, ...list.filter((item) => item.id !== document.id).map((item) => archived.get(item.id) ?? item)])
      setSlot(null)
      setPreview(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Dépôt impossible.')
    } finally {
      setBusy(false)
    }
  }

  const closePreview = useCallback(() => setPreview(null), [])
  const previewSale = preview ? saleById.get(preview.sale_id) ?? null : null
  const previewHistory = preview ? documentHistory(documents, preview.sale_id, preview.kind).filter((item) => item.id !== preview.id) : []
  const previewCurrent = preview && !isCurrent(preview) ? documentOfKind(bySale.get(preview.sale_id), preview.kind) : null
  const uploaderName = (doc: AgencySaleDocument) => (doc.uploaded_by ? userById.get(doc.uploaded_by)?.first_name ?? '' : '')

  return (
    <div className="space-y-6">
      <ErrorBanner message={error} onClose={() => setError(null)} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Contrôles des dossiers</h1>
          <p className="text-sm text-muted">
            {toReview > 0 ? `${toReview} pièce${toReview > 1 ? 's' : ''} à contrôler` : 'Aucune pièce à contrôler'}
            {redeposits > 0 && ` · ${redeposits} pièce${redeposits > 1 ? 's' : ''} déposée${redeposits > 1 ? 's' : ''} plusieurs fois`}
            {incomplete > 0 && ` · ${incomplete} dossier${incomplete > 1 ? 's' : ''} incomplet${incomplete > 1 ? 's' : ''}`}.{' '}
            <span className={`inline-flex items-center gap-1.5 ${online ? 'text-emerald-700' : 'text-muted'}`}>
              <span className={`inline-block h-2 w-2 rounded-full ${online ? 'bg-emerald-500' : 'bg-line'}`} />
              Agent du Mac {online ? 'connecté' : workerSeenAt ? `hors ligne (vu le ${formatDay(workerSeenAt)})` : 'jamais connecté'}
            </span>
          </p>
        </div>
        <div className="inline-flex overflow-hidden rounded-full border border-line bg-white text-sm">
          {(['a_controler', 'tous'] as const).map((key) => (
            <button key={key} type="button" onClick={() => setFilter(key)} className={`px-4 py-2 transition-colors ${filter === key ? 'bg-ink text-white' : 'text-graphite hover:bg-paper'}`}>
              {key === 'a_controler' ? 'À contrôler' : 'Tous les dossiers'}
            </button>
          ))}
        </div>
      </div>

      <section className={cardCls}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5">
            <LightDot light="vert" size="sm" /> conforme à la saisie (ou contrôlé)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <LightDot light="jaune" size="sm" /> écart, doute ou illisible : à vérifier
          </span>
          <span className="inline-flex items-center gap-1.5">
            <LightDot light="rouge" size="sm" /> pièce manquante
          </span>
          <span className="inline-flex items-center gap-1.5">
            <LightDot light="gris" size="sm" /> en attente de l&apos;agent
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-900">×2</span> déposée plusieurs fois (historique dans l&apos;aperçu)
          </span>
        </div>
        {rows.length === 0 ? (
          <p className="mt-4 text-sm text-muted">{filter === 'tous' ? 'Aucune vente depuis novembre 2026.' : 'Rien à contrôler : tous les dossiers sont complets et conformes.'}</p>
        ) : (
          <div className="-mx-5 mt-3 overflow-x-auto px-5">
            <table className="w-full min-w-[900px] text-sm">
              <thead>
                <tr className="border-b border-line">
                  <th className={thCls}>Date de vente</th>
                  <th className={thCls}>Marque et modèle</th>
                  <th className={thCls}>Immatriculation</th>
                  <th className={thCls}>Commercial</th>
                  {REQUIRED_KINDS.map((kind) => (
                    <th key={kind} className={`${thCls} text-center`} title={DOCUMENT_KIND_LABEL[kind]}>
                      {DOCUMENT_KIND_SHORT[kind]}
                    </th>
                  ))}
                  <th className={`${thCls} text-center`} title="Autres pièces (facture, bon de commande…)">
                    Autres
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ sale, docs, lights, others }) => {
                  const seller = userById.get(sale.seller_id)
                  return (
                    <tr key={sale.id} className="border-b border-line/70 last:border-0">
                      <td className={`${tdCls} whitespace-nowrap`}>{formatDay(sale.sold_at)}</td>
                      <td className={`${tdCls} font-medium`}>{sale.vehicle}</td>
                      <td className={`${tdCls} whitespace-nowrap`}>{sale.plate ?? '—'}</td>
                      <td className={`${tdCls} whitespace-nowrap`}>{seller ? seller.first_name : '—'}</td>
                      {REQUIRED_KINDS.map((kind, index) => {
                        const doc = documentOfKind(docs, kind)
                        const light = lights[index]
                        if (!light && !doc) {
                          return (
                            <td key={kind} className={`${tdCls} text-center`}>
                              <span className="text-xs text-muted" title="Véhicule de moins de 4 ans : pas de contrôle technique">—</span>
                            </td>
                          )
                        }
                        if (!doc && kind === 'controle_technique' && ctWaived(sale)) {
                          return (
                            <td key={kind} className={`${tdCls} text-center`}>
                              <button
                                type="button"
                                onClick={canEdit ? () => setSlot({ sale, kind }) : undefined}
                                className="inline-flex items-center gap-1 rounded-full p-1 hover:bg-paper"
                                title={`Vente sans contrôle technique · justification du commercial : ${sale.no_ct_reason}`}
                              >
                                <LightDot light="vert" title={`Vente sans CT : ${sale.no_ct_reason}`} />
                                <span className="text-[10px] font-semibold text-emerald-800">sans CT</span>
                              </button>
                            </td>
                          )
                        }
                        return (
                          <td key={kind} className={`${tdCls} text-center`}>
                            <button
                              type="button"
                              onClick={() => (doc ? setPreview(doc) : canEdit ? setSlot({ sale, kind }) : undefined)}
                              className="inline-flex items-center gap-1 rounded-full p-1 hover:bg-paper"
                              title={`${DOCUMENT_KIND_LABEL[kind]} · ${doc ? `${doc.version > 1 ? `déposée ${doc.version} fois · ` : ''}${doc.check_result?.summary ?? doc.check_error ?? ''}` : canEdit ? 'manquante, cliquer pour déposer' : 'manquante'}`}
                            >
                              <LightDot light={light ?? documentLight(doc)} />
                              {doc && doc.version > 1 && <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-900">×{doc.version}</span>}
                            </button>
                          </td>
                        )
                      })}
                      <td className={`${tdCls} text-center`}>
                        {others.light && others.lead ? (
                          <button type="button" onClick={() => setPreview(others.lead)} className="inline-flex items-center gap-1 rounded-full p-1 hover:bg-paper" title={`${others.count} autre${others.count > 1 ? 's' : ''} pièce${others.count > 1 ? 's' : ''}`}>
                            <LightDot light={others.light} />
                            {others.count > 1 && <span className="text-xs text-muted">{others.count}</span>}
                          </button>
                        ) : (
                          <span className="text-xs text-muted">—</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {slot && (
        <Modal title={DOCUMENT_KIND_LABEL[slot.kind]} subtitle={`${slot.sale.vehicle}${slot.sale.plate ? ` · ${slot.sale.plate}` : ''} · vente du ${formatDay(slot.sale.sold_at)}`} onClose={() => setSlot(null)} width="max-w-xl">
          <DocumentSlot kind={slot.kind} doc={null} busy={busy} onFiles={(files) => void upload(slot.sale, slot.kind, files)} />
          {busy && <p className="mt-2 text-xs text-muted">Conversion et envoi en cours…</p>}
        </Modal>
      )}

      {preview && (
        <DocumentPreview
          doc={preview}
          sale={previewSale}
          subtitle={previewSale ? `${previewSale.vehicle}${previewSale.plate ? ` · ${previewSale.plate}` : ''} · ${userById.get(previewSale.seller_id)?.first_name ?? ''} · vente du ${formatDay(previewSale.sold_at)}` : undefined}
          onClose={closePreview}
          history={previewHistory}
          current={previewCurrent}
          uploaderName={uploaderName}
          onOpen={setPreview}
          actions={
            canEdit ? (
            <>
              {!preview.reviewed_at && preview.check_status !== 'en_attente' && preview.check_status !== 'en_cours' && (
                <button type="button" onClick={() => review(preview)} className={primaryBtn}>
                  Contrôlé
                </button>
              )}
              {preview.reviewed_at && (
                <button type="button" onClick={() => reopen(preview)} className={ghostBtn}>
                  Rouvrir
                </button>
              )}
              {preview.check_status !== 'en_attente' && preview.check_status !== 'en_cours' && !preview.check_hint && (
                <button type="button" onClick={() => recheck(preview)} className={ghostBtn} title="Renvoyer la pièce à l'agent, sans précision">
                  Revérifier
                </button>
              )}
              {previewSale && (
                <button type="button" disabled={busy} onClick={() => replacePicker.current?.click()} className={ghostBtn}>
                  {busy ? 'Envoi…' : 'Remplacer'}
                </button>
              )}
              <button type="button" onClick={() => void remove(preview)} className={`${linkBtn} text-red-600`}>
                Retirer
              </button>
              <input
                ref={replacePicker}
                type="file"
                accept="application/pdf,.pdf,image/*"
                multiple
                className="hidden"
                onChange={(event) => {
                  const files = event.target.files ? [...event.target.files] : []
                  event.target.value = ''
                  if (files.length && previewSale) void upload(previewSale, preview.kind, files)
                }}
              />
            </>
            ) : undefined
          }
        >
          {canEdit && <HintForm key={preview.id} doc={preview} onSend={(hint) => void recheckWithHint(preview, hint)} />}
        </DocumentPreview>
      )}
    </div>
  )
}

/**
 * Précision pour l'agent : quand il lit mal une pièce, l'admin explique
 * pourquoi (« le total du bon inclut la garantie », « la date est en haut à
 * droite ») et la pièce repart en vérification avec cette consigne, qui reste
 * attachée à la pièce pour les contrôles suivants.
 */
function HintForm({ doc, onSend }: { doc: AgencySaleDocument; onSend: (hint: string) => void }) {
  const [hint, setHint] = useState(doc.check_hint ?? '')
  const busy = doc.check_status === 'en_attente' || doc.check_status === 'en_cours'
  const changed = hint.trim() !== (doc.check_hint ?? '')
  return (
    <div className="rounded-xl border border-dashed border-line bg-paper/60 px-3 py-2.5">
      <label htmlFor="check-hint" className="block text-xs font-medium text-graphite">
        Précision pour l&apos;agent
      </label>
      <p className="mt-0.5 text-xs text-muted">Si l&apos;agent se trompe ou a manqué quelque chose, dites-le lui plutôt que de marquer « Contrôlé » : il relit la pièce avec cette consigne, la garde pour les prochains contrôles, et signale un écart si vous lui indiquez un manque.</p>
      <textarea
        id="check-hint"
        rows={3}
        value={hint}
        onChange={(event) => setHint(event.target.value)}
        placeholder="Ex. : le montant TTC du bon inclut la garantie ; la date est celle écrite en haut à droite ; l'acheteur figure page 2."
        className={`${fieldCls} mt-1.5 text-sm`}
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted">{busy ? 'Vérification en cours sur le Mac de l\u2019agence : vous pouvez fermer cette fenêtre, le résultat s\u2019affichera ici (une minute environ).' : doc.check_hint && !changed ? 'Précision enregistrée sur cette pièce.' : ''}</span>
        <button type="button" disabled={busy || !hint.trim()} onClick={() => onSend(hint)} className={primaryBtn}>
          {doc.check_hint ? 'Revérifier avec cette précision' : 'Envoyer et revérifier'}
        </button>
      </div>
    </div>
  )
}
