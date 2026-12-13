import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import * as cheerio from 'cheerio'
import { z } from 'zod/v4'
import type { HistoryDocument } from '@/lib/vehicles'
import { type HistoryOutput, historySchema } from './agent'
import { runClaudeStructured } from './claude-code'
import { sanitizeHistory } from './content'
import { loadDocumentAssets } from './documents'
import { MYTRANSAK_BASE, fetchMytransakBinary, fetchMytransakPage } from './mytransak-auth'
import { scrapeMandate } from './mytransak-scrape'
import { PlaquetteError, type DocumentAsset, type MandateDocument, type VehicleDossier } from './types'

/**
 * Historique d'entretien d'un véhicule du stock, lu sur son mandat mytransak :
 * retrouver le mandat à partir du numéro VO, télécharger les pièces déposées
 * (contrôle technique, factures « ENTRETIEN »), les faire lire par Claude Code
 * sur le Mac de l'agence, et renvoyer un résumé sans aucune coordonnée.
 * Utilisé par scripts/plaquette-worker.mts ; jamais côté serveur.
 */
export const DEFAULT_SHOP = process.env.MYTRANSAK_SHOP ?? 'shop-montlucon-201'

export const mandateUrl = (shop: string, id: string) => `${MYTRANSAK_BASE}/${shop}/mandat/${id}/details`

/** Le mandat dont la référence est `ref`, via la recherche du back-office ; null s'il n'existe pas. */
export async function findMandateByRef(shop: string, ref: string, log: (step: string) => void = () => {}): Promise<VehicleDossier | null> {
  const html = await fetchMytransakPage(`/${shop}/recherche?q=${encodeURIComponent(ref)}`)
  const $ = cheerio.load(html)
  const ids: string[] = []
  $('a[href*="/mandat/"]').each((_, anchor) => {
    const match = new RegExp(`/${shop}/mandat/(\\d+)`).exec($(anchor).attr('href') ?? '')
    if (match && !ids.includes(match[1])) ids.push(match[1])
  })
  for (const id of ids.slice(0, 3)) {
    const dossier = await scrapeMandate(shop, id, fetchMytransakPage)
    if (dossier.ref === ref) return dossier
    log(`Mandat ${id} ignoré : référence ${dossier.ref}, attendu ${ref}`)
  }
  return null
}

/** Empreinte des pièces utiles : identifiants et dates de dépôt. Change dès qu'une pièce est ajoutée ou remplacée. */
export function documentsSignature(documents: MandateDocument[]): string {
  const useful = documents
    .filter((document) => document.kind !== 'autre')
    .map((document) => `${document.id}:${document.sentOn ?? ''}`)
    .sort()
  return createHash('sha1').update(useful.join('|')).digest('hex').slice(0, 20)
}

export function describeDocuments(documents: MandateDocument[]): HistoryDocument[] {
  return documents
    .filter((document) => document.kind !== 'autre')
    .map((document) => ({ id: document.id, kind: document.kind, label: document.label, filename: document.filename, sentOn: document.sentOn }))
}

const HISTORY_SYSTEM = `Tu lis les pièces déposées sur le mandat d'un véhicule d'occasion vendu par une agence TransakAuto (France) : procès-verbal de contrôle technique, factures et devis d'entretien, carnets, bulletins de garantie. Tu en tires un historique d'entretien factuel destiné aux acheteurs.

Règles strictes :
- Français sobre, sans superlatif ni point d'exclamation. Chaque intervention en une ligne de 90 caractères au plus : travaux et pièces principales, en clair (« Révision 150 000 km : vidange, filtres huile et habitacle, décalaminage »).
- Uniquement ce qui est écrit sur les pièces. Aucune déduction sur l'état du véhicule.
- Un devis ou un prix estimatif n'est pas une intervention réalisée : ne le mets pas dans les interventions ; au plus une mention dans la note (« devis pneus non facturé »).
- Un bulletin de garantie ou d'assurance n'est pas un entretien : ignore-le, sauf le kilométrage s'il est utile.
- Confidentialité absolue : aucun nom de personne ni de société cliente, aucune adresse postale, e-mail, téléphone, IBAN, numéro de client, de facture, de contrat ou de commande, aucune immatriculation ni VIN. Seuls les faits techniques, les dates, les kilométrages et les montants TTC. Le nom d'un garage ou d'une concession peut être cité (« concession Ford », « Midas »), jamais ses coordonnées.
- Les montants sont en euros TTC, arrondis à l'euro ; null s'ils ne sont pas lisibles. Les kilométrages sont écrits « 153 935 km ».
- Les dates sont écrites « 16/01/2026 » (ou « 01/2026 » si le jour manque). Interventions de la plus récente à la plus ancienne, 10 au plus : regroupe les lignes d'une même facture en une seule intervention.`

