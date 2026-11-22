import sharp from 'sharp'
import type { DocumentAsset, MandateDocument } from './types'

/** Largeur des photos de documents (un PV de contrôle technique photographié reste lisible). */
const IMAGE_WIDTH = 1800
/** Au-delà, la pièce est ignorée : l'agent n'a pas besoin d'un scan de 40 Mo. */
const MAX_BYTES = 20 * 1024 * 1024

function sniff(buffer: Buffer): DocumentAsset['mime'] | null {
  const head = buffer.subarray(0, 8).toString('hex')
  if (head.startsWith('25504446')) return 'application/pdf'
  if (head.startsWith('ffd8')) return 'image/jpeg'
  if (head.startsWith('89504e47')) return 'image/png'
  return null
}

/** `controle-technique-1.jpg`, `entretien-2.pdf` : un nom stable par rubrique. */
function fileNameFor(document: MandateDocument, index: number, mime: DocumentAsset['mime']): string {
  const stem = document.kind === 'controle_technique' ? 'controle-technique' : document.kind === 'entretien' ? 'entretien' : 'document'
  const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : 'jpg'
  return `${stem}-${index}.${ext}`
}

/**
 * Télécharge les pièces du mandat utiles à la plaquette (contrôle technique,
 * entretiens et frais récents). Les PDF restent tels quels, les photos sont
 * redressées et ramenées à une taille lisible. Une pièce illisible ou trop
 * lourde est simplement ignorée : la plaquette se fait sans elle.
 */
export async function loadDocumentAssets(
  documents: MandateDocument[],
  fetchBinary: (url: string) => Promise<Buffer>,
  log: (step: string) => void = () => {},
): Promise<DocumentAsset[]> {
  const assets: DocumentAsset[] = []
  const counters: Record<string, number> = {}
  for (const document of documents) {
    if (document.kind === 'autre') continue
    try {
      const original = await fetchBinary(document.downloadUrl)
      if (original.length > MAX_BYTES) {
        log(`Pièce ignorée (trop lourde) : ${document.filename}`)
        continue
      }
      let mime = sniff(original)
      let data = original
      if (mime === null) {
        // webp, heic… : sharp sait souvent les lire ; on normalise en JPEG.
        data = await sharp(original).rotate().resize({ width: IMAGE_WIDTH, withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer()
        mime = 'image/jpeg'
      } else if (mime !== 'application/pdf') {
        data = await sharp(original).rotate().resize({ width: IMAGE_WIDTH, withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer()
        mime = 'image/jpeg'
      }
      const index = (counters[document.kind] = (counters[document.kind] ?? 0) + 1)
      assets.push({ ...document, data, mime, file: fileNameFor(document, index, mime) })
    } catch (error) {
      log(`Pièce ignorée (${error instanceof Error ? error.message : String(error)}) : ${document.filename}`)
    }
  }
  return assets
}
