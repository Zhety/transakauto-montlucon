'use client'

import { type ReactNode, useEffect, useRef, useState } from 'react'
import {
  type AgencySale,
  type AgencySaleDocument,
  type DocumentKind,
  type Light,
  CHECK_STATUS_LABEL,
  DOCUMENT_KIND_LABEL,
  LIGHT_LABEL,
  REQUIRED_KINDS,
  type RequiredKind,
  requiredKinds,
  documentHistory,
  documentLight,
  documentOfKind,
  formatDay,
  kindLight,
  missingKinds,
} from '@/lib/agency'
import { createBrowserSupabase } from '@/lib/supabase'
import { CheckChip, IconPaperclip, Modal, linkBtn } from './ui'

export const DOCUMENT_URL = '/api/agence/documents'
const BUCKET = 'agency-docs'
/** Côté le plus long d'une photo après réduction (pixels). */
const PHOTO_MAX_SIDE = 2200
const ACCEPT = 'application/pdf,.pdf,image/*'

export function documentUrl(id: string): string {
  return `${DOCUMENT_URL}?id=${id}`
}

/** Fichiers choisis pour un type de pièce, en attendant l'enregistrement de la vente. */
export interface PendingDocument {
  kind: DocumentKind
  files: File[]
}

// --- Conversion en PDF -------------------------------------------------------

function isPdf(file: File): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
}

/** Photo → JPEG réduit, orientation EXIF appliquée par le navigateur. */
async function photoToJpeg(file: File): Promise<{ bytes: ArrayBuffer; width: number; height: number }> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode().catch(() => {
      throw new Error(`Image « ${file.name} » illisible par ce navigateur : prenez une photo JPEG ou un PDF.`)
    })
    const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight))
    const width = Math.max(1, Math.round(image.naturalWidth * scale))
    const height = Math.max(1, Math.round(image.naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Conversion impossible dans ce navigateur.')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, width, height)
    context.drawImage(image, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    if (!blob) throw new Error('Conversion de la photo impossible.')
    return { bytes: await blob.arrayBuffer(), width, height }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Un seul PDF à partir de photos et/ou de PDF : chaque photo devient une page,
 * les PDF sont ajoutés tels quels. Un PDF seul part sans être réécrit.
 */
export async function buildPdf(files: File[]): Promise<Blob> {
  if (files.length === 1 && isPdf(files[0])) return files[0]
  const { PDFDocument } = await import('pdf-lib')
  const output = await PDFDocument.create()
  for (const file of files) {
    if (isPdf(file)) {
      const source = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true })
      const pages = await output.copyPages(source, source.getPageIndices())
      for (const page of pages) output.addPage(page)
    } else {
      const { bytes, width, height } = await photoToJpeg(file)
      const image = await output.embedJpg(bytes)
      // Page à la taille de la photo, grand côté = hauteur A4 (842 pt).
      const scale = 842 / Math.max(width, height)
      const page = output.addPage([width * scale, height * scale])
      page.drawImage(image, { x: 0, y: 0, width: width * scale, height: height * scale })
    }
  }
  const bytes = await output.save()
  return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: 'application/pdf' })
}

// --- Dépôt -------------------------------------------------------------------

