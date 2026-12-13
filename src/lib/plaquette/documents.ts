import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFStream, decodePDFRawStream, type PDFContext } from 'pdf-lib'
import { crc32, deflateSync } from 'node:zlib'
import sharp from 'sharp'
import type { DocumentAsset, MandateDocument } from './types'

/** Largeur des photos de documents (un PV de contrôle technique photographié reste lisible). */
const IMAGE_WIDTH = 1800
/** Au-delà, la pièce est ignorée sans même être lue. */
const MAX_BYTES = 80 * 1024 * 1024
/**
 * Taille maximale d'un PDF transmis tel quel à l'agent (limite de lecture de
 * Claude Code ; l'API accepte un peu plus). Au-delà, il s'agit presque toujours
 * d'un scan : on en extrait les pages en images, bien plus légères.
 */
const PDF_INLINE_MAX = 20 * 1024 * 1024
/** Nombre de pages extraites d'un scan ; un dossier d'entretien tient largement dedans. */
const MAX_SCAN_PAGES = 24
/** En dessous, l'image d'une page n'est qu'un logo : la page n'est pas un scan. */
const MIN_SCAN_SIDE = 600

function sniff(buffer: Buffer): DocumentAsset['mime'] | null {
  const head = buffer.subarray(0, 8).toString('hex')
  if (head.startsWith('25504446')) return 'application/pdf'
  if (head.startsWith('ffd8')) return 'image/jpeg'
  if (head.startsWith('89504e47')) return 'image/png'
  return null
}

/** `controle-technique-1.jpg`, `entretien-2.pdf`, `entretien-2-p3.jpg` : un nom stable par rubrique. */
function fileNameFor(document: MandateDocument, index: number, mime: DocumentAsset['mime'], page?: number): string {
  const stem = document.kind === 'controle_technique' ? 'controle-technique' : document.kind === 'entretien' ? 'entretien' : 'document'
  const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : 'jpg'
  return `${stem}-${index}${page ? `-p${page}` : ''}.${ext}`
}

function number(dict: PDFDict, key: string): number | null {
  const value = dict.lookup(PDFName.of(key))
  return value instanceof PDFNumber ? value.asNumber() : null
}

function filterNames(dict: PDFDict): string[] {
  const filter = dict.lookup(PDFName.of('Filter'))
  if (filter instanceof PDFName) return [filter.decodeText()]
  if (filter instanceof PDFArray) return filter.asArray().map((item) => (item instanceof PDFName ? item.decodeText() : ''))
  return []
}

/** Nombre de canaux d'une image PDF (gris, RVB) ; null pour les espaces non gérés (CMJN, palette…). */
function channelsOf(dict: PDFDict, context: PDFContext): 1 | 3 | null {
  const space = dict.lookup(PDFName.of('ColorSpace'))
  const named = (name: string) => (name === 'DeviceRGB' || name === 'CalRGB' ? 3 : name === 'DeviceGray' || name === 'CalGray' ? 1 : null)
  if (space instanceof PDFName) return named(space.decodeText())
  if (space instanceof PDFArray && space.size() >= 2) {
    const family = space.lookup(0)
    if (family instanceof PDFName && family.decodeText() === 'ICCBased') {
      const profile = context.lookup(space.get(1))
      const n = profile instanceof PDFStream ? number(profile.dict, 'N') : null
      return n === 3 ? 3 : n === 1 ? 1 : null
    }
  }
  return null
}

/** Encapsule des lignes déjà filtrées « façon PNG » (Predictor ≥ 10) dans un PNG lisible par sharp. */
function wrapPng(rows: Uint8Array, width: number, height: number, channels: 1 | 3): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body) >>> 0)
    return Buffer.concat([length, body, crc])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = channels === 3 ? 2 : 0
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