function historyPrompt(files: { file: string; label: string; page?: { number: number; count: number } }[], dossier: VehicleDossier): string {
  const list = files
    .map((item) => `- documents/${item.file} : ${item.label}${item.page ? ` (page ${item.page.number}/${item.page.count})` : ''}`)
    .join('\n')
  const facts = [dossier.title, dossier.stats['Mise en service'] ? `mise en service ${dossier.stats['Mise en service']}` : null, dossier.stats['Kilométrage'] ? `${dossier.stats['Kilométrage']} au mandat` : null]
    .filter(Boolean)
    .join(' · ')
  return `Véhicule : ${facts}.

Ouvre chacune de ces pièces (toutes, dans l'ordre ; un même document scanné peut être découpé en plusieurs pages) :
${list}

Puis remplis :
- inspection, d'après le procès-verbal de contrôle technique le plus récent : date, result (« Favorable », « Défavorable »…), validUntil, mileage, remarks (défaillances en clair, tableau vide si aucune). null s'il n'y a pas de procès-verbal.
- maintenance, d'après les factures, carnets ou relevés d'entretien : items { date, mileage, work, amountEur }, de la plus récente à la plus ancienne, 10 au plus ; note : une phrase de synthèse (suivi en concession, gros poste récent, devis non réalisé…) ou chaîne vide. null s'il n'y a aucune pièce d'entretien.

Réponds uniquement avec le JSON demandé.`
}

export interface HistoryRead {
  history: HistoryOutput | null
  turns: number | null
  costUsd: number | null
}

/**
 * Écrit les pièces dans `dir/documents/`, les fait lire par Claude Code et
 * renvoie l'historique nettoyé (coordonnées et nom du titulaire retirés).
 */
export async function readMandateHistory(dossier: VehicleDossier, documents: DocumentAsset[], dir: string, log: (step: string) => void = () => {}): Promise<HistoryRead> {
  if (!documents.length) return { history: null, turns: null, costUsd: null }
  await fs.mkdir(path.join(dir, 'documents'), { recursive: true })
  for (const document of documents) await fs.writeFile(path.join(dir, 'documents', document.file), document.data)
  const files = documents.map((document) => ({ file: document.file, label: document.label, page: document.page }))
  const run = await runClaudeStructured({
    prompt: historyPrompt(files, dossier),
    schema: historySchema as z.ZodType<HistoryOutput>,
    cwd: dir,
    system: HISTORY_SYSTEM,
    maxTurns: Math.min(60, 10 + documents.length * 2),
    log,
  })
  return { history: sanitizeHistory(run.value, dossier), turns: run.turns, costUsd: run.costUsd }
}

export interface MandateHistoryResult {
  dossier: VehicleDossier
  documents: HistoryDocument[]
  signature: string
  /** null quand le mandat n'a aucune pièce utile. */
  read: HistoryRead | null
}

/**
 * Tout le travail pour un véhicule : mandat → pièces → lecture. `knownSignature`
 * évite de relire des pièces déjà résumées (la lecture est alors `null` et
 * `unchanged` vaut true).
 */
export async function collectMandateHistory(
  shop: string,
  ref: string,
  workDir: string,
  options: { knownSignature?: string | null; log?: (step: string) => void } = {},
): Promise<MandateHistoryResult & { unchanged: boolean }> {
  const log = options.log ?? (() => {})
  const dossier = await findMandateByRef(shop, ref, log)
  if (!dossier) throw new PlaquetteError(`Aucun mandat ${ref} sur mytransak (${shop})`, 'notfound')
  const documents = describeDocuments(dossier.documents)
  const signature = documentsSignature(dossier.documents)
  if (options.knownSignature && options.knownSignature === signature) {
    return { dossier, documents, signature, read: null, unchanged: true }
  }
  if (!documents.length) return { dossier, documents, signature, read: null, unchanged: false }
  log(`${documents.length} pièce${documents.length > 1 ? 's' : ''} sur le mandat ${dossier.mandateId}`)
  const assets = await loadDocumentAssets(dossier.documents, fetchMytransakBinary, log)
  if (!assets.length) throw new PlaquetteError('Aucune pièce lisible (format ou taille)', 'upstream')
  const read = await readMandateHistory(dossier, assets, workDir, log)
  return { dossier, documents, signature, read, unchanged: false }
}
