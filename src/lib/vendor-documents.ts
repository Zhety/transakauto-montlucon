/**
 * Documents de vente joints au mail du VENDEUR (demande d'avis) : le certificat
 * de cession et la carte grise barrée, et rien d'autre.
 *
 * Garde-fou : chaque pièce doit être la pièce courante de sa case, avoir été lue
 * par l'agent du Mac, reconnue par lui comme le bon document, porter
 * l'immatriculation de la vente et être au vert (conforme, ou contrôlée par un
 * administrateur). Le fichier doit être le PDF déposé, octet pour octet en
 * taille. Si l'une des deux pièces ne passe pas, aucune ne part.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { type AgencySale, type AgencySaleDocument, documentLight, documentOfKind } from './agency'

export type VendorDocumentKind = 'cession' | 'carte_grise'

/** Les deux seules pièces envoyées au vendeur, dans l'ordre des pièces jointes. */
export const VENDOR_DOCUMENT_KINDS: VendorDocumentKind[] = ['cession', 'carte_grise']

export const VENDOR_DOCUMENT_LABEL: Record<VendorDocumentKind, string> = {
  cession: 'Certificat de cession',
  carte_grise: 'Carte grise barrée',
}

/** Tel que le mail l'annonce. */
export const VENDOR_DOCUMENT_PHRASE: Record<VendorDocumentKind, string> = {
  cession: 'le certificat de cession',
  carte_grise: 'la carte grise barrée',
}

/** Poids total maximal des pièces jointes (le mail grossit d'un tiers à l'encodage). */
export const VENDOR_DOCUMENTS_MAX_BYTES = 12 * 1024 * 1024

const BUCKET = 'agency-docs'