/** Image d'une page scannée → JPEG redimensionné ; null si le format n'est pas géré. */
async function imageToJpeg(stream: PDFRawStream, context: PDFContext, rotation: number): Promise<Buffer | null> {
  const { dict } = stream
  const width = number(dict, 'Width')
  const height = number(dict, 'Height')
  if (!width || !height || width < MIN_SCAN_SIDE || height < MIN_SCAN_SIDE) return null
  if (dict.lookup(PDFName.of('ImageMask')) !== undefined) return null
  const filters = filterNames(dict)
  let input: Buffer | { data: Buffer; raw: { width: number; height: number; channels: 1 | 3 } } | null = null
  if (filters.length === 1 && filters[0] === 'DCTDecode') {
    input = Buffer.from(stream.contents)
  } else if (filters.every((name) => name === 'FlateDecode' || name === 'LZWDecode' || name === 'ASCII85Decode' || name === 'ASCIIHexDecode' || name === 'RunLengthDecode')) {
    const channels = channelsOf(dict, context)
    if (!channels || number(dict, 'BitsPerComponent') !== 8) return null
    const decoded = decodePDFRawStream(stream).decode()
    const parms = dict.lookup(PDFName.of('DecodeParms'))
    const predictor = parms instanceof PDFDict ? (number(parms, 'Predictor') ?? 1) : 1
    if (predictor >= 10) {
      if (decoded.length < (width * channels + 1) * height) return null
      input = wrapPng(decoded.subarray(0, (width * channels + 1) * height), width, height, channels)
    } else if (predictor === 1) {
      if (decoded.length < width * height * channels) return null
      input = { data: Buffer.from(decoded.subarray(0, width * height * channels)), raw: { width, height, channels } }
    } else {
      return null
    }
  } else {
    return null
  }
  const image = Buffer.isBuffer(input) ? sharp(input) : sharp(input.data, { raw: input.raw })
  return image.rotate(rotation).resize({ width: IMAGE_WIDTH, withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer()
}

/**
 * Pages d'un PDF scanné (une grande image par page) converties en JPEG.
 * Renvoie null dès qu'une page n'est pas un scan : le PDF est alors un
 * document texte, qu'il vaut mieux transmettre tel quel.
 */
export async function scannedPdfPages(buffer: Buffer): Promise<Buffer[] | null> {
  const pdf = await PDFDocument.load(buffer, { ignoreEncryption: true, updateMetadata: false })
  const pages = pdf.getPages().slice(0, MAX_SCAN_PAGES)
  const output: Buffer[] = []
  for (const page of pages) {
    const resources = page.node.Resources()
    const xobjects = resources?.lookupMaybe(PDFName.of('XObject'), PDFDict)
    let best: PDFRawStream | null = null
    let bestPixels = 0
    for (const [, value] of xobjects?.entries() ?? []) {
      const object = pdf.context.lookup(value)
      if (!(object instanceof PDFRawStream)) continue
      const subtype = object.dict.lookup(PDFName.of('Subtype'))
      if (!(subtype instanceof PDFName) || subtype.decodeText() !== 'Image') continue
      const pixels = (number(object.dict, 'Width') ?? 0) * (number(object.dict, 'Height') ?? 0)
      if (pixels > bestPixels) {
        best = object
        bestPixels = pixels
      }
    }
    const jpeg = best ? await imageToJpeg(best, pdf.context, page.getRotation().angle) : null
    if (!jpeg) return null
    output.push(jpeg)
  }
  return output.length ? output : null
}

/**
 * Télécharge les pièces du mandat utiles à la plaquette (contrôle technique,
 * entretiens et frais récents). Les PDF légers restent tels quels, les scans
 * trop lourds sont convertis page par page en images, les photos sont
 * redressées et ramenées à une taille lisible. Une pièce illisible est
 * simplement ignorée : la plaquette se fait sans elle.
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
      const index = (counters[document.kind] = (counters[document.kind] ?? 0) + 1)
      if (mime === 'application/pdf' && original.length > PDF_INLINE_MAX) {
        const pages = await scannedPdfPages(original).catch(() => null)
        if (!pages) {
          log(`Pièce ignorée (PDF trop lourd et non convertible) : ${document.filename}`)
          continue
        }
        log(`Scan converti en ${pages.length} page${pages.length > 1 ? 's' : ''} : ${document.filename}`)
        pages.forEach((page, position) => {
          assets.push({ ...document, data: page, mime: 'image/jpeg', file: fileNameFor(document, index, 'image/jpeg', position + 1), page: { number: position + 1, count: pages.length } })
        })
        continue
      }
      if (mime === null) {
        // webp, heic… : sharp sait souvent les lire ; on normalise en JPEG.
        data = await sharp(original).rotate().resize({ width: IMAGE_WIDTH, withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer()
        mime = 'image/jpeg'
      } else if (mime !== 'application/pdf') {
        data = await sharp(original).rotate().resize({ width: IMAGE_WIDTH, withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer()
        mime = 'image/jpeg'
      }
      assets.push({ ...document, data, mime, file: fileNameFor(document, index, mime) })
    } catch (error) {
      log(`Pièce ignorée (${error instanceof Error ? error.message : String(error)}) : ${document.filename}`)
    }
  }
  return assets
}
