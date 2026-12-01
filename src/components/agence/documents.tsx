'use client'

import { useRef, useState } from 'react'
import { type AgencySaleDocument, CHECK_STATUS_LABEL } from '@/lib/agency'
import { CheckChip, IconPaperclip, Modal, linkBtn } from './ui'

export const DOCUMENT_URL = '/api/agence/documents'

export function documentUrl(id: string): string {
  return `${DOCUMENT_URL}?id=${id}`
}

export async function uploadDocument(saleId: string, file: File): Promise<AgencySaleDocument> {
  const form = new FormData()
  form.set('saleId', saleId)
  form.set('file', file)
  const response = await fetch(DOCUMENT_URL, { method: 'POST', body: form })
  const json = (await response.json().catch(() => ({}))) as { error?: string; document?: AgencySaleDocument }
  if (!response.ok || !json.document) throw new Error(json.error ?? `Dépôt refusé (${response.status})`)
  return json.document
}

export async function deleteDocument(id: string): Promise<void> {
  const response = await fetch(documentUrl(id), { method: 'DELETE' })
  if (!response.ok) {
    const json = (await response.json().catch(() => ({}))) as { error?: string }
    throw new Error(json.error ?? `Suppression refusée (${response.status})`)
  }
}

export function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} Mo` : `${Math.max(1, Math.round(bytes / 1024))} Ko`
}

/** Zone de dépôt : glisser un PDF ou cliquer pour choisir. */
export function DropZone({ onFiles, disabled = false, compact = false }: { onFiles: (files: File[]) => void; disabled?: boolean; compact?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [rejected, setRejected] = useState<string | null>(null)

  function accept(list: FileList | null) {
    if (!list) return
    const files = [...list]
    const pdfs = files.filter((file) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name))
    setRejected(pdfs.length < files.length ? 'Seuls les PDF sont acceptés.' : null)
    if (pdfs.length) onFiles(pdfs)
  }

  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        aria-disabled={disabled}
        onClick={() => !disabled && input.current?.click()}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') input.current?.click()
        }}
        onDragOver={(event) => {
          event.preventDefault()
          if (!disabled) setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault()
          setOver(false)
          if (!disabled) accept(event.dataTransfer.files)
        }}
        className={`flex cursor-pointer items-center justify-center gap-3 rounded-2xl border-2 border-dashed text-sm transition-colors ${
          compact ? 'px-4 py-3' : 'px-4 py-6'
        } ${over ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-paper/60 text-graphite hover:border-ink'} ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
      >
        <IconPaperclip className="h-5 w-5 shrink-0" />
        <span>
          <span className="font-medium">Glissez la facture ou le bon de commande (PDF)</span>
          <span className="block text-xs text-muted">ou cliquez pour choisir · 20 Mo max · l&apos;agent vérifie les montants saisis</span>
        </span>
        <input ref={input} type="file" accept="application/pdf,.pdf" multiple className="hidden" onChange={(event) => accept(event.target.files)} />
      </div>
      {rejected && <p className="mt-1.5 text-xs text-red-700">{rejected}</p>}
    </div>
  )
}