const flat = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const plateKey = (value: string | null | undefined) => (value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')

/** Ce que l'agent dit avoir lu correspond-il au document attendu dans cette case ? */
export function recognizedAs(kind: VendorDocumentKind, documentType: string | null | undefined): boolean {
  const type = flat(documentType ?? '')
  if (!type) return false
  if (kind === 'cession') return /certificat de cession|cerfa\s*n?°?\s*15776/.test(type)
  return /(carte grise|certificat d'immatriculation|certificat d’immatriculation)/.test(type) && /barre/.test(type) && !notCrossed(type)
}

/** « non barrée », « pas barrée », « sans barre », « absence de barre »… dans ce que l'agent a écrit. */
function notCrossed(text: string): boolean {
  return /(non|pas|sans|ni|aucune)\s+(\S+\s+){0,2}barre|absence\s+de\s+(la\s+)?(barre|mention)|barre\w*\s+(absente|manquante)/.test(flat(text))
}

/** Pourquoi cette pièce ne peut pas partir au vendeur ; null si elle passe le garde-fou. */
export function vendorDocumentRefusal(sale: Pick<AgencySale, 'plate'>, doc: AgencySaleDocument | null, kind: VendorDocumentKind): string | null {
  const label = VENDOR_DOCUMENT_LABEL[kind]
  if (!doc) return `${label} : pièce absente du dossier`
  if (doc.kind !== kind || doc.replaced_at) return `${label} : ce n'est pas la pièce courante de cette case`
  if (doc.check_status === 'en_attente' || doc.check_status === 'en_cours') return `${label} : pas encore lue par l'agent`
  if (doc.check_status === 'erreur' || doc.check_status === 'illisible' || !doc.check_result) return `${label} : lecture impossible ou illisible`
  if (!recognizedAs(kind, doc.check_result.documentType)) return `${label} : le document lu n'est pas reconnu comme tel (« ${doc.check_result.documentType || 'type inconnu'} »)`
  // L'agent signale une carte grise non barrée dans son résumé (et met la pièce en doute).
  if (kind === 'carte_grise' && notCrossed(doc.check_result.summary ?? '')) return `${label} : l'agent signale une carte grise non barrée`
  const entered = plateKey(sale.plate)
  const found = plateKey(doc.check_result.extracted?.plate)
  if (!entered) return `${label} : immatriculation non saisie sur la vente`
  if (!found || found !== entered) return `${label} : l'immatriculation lue n'est pas celle de la vente`
  const plateCheck = doc.check_result.checks.find((check) => check.field === 'immatriculation')
  if (plateCheck && plateCheck.status !== 'ok') return `${label} : immatriculation en écart ou en doute`
  if (documentLight(doc) !== 'vert') return `${label} : pièce à contrôler (pas au vert)`
  return null
}

/**
 * Ce qui empêche d'envoyer les deux pièces au vendeur, d'après les lignes du
 * dossier (sans ouvrir les fichiers). Liste vide : le garde-fou passe.
 */
export function vendorDocumentsRefusals(sale: Pick<AgencySale, 'plate' | 'draft'>, docs: AgencySaleDocument[]): string[] {
  if (sale.draft) return ['Vente encore en brouillon']
  return VENDOR_DOCUMENT_KINDS.map((kind) => vendorDocumentRefusal(sale, documentOfKind(docs, kind), kind)).filter((reason): reason is string => Boolean(reason))
}

export interface VendorDocumentFile {
  kind: VendorDocumentKind
  documentId: string
  version: number
  filename: string
  content: Buffer
}

export type VendorDocumentsResult = { ok: true; files: VendorDocumentFile[] } | { ok: false; reasons: string[] }

/**
 * Rassemble les deux pièces du vendeur pour une vente. Tout ou rien : la moindre
 * réserve sur l'une des deux et rien n'est renvoyé.
 */
export async function vendorDocuments(admin: SupabaseClient, sale: Pick<AgencySale, 'id' | 'plate' | 'draft'>): Promise<VendorDocumentsResult> {
  const { data, error } = await admin.from('agency_sale_documents').select('*').eq('sale_id', sale.id).in('kind', VENDOR_DOCUMENT_KINDS)
  if (error) return { ok: false, reasons: [`Lecture du dossier impossible : ${error.message}`] }
  const docs = (data ?? []) as AgencySaleDocument[]

  const reasons = vendorDocumentsRefusals(sale, docs)
  if (reasons.length) return { ok: false, reasons }
  const chosen = VENDOR_DOCUMENT_KINDS.map((kind) => ({ kind, doc: documentOfKind(docs, kind) }))

  const plate = sale.plate?.trim().toUpperCase() ?? ''
  const files: VendorDocumentFile[] = []
  for (const { kind, doc } of chosen) {
    const label = VENDOR_DOCUMENT_LABEL[kind]
    const { data: blob, error: downloadError } = await admin.storage.from(BUCKET).download(doc!.storage_path)
    if (downloadError || !blob) return { ok: false, reasons: [`${label} : fichier introuvable`] }
    const content = Buffer.from(await blob.arrayBuffer())
    // Le fichier joint doit être celui que l'agent a lu : un PDF, de la taille enregistrée au dépôt.
    if (content.subarray(0, 5).toString('latin1') !== '%PDF-') return { ok: false, reasons: [`${label} : le fichier n'est pas un PDF`] }
    if (content.length !== Number(doc!.size_bytes)) return { ok: false, reasons: [`${label} : le fichier ne correspond pas à celui déposé`] }
    files.push({ kind, documentId: doc!.id, version: doc!.version, filename: `${label}${plate ? ` ${plate}` : ''}.pdf`, content })
  }
  // Exactement deux pièces, une par case, jamais plus.
  if (files.length !== VENDOR_DOCUMENT_KINDS.length || new Set(files.map((file) => file.kind)).size !== files.length) return { ok: false, reasons: ['Les deux pièces ne sont pas réunies'] }
  if (files.reduce((sum, file) => sum + file.content.length, 0) > VENDOR_DOCUMENTS_MAX_BYTES) return { ok: false, reasons: ['Pièces trop lourdes pour un mail'] }
  return { ok: true, files }
}