async function call<T>(action: string, body: unknown): Promise<T> {
  const response = await fetch(`${DOCUMENT_URL}?action=${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const json = (await response.json().catch(() => ({}))) as T & { error?: string }
  if (!response.ok) throw new Error(json.error ?? `Dépôt refusé (${response.status})`)
  return json
}

/** Résultat d'un dépôt : la nouvelle pièce, et les versions du même type passées en historique. */
export interface UploadResult {
  document: AgencySaleDocument
  replaced: AgencySaleDocument[]
}

/** Convertit, envoie au stockage, enregistre. La pièce du même type passe en historique. */
export async function uploadDocument(saleId: string, kind: DocumentKind, files: File[]): Promise<UploadResult> {
  if (!files.length) throw new Error('Aucun fichier.')
  const pdf = await buildPdf(files)
  const prepared = await call<{ path: string; token: string }>('prepare', { saleId, kind, size: pdf.size })
  const { error } = await createBrowserSupabase().storage.from(BUCKET).uploadToSignedUrl(prepared.path, prepared.token, pdf, { contentType: 'application/pdf' })
  if (error) throw new Error(`Envoi au stockage refusé : ${error.message}`)
  const result = await call<{ document: AgencySaleDocument; replaced?: AgencySaleDocument[] }>('commit', { saleId, kind, path: prepared.path, original: files[0].name })
  return { document: result.document, replaced: result.replaced ?? [] }
}

/** Retire une pièce. Une pièce typée reste en historique : la ligne mise à jour est renvoyée ; null si vraiment supprimée. */
export async function deleteDocument(id: string): Promise<AgencySaleDocument | null> {
  const response = await fetch(documentUrl(id), { method: 'DELETE' })
  const json = (await response.json().catch(() => ({}))) as { error?: string; document?: AgencySaleDocument | null }
  if (!response.ok) throw new Error(json.error ?? `Suppression refusée (${response.status})`)
  return json.document ?? null
}

/**
 * Tant qu'une pièce attend l'agent du Mac, recharge la liste toutes les 15 s
 * (lecture soumise à RLS : chacun ne voit que ses pièces) pour que les feux
 * passent au vert sans recharger la page.
 */
export function useLiveDocuments(documents: AgencySaleDocument[], replace: (list: AgencySaleDocument[]) => void) {
  const waiting = documents.some((doc) => doc.check_status === 'en_attente' || doc.check_status === 'en_cours')
  useEffect(() => {
    if (!waiting) return
    let cancelled = false
    const tick = async () => {
      const { data } = await createBrowserSupabase().from('agency_sale_documents').select('*').order('created_at', { ascending: false })
      if (!cancelled && data) replace(data as AgencySaleDocument[])
    }
    const timer = setInterval(() => void tick(), 15_000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [waiting, replace])
}

export function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} Mo` : `${Math.max(1, Math.round(bytes / 1024))} Ko`
}

// --- Feux ----------------------------------------------------------------------

const LIGHT_DOT: Record<Light, string> = {
  vert: 'bg-emerald-500',
  jaune: 'bg-amber-400',
  rouge: 'bg-red-500',
  gris: 'bg-line',
}

/** Pastille ronde verte / jaune / rouge / grise. */
export function LightDot({ light, title, size = 'md' }: { light: Light; title?: string; size?: 'sm' | 'md' }) {
  return <span aria-label={title ?? LIGHT_LABEL[light]} title={title ?? LIGHT_LABEL[light]} className={`inline-block shrink-0 rounded-full ${size === 'sm' ? 'h-2.5 w-2.5' : 'h-3.5 w-3.5'} ${LIGHT_DOT[light]}`} />
}

/** Les feux d'un dossier (une pièce exigée = un feu), cliquables. */
export function DossierDots({ sale, documents, onPick }: { sale: Pick<AgencySale, 'warranty_extension' | 'warranty_cost' | 'sold_at' | 'first_registration' | 'no_ct' | 'no_ct_reason' | 'no_warranty'>; documents: AgencySaleDocument[] | undefined; onPick?: (kind: DocumentKind, doc: AgencySaleDocument | null) => void }) {
  const kinds = requiredKinds(sale)
  const missing = missingKinds(sale, documents).length
  return (
    <span className="inline-flex items-center gap-1.5" title={missing ? `${kinds.length - missing}/${kinds.length} pièces` : 'Dossier complet'}>
      {kinds.map((kind) => {
        const doc = documentOfKind(documents, kind)
        const light = kindLight(sale, documents, kind)
        const title = !doc && kind === 'controle_technique' && light === 'vert' ? `Contrôle technique · vente sans CT : ${sale.no_ct_reason}` : `${DOCUMENT_KIND_LABEL[kind]} · ${LIGHT_LABEL[light]}`
        return onPick ? (
          <button key={kind} type="button" onClick={() => onPick(kind, doc)} className="rounded-full p-0.5 hover:bg-paper" title={title}>
            <LightDot light={light} title={title} size="sm" />
          </button>
        ) : (
          <LightDot key={kind} light={light} title={title} size="sm" />
        )
      })}
      <span className="ml-0.5 text-xs tabular-nums text-muted">{kinds.length - missing}/{kinds.length}</span>
    </span>
  )
}

// --- Emplacements ----------------------------------------------------------------

function pickFiles(list: FileList | null): File[] {
  return list ? [...list].filter((file) => isPdf(file) || file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) : []
}

/**
 * Un emplacement de pièce : état, fichier déposé, boutons Importer (PDF ou
 * photos) et Photo (appareil du téléphone). Plusieurs photos = un PDF de
 * plusieurs pages. Glisser-déposer accepté.
 */
export function DocumentSlot({
  kind,
  doc,
  history = [],
  pending,
  busy = false,
  onFiles,
  onRemove,
  onRemovePending,
  onPreview,
}: {
  kind: DocumentKind
  doc: AgencySaleDocument | null
  /** Versions précédentes (remplacées ou retirées), consultables depuis l'aperçu. */
  history?: AgencySaleDocument[]
  pending?: File[]
  busy?: boolean
  onFiles: (files: File[]) => void
  onRemove?: () => void
  onRemovePending?: () => void
  onPreview?: (doc: AgencySaleDocument) => void
}) {
  const picker = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const light: Light = doc ? documentLight(doc) : pending?.length ? 'gris' : 'rouge'

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault()
        if (!busy) setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault()
        setOver(false)
        const files = pickFiles(event.dataTransfer.files)
        if (!busy && files.length) onFiles(files)
      }}
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2.5 text-sm transition-colors ${over ? 'border-accent bg-accent-soft' : 'border-line bg-white'}`}
    >
      <LightDot light={light} />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{DOCUMENT_KIND_LABEL[kind]}</p>
        {doc ? (
          <button type="button" onClick={() => onPreview?.(doc)} className="block max-w-full truncate text-left text-xs text-graphite underline-offset-2 hover:underline" title="Aperçu">
            {doc.filename} · {formatSize(doc.size_bytes)}
            {doc.version > 1 && <span className="text-amber-800"> · {doc.version}ᵉ dépôt</span>}
          </button>
        ) : pending?.length ? (
          <p className="truncate text-xs text-muted">
            {pending.length === 1 ? pending[0].name : `${pending.length} fichiers`} · envoyé à l&apos;enregistrement
          </p>
        ) : (
          <p className="text-xs text-muted">Manquant · PDF ou photo, glissez ici</p>
        )}
        {history.length > 0 && onPreview && (
          <button type="button" onClick={() => onPreview(history[0])} className="text-xs text-amber-800 underline-offset-2 hover:underline" title="Ouvrir la dernière version précédente">
            {history.length} version{history.length > 1 ? 's' : ''} précédente{history.length > 1 ? 's' : ''} · voir
          </button>
        )}
      </div>
      {doc && <CheckChip status={doc.check_status} reviewed={Boolean(doc.reviewed_at)} />}
      <div className="flex items-center gap-1.5">
        <button type="button" disabled={busy} onClick={() => picker.current?.click()} className={linkBtn} title="PDF ou photos (plusieurs = plusieurs pages)">
          {doc || pending?.length ? 'Remplacer' : 'Importer'}
        </button>
        <button type="button" disabled={busy} onClick={() => camera.current?.click()} className={`${linkBtn} lg:hidden`} title="Prendre en photo">
          Photo
        </button>
        {doc && onRemove && (
          <button type="button" disabled={busy} onClick={onRemove} className="text-xs text-red-600 underline-offset-2 hover:underline">
            Retirer
          </button>
        )}
        {!doc && pending?.length && onRemovePending ? (
          <button type="button" onClick={onRemovePending} className="text-xs text-red-600 underline-offset-2 hover:underline">
            Retirer
          </button>
        ) : null}
      </div>
      <input
        ref={picker}
        type="file"
        accept={ACCEPT}
        multiple
        className="hidden"
        onChange={(event) => {
          const files = pickFiles(event.target.files)
          event.target.value = ''
          if (files.length) onFiles(files)
        }}
      />
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(event) => {
          const files = pickFiles(event.target.files)
          event.target.value = ''
          if (files.length) onFiles(files)
        }}
      />
      {doc?.check_result?.summary && light === 'jaune' && <p className="w-full pl-6 text-xs text-graphite">{doc.check_result.summary}</p>}
      {doc?.check_error && <p className="w-full pl-6 text-xs text-red-700">{doc.check_error}</p>}
    </div>
  )
}

/** Emplacement d'une pièce exigée que la vente dispense, avec la justification : feu vert, pas de dépôt. */
function WaivedSlot({ kind, reason }: { kind: RequiredKind; reason: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-emerald-200 bg-emerald-50/50 px-3 py-2.5 text-sm">
      <LightDot light="vert" title="Pièce non exigée, justifiée" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {DOCUMENT_KIND_LABEL[kind]} <span className="font-normal text-emerald-800">· vente sans CT</span>
        </p>
        <p className="text-xs text-graphite">Justification : {reason}</p>
      </div>
    </div>
  )
}

/** Les emplacements du dossier (les pièces exigées pour la vente), puis les autres pièces libres. */
export function DossierSlots({
  kinds,
  documents,
  pending = [],
  busy = false,
  waived,
  onFiles,
  onRemove,
  onRemovePending,
  onPreview,
}: {
  kinds: RequiredKind[]
  documents: AgencySaleDocument[]
  /** Pièces dispensées avec leur justification (contrôle technique d'une vente déclarée sans CT) : feu vert au lieu de l'emplacement de dépôt. */
  waived?: Partial<Record<RequiredKind, string>>
  pending?: PendingDocument[]
  busy?: boolean
  onFiles: (kind: DocumentKind, files: File[]) => void
  onRemove?: (doc: AgencySaleDocument) => void
  onRemovePending?: (kind: DocumentKind, index?: number) => void
  onPreview?: (doc: AgencySaleDocument) => void
}) {
  const others = documents.filter((doc) => doc.kind === 'autre')
  const saleId = documents[0]?.sale_id
  const pendingOthers = pending.filter((item) => item.kind === 'autre')
  const otherPicker = useRef<HTMLInputElement>(null)
  // Une pièce déposée alors qu'elle n'est plus exigée (garantie remise à zéro, vente antidatée) reste visible, pour pouvoir la retirer.
  const shown = REQUIRED_KINDS.filter((kind) => kinds.includes(kind) || documentOfKind(documents, kind))
  return (
    <div className="space-y-2">
      {shown.map((kind) =>
        waived?.[kind] && !documentOfKind(documents, kind) && !pending.some((item) => item.kind === kind) ? (
          <WaivedSlot key={kind} kind={kind} reason={waived[kind]!} />
        ) : (
        <DocumentSlot
          key={kind}
          kind={kind}
          doc={documentOfKind(documents, kind)}
          history={saleId ? documentHistory(documents, saleId, kind) : []}
          pending={pending.find((item) => item.kind === kind)?.files}
          busy={busy}
          onFiles={(files) => onFiles(kind, files)}
          onRemove={onRemove ? () => onRemove(documentOfKind(documents, kind)!) : undefined}
          onRemovePending={onRemovePending ? () => onRemovePending(kind) : undefined}
          onPreview={onPreview}
        />
        ),
      )}
      <div className="rounded-xl border border-dashed border-line px-3 py-2.5 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <IconPaperclip className="h-4 w-4 shrink-0 text-muted" />
          <p className="flex-1 font-medium">
            Autres pièces <span className="font-normal text-muted">(facture, bon de commande…)</span>
          </p>
          <button type="button" disabled={busy} onClick={() => otherPicker.current?.click()} className={linkBtn}>
            Ajouter
          </button>
          <input
            ref={otherPicker}
            type="file"
            accept={ACCEPT}
            multiple
            className="hidden"
            onChange={(event) => {
              const files = pickFiles(event.target.files)
              event.target.value = ''
              if (files.length) onFiles('autre', files)
            }}
          />
        </div>
        {(others.length > 0 || pendingOthers.length > 0) && (
          <ul className="mt-2 divide-y divide-line/70">
            {others.map((doc) => (
              <li key={doc.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                <LightDot light={documentLight(doc)} size="sm" />
                <button type="button" onClick={() => onPreview?.(doc)} className="min-w-0 flex-1 truncate text-left text-xs hover:underline" title="Aperçu">
                  {doc.filename} · {formatSize(doc.size_bytes)}
                </button>
                <CheckChip status={doc.check_status} reviewed={Boolean(doc.reviewed_at)} />
                {onRemove && (
                  <button type="button" disabled={busy} onClick={() => onRemove(doc)} className="text-xs text-red-600 underline-offset-2 hover:underline">
                    Retirer
                  </button>
                )}
              </li>
            ))}
            {pendingOthers.map((item, index) => (
              <li key={`pending-${index}`} className="flex items-center gap-3 py-1.5 text-xs">
                <LightDot light="gris" size="sm" />
                <span className="min-w-0 flex-1 truncate">{item.files.map((file) => file.name).join(', ')}</span>
                <span className="text-muted">envoyé à l&apos;enregistrement</span>
                {onRemovePending && (
                  <button type="button" onClick={() => onRemovePending('autre', index)} className="text-red-600 underline-offset-2 hover:underline">
                    Retirer
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

// --- Aperçu --------------------------------------------------------------------

/** Aperçu du PDF dans une fenêtre, avec le verdict de l'agent et, pour un admin, ses actions. */
export function DocumentPreview({
  doc,
  sale,
  subtitle,
  actions,
  children,
  history = [],
  current,
  uploaderName,
  onOpen,
  onClose,
}: {
  doc: AgencySaleDocument
  sale?: Pick<AgencySale, 'vehicle' | 'plate'> | null
  subtitle?: string
  actions?: ReactNode
  /** Bloc libre sous les actions (formulaire de précision pour l'agent, par exemple). */
  children?: ReactNode
  /** Versions précédentes de cette pièce (remplacées ou retirées), de la plus récente à la plus ancienne. */
  history?: AgencySaleDocument[]
  /** Pièce courante du même type, quand `doc` est une ancienne version. */
  current?: AgencySaleDocument | null
  /** Prénom du déposant d'une pièce, pour l'historique. */
  uploaderName?: (doc: AgencySaleDocument) => string
  /** Ouvre une autre version dans l'aperçu. */
  onOpen?: (doc: AgencySaleDocument) => void
  onClose: () => void
}) {
  const result = doc.check_result
  const title = doc.kind === 'autre' ? doc.filename : DOCUMENT_KIND_LABEL[doc.kind]
  const sub = subtitle ?? [sale?.vehicle, sale?.plate, CHECK_STATUS_LABEL[doc.check_status]].filter(Boolean).join(' · ')
  const archived = Boolean(doc.replaced_at)
  const deposits = history.length + 1
  const who = (item: AgencySaleDocument) => (uploaderName ? uploaderName(item) : '')
  // Comparaison côte à côte avec une version précédente, sans quitter l'aperçu.
  const [compareId, setCompareId] = useState<string | null>(null)
  const compare = compareId ? history.find((item) => item.id === compareId) ?? null : null
  const versionLabel = (item: AgencySaleDocument) =>
    `${item.version}ᵉ dépôt · ${formatDay(item.created_at)}${who(item) ? ` · ${who(item)}` : ''}${item.replaced_at ? ` · ${item.replaced_by ? 'remplacé' : 'retiré'} le ${formatDay(item.replaced_at)}` : ' · version actuelle'}`
  return (
    <Modal title={title} subtitle={sub} onClose={onClose} width={compare ? 'max-w-[1500px]' : 'max-w-6xl'}>
      <div className={`grid gap-5 ${compare ? 'lg:grid-cols-[1fr_300px]' : 'lg:grid-cols-[1fr_340px]'}`}>
        {compare ? (
          <div className="grid gap-3 md:grid-cols-2">
            <figure>
              <figcaption className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-900">{versionLabel(compare)}</span>
              </figcaption>
              <iframe src={documentUrl(compare.id)} title={compare.filename} className="h-[70vh] w-full rounded-xl border border-amber-300 bg-paper" />
            </figure>
            <figure>
              <figcaption className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-900">{versionLabel(doc)}</span>
                <button type="button" onClick={() => setCompareId(null)} className={linkBtn}>
                  Fermer la comparaison
                </button>
              </figcaption>
              <iframe src={documentUrl(doc.id)} title={doc.filename} className="h-[70vh] w-full rounded-xl border border-line bg-paper" />
            </figure>
          </div>
        ) : (
          <iframe src={documentUrl(doc.id)} title={doc.filename} className="h-[70vh] w-full rounded-xl border border-line bg-paper" />
        )}
        <aside className="space-y-4 text-sm">
          {archived && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <p className="font-medium">Ancienne version ({doc.version}ᵉ dépôt), {doc.replaced_by ? 'remplacée' : 'retirée'} le {formatDay(doc.replaced_at!)}.</p>
              {current && onOpen && (
                <button type="button" onClick={() => onOpen(current)} className="mt-1 underline underline-offset-2">
                  Voir la pièce actuelle ({current.version}ᵉ dépôt)
                </button>
              )}
            </div>
          )}
          {!archived && doc.version > 1 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <p className="font-medium">
                Pièce déposée {deposits} fois{who(doc) ? ` (dernier dépôt : ${who(doc)})` : ''}. Comparez avec les versions précédentes avant de marquer « Contrôlé ».
              </p>
              {history[0] && (
                <button type="button" onClick={() => setCompareId(compare ? null : history[0].id)} className="mt-1.5 rounded-full bg-amber-900 px-3 py-1 text-xs font-semibold text-white">
                  {compare ? 'Fermer la comparaison' : `Comparer avec le ${history[0].version}ᵉ dépôt`}
                </button>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CheckChip status={doc.check_status} reviewed={Boolean(doc.reviewed_at)} full />
            <a href={documentUrl(doc.id)} target="_blank" rel="noreferrer" className={linkBtn}>
              Ouvrir dans un onglet
            </a>
          </div>
          <p className="break-all text-xs text-muted">
            {doc.filename} · {formatSize(doc.size_bytes)} · déposée le {formatDay(doc.created_at)}
            {who(doc) ? ` par ${who(doc)}` : ''}
          </p>
          {!archived && actions && <div className="flex flex-wrap gap-2">{actions}</div>}
          {!archived && children}
          {history.length > 0 && (
            <div className="rounded-xl border border-line bg-paper/60 px-3 py-2.5">
              <p className="text-xs font-medium text-graphite">Historique des dépôts</p>
              <ul className="mt-1.5 divide-y divide-line/70 text-xs">
                {history.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 py-1.5">
                    <LightDot light={documentLight({ ...item, version: 1 })} size="sm" />
                    <span className="font-medium">{item.version}ᵉ dépôt</span>
                    <span className="text-muted">
                      le {formatDay(item.created_at)}
                      {who(item) ? ` par ${who(item)}` : ''} · {item.replaced_by ? 'remplacé' : 'retiré'} le {formatDay(item.replaced_at!)}
                    </span>
                    <span className="ml-auto flex items-center gap-2">
                      {!archived && (
                        <button type="button" onClick={() => setCompareId(compareId === item.id ? null : item.id)} className={`${linkBtn} ${compareId === item.id ? 'font-semibold' : ''}`}>
                          {compareId === item.id ? 'Comparé' : 'Comparer'}
                        </button>
                      )}
                      {onOpen && (
                        <button type="button" onClick={() => onOpen(item)} className={linkBtn}>
                          Voir
                        </button>
                      )}
                    </span>
                    {item.check_result?.summary && <span className="w-full pl-5 text-muted">{item.check_result.summary}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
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
          {doc.check_hint && !children && (
            <p className="rounded-xl bg-paper px-3 py-2 text-xs text-graphite">
              <span className="font-medium">Précision donnée à l&apos;agent : </span>
              {doc.check_hint}
            </p>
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
export function CheckTable({ checks }: { checks: NonNullable<AgencySaleDocument['check_result']>['checks'] }) {
  if (!checks?.length) return null
  const tone = { ok: 'text-emerald-700', ecart: 'text-amber-800', doute: 'text-amber-800', absent: 'text-muted' }
  const mark = { ok: '✓', ecart: '≠', doute: '?', absent: '—' }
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