/** Liste des pièces d'une vente, avec aperçu et retrait. */
export function DocumentList({
  documents,
  pending = [],
  onRemove,
  onRemovePending,
  onPreview,
}: {
  documents: AgencySaleDocument[]
  /** Fichiers choisis mais pas encore envoyés (vente pas encore enregistrée). */
  pending?: File[]
  onRemove?: (doc: AgencySaleDocument) => void
  onRemovePending?: (index: number) => void
  onPreview: (doc: AgencySaleDocument) => void
}) {
  if (!documents.length && !pending.length) return null
  return (
    <ul className="mt-3 divide-y divide-line/70 rounded-xl border border-line">
      {documents.map((doc) => (
        <li key={doc.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
          <IconPaperclip className="h-4 w-4 shrink-0 text-muted" />
          <button type="button" onClick={() => onPreview(doc)} className="min-w-0 flex-1 truncate text-left font-medium hover:underline" title="Aperçu">
            {doc.filename}
          </button>
          <span className="text-xs text-muted">{formatSize(doc.size_bytes)}</span>
          <CheckChip status={doc.check_status} reviewed={Boolean(doc.reviewed_at)} />
          {onRemove && (
            <button type="button" onClick={() => onRemove(doc)} className="text-xs text-red-600 underline-offset-2 hover:underline">
              Retirer
            </button>
          )}
          {doc.check_result?.summary && doc.check_status !== 'conforme' && <p className="w-full pl-7 text-xs text-graphite">{doc.check_result.summary}</p>}
        </li>
      ))}
      {pending.map((file, index) => (
        <li key={`${file.name}-${index}`} className="flex items-center gap-3 px-3 py-2 text-sm">
          <IconPaperclip className="h-4 w-4 shrink-0 text-muted" />
          <span className="min-w-0 flex-1 truncate">{file.name}</span>
          <span className="text-xs text-muted">{formatSize(file.size)}</span>
          <span className="rounded-full bg-paper px-2 py-0.5 text-xs text-muted">Envoyé à l&apos;enregistrement</span>
          {onRemovePending && (
            <button type="button" onClick={() => onRemovePending(index)} className="text-xs text-red-600 underline-offset-2 hover:underline">
              Retirer
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

/** Aperçu du PDF dans une fenêtre, avec le verdict de l'agent à côté. */
export function DocumentPreview({ doc, subtitle, onClose }: { doc: AgencySaleDocument; subtitle?: string; onClose: () => void }) {
  const result = doc.check_result
  return (
    <Modal title={doc.filename} subtitle={subtitle ?? CHECK_STATUS_LABEL[doc.check_status]} onClose={onClose} width="max-w-6xl">
      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <iframe src={documentUrl(doc.id)} title={doc.filename} className="h-[70vh] w-full rounded-xl border border-line bg-paper" />
        <aside className="space-y-4 text-sm">
          <div className="flex items-center justify-between">
            <CheckChip status={doc.check_status} reviewed={Boolean(doc.reviewed_at)} full />
            <a href={documentUrl(doc.id)} target="_blank" rel="noreferrer" className={linkBtn}>
              Ouvrir dans un onglet
            </a>
          </div>
          {doc.check_error && <p className="rounded-xl bg-red-50 px-3 py-2 text-red-800">{doc.check_error}</p>}
          {result && (
            <>
              <p className="text-graphite">{result.summary}</p>
              <p className="text-xs text-muted">Document lu comme : {result.documentType || 'non précisé'}</p>
              <CheckTable checks={result.checks} />
              {result.extracted.lines.length > 0 && (
                <details className="text-xs text-graphite">
                  <summary className="cursor-pointer font-medium">Lignes relevées dans le document</summary>
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
                    {result.extracted.lines.map((line, index) => (
                      <li key={index}>{line}</li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
          {doc.review_note && (
            <p className="rounded-xl bg-paper px-3 py-2 text-xs text-graphite">
              <span className="font-medium">Note du contrôle : </span>
              {doc.review_note}
            </p>
          )}
        </aside>
      </div>
    </Modal>
  )
}

/** Tableau champ par champ : saisi ↔ lu dans le document. */
export function CheckTable({ checks }: { checks: AgencySaleDocument['check_result'] extends infer R ? (R extends { checks: infer C } ? C : never) : never }) {
  if (!checks?.length) return null
  const tone = { ok: 'text-emerald-700', ecart: 'text-amber-800', absent: 'text-muted' }
  const mark = { ok: '✓', ecart: '≠', absent: '—' }
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="border-b border-line text-left text-muted">
          <th className="py-1 pr-2 font-medium">Champ</th>
          <th className="py-1 pr-2 font-medium">Saisi</th>
          <th className="py-1 pr-2 font-medium">Document</th>
          <th className="py-1 font-medium" />
        </tr>
      </thead>
      <tbody>
        {checks.map((check) => (
          <tr key={check.field} className="border-b border-line/60 last:border-0 align-top">
            <td className="py-1.5 pr-2 font-medium">{check.label}</td>
            <td className="py-1.5 pr-2 tabular-nums">{check.entered || '—'}</td>
            <td className="py-1.5 pr-2 tabular-nums">
              {check.found ?? <span className="text-muted">non trouvé</span>}
              {check.note && <span className="block text-muted">{check.note}</span>}
            </td>
            <td className={`py-1.5 text-right font-semibold ${tone[check.status]}`}>{mark[check.status]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
