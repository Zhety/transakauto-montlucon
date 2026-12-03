import { z } from 'zod'
import type { AgencySale, AgencyUser, DocumentCheckResult } from './agency'

/** Taille maximale d'un justificatif (le bucket refuse au-delà). */
export const DOCUMENT_MAX_BYTES = 20 * 1024 * 1024

const checkItem = z.object({
  field: z.string().min(1).max(40),
  label: z.string().min(1).max(80),
  entered: z.string().max(200),
  found: z.string().max(200).nullable(),
  status: z.enum(['ok', 'ecart', 'doute', 'absent']),
  note: z.string().max(300).nullable().optional(),
})

/** Ce que l'agent du Mac renvoie après lecture du document. */
export const checkResultSchema = z.object({
  verdict: z.enum(['conforme', 'ecart', 'doute', 'illisible']),
  documentType: z.string().max(80),
  summary: z.string().max(600),
  checks: z.array(checkItem).max(20),
  extracted: z.object({
    vehicle: z.string().max(120).nullable(),
    plate: z.string().max(20).nullable(),
    date: z.string().max(20).nullable(),
    totalTtc: z.number().nullable(),
    lines: z.array(z.string().max(200)).max(30),
  }),
}) satisfies z.ZodType<DocumentCheckResult>

/**
 * Ce que l'agent reçoit de la vente : les champs qu'un document client peut
 * confirmer. Les coûts internes (garantie achetée, nettoyage, Cash Sentinel) et
 * les commissions n'y figurent pas, un justificatif ne les mentionne jamais.
 */
export function saleSnapshot(sale: AgencySale, seller: Pick<AgencyUser, 'first_name' | 'last_name'> | null) {
  return {
    id: sale.id,
    commercial: seller ? [seller.first_name, seller.last_name].filter(Boolean).join(' ') : null,
    dateVente: sale.sold_at,
    vehicule: sale.vehicle,
    immatriculation: sale.plate,
    miseALaRouteTtc: Number(sale.road_fees_ttc),
    intermediationTtc: Number(sale.intermediation_ttc),
    extensionGarantie: Number(sale.warranty_extension),
    totalTtc: Number(sale.road_fees_ttc) + Number(sale.intermediation_ttc),
    commentaire: sale.comment,
    netVendeur: sale.net_seller_price === null ? null : Number(sale.net_seller_price),
    vendeur: {
      nom: sale.vendor_name,
      rue: sale.vendor_street,
      codePostal: sale.vendor_postal_code,
      ville: sale.vendor_city,
      adresse: sale.vendor_address,
    },
    acheteur: {
      nom: sale.buyer_last_name,
      prenom: sale.buyer_first_name,
      rue: sale.buyer_street,
      codePostal: sale.buyer_postal_code,
      ville: sale.buyer_city,
      adresse: sale.buyer_address,
    },
  }
}

export type SaleSnapshot = ReturnType<typeof saleSnapshot>

/** Nom de fichier sûr pour le stockage. */
export function safeFilename(name: string): string {
  const base = name.replace(/\.pdf$/i, '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80)
  return `${base || 'document'}.pdf`
}
