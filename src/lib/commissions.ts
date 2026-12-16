/**
 * Relevés de commissionnement des commerciaux : trois façons de calculer la
 * même vente, comparées côte à côte sur la page « Commissions ».
 *
 *  1. « Actuelle » : 40 % de la marge, la règle de `computeSale` (celle de
 *     Montluçon), sans aucune charge de diffusion ni de leads.
 *  2. « Suivant tableau TSK » : le relevé de commissionnement du réseau
 *     (classeur « TABLEAU INTERMEDIATION »), recopié colonne par colonne :
 *       C  Total HT de la facture d'intermédiation = inter. HT + MAR HT + garantie vendue
 *       D  TCA                     E  achat de la garantie
 *       F  compte séquestre        G  préparation esthétique
 *       H  pack vitrine Leboncoin ÷ nombre de vendeurs ÷ ventes du commercial dans le mois
 *       I  leads commerciaux affectés au commercial (les rendez-vous pris par le call center,
 *          au prix HT du RDV) × prix ÷ ventes du commercial dans le mois
 *       K  marge brute = C − (D + … + I)
 *       commission = K × (7,5 % + 12,5 %) = 20 %, ou × (12,5 % + 22,5 %) = 35 % dès que
 *       la marge brute du mois atteint 8 000 € HT ; redevance d'occupation des locaux
 *       375 € retenue si le CA HT du mois ne dépasse pas 8 000 €.
 *  3. « 40 % après Leboncoin et leads » : la règle actuelle, mais le commercial
 *     supporte 40 % de sa part du pack Leboncoin et de ses leads (demande de
 *     Théo, 16/12/2026 : pack 4 423 € HT, lead 30 € HT, trois commerciaux).
 *
 * Dans les trois cas, une vente scindée compte pour moitié chez chacun des deux
 * commerciaux (même règle que `agentShare`). Les charges Leboncoin et leads ne
 * sont retenues que les mois où le commercial a au moins une vente, comme dans
 * le classeur (pas de ligne, pas de répartition).
 */

import { type AgencySale, agentShare, computeSale } from './agency'

/** Taux et seuils du relevé TSK. */
export const TSK = {
  /** Entrée de mandat / sortie de mandat, en dessous du seuil. */
  entry: 0.075,
  exit: 0.125,
  /** Taux majorés dès que la marge brute du mois atteint le seuil. */
  entryHigh: 0.125,
  exitHigh: 0.225,
  threshold: 8000,
  /** Redevance mensuelle d'occupation des locaux (art. 6.7), retenue si le CA HT du mois ≤ seuil. */
  premisesFee: 375,
} as const

/** Part du commercial dans la règle actuelle et dans la variante « après Leboncoin et leads ». */
export const FLAT_SHARE = 0.4

export interface CommissionParams {
  /** Nombre de vendeurs de l'agence : le pack Leboncoin se divise entre eux. */
  sellersCount: number
  /** Pack vitrine Leboncoin mensuel, HT. */
  leboncoinPackHt: number
  /** Prix HT d'un lead commercial : le rendez-vous call center (`call_center_rdv_price_ht`). */
  leadPriceHt: number
}

/** Une vente attribuée à un commercial : entière, ou moitié si scindée. */
export interface AttributedSale {
  sale: AgencySale
  share: 1 | 0.5
}

const n = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

/** Ventes du mois attribuées à un commercial : les siennes (moitié si scindées) et celles scindées avec lui. */
export function attributedSales(sales: AgencySale[], sellerId: string): AttributedSale[] {
  const list: AttributedSale[] = []
  for (const sale of sales) {
    if (sale.draft) continue
    if (sale.seller_id === sellerId) list.push({ sale, share: sale.split_with ? 0.5 : 1 })
    else if (sale.split_with === sellerId) list.push({ sale, share: 0.5 })
  }
  return list.sort((a, b) => a.sale.sold_at.localeCompare(b.sale.sold_at))
}

/** Une ligne du relevé TSK (colonnes C à K puis P), déjà ramenée à la part du commercial. */
export interface TskLine {
  sale: AgencySale
  share: 1 | 0.5
  totalHt: number
  tca: number
  warrantyCost: number
  escrow: number
  cleaning: number
  leboncoin: number
  leads: number
  margin: number
  commission: number
}

export interface TskStatement {
  lines: TskLine[]
  count: number
  totalHt: number
  margin: number
  /** Taux appliqué à toute la marge du mois : 20 % ou 35 % (taux majorés). */
  rate: number
  high: boolean
  commission: number
  /** Redevance d'occupation des locaux : −375 ou 0. */
  premises: number
  net: number
  leadsCount: number
  leboncoinTotal: number
  leadsTotal: number
}

/** Relevé TSK d'un commercial pour un mois. */
export function tskStatement(sales: AttributedSale[], leadsCount: number, params: CommissionParams): TskStatement {
  const count = sales.length
  const sellers = Math.max(1, Math.floor(n(params.sellersCount)) || 1)
  const leboncoinTotal = count ? n(params.leboncoinPackHt) / sellers : 0
  const leadsTotal = count ? Math.max(0, leadsCount) * n(params.leadPriceHt) : 0
  const perSaleLeboncoin = count ? leboncoinTotal / count : 0
  const perSaleLeads = count ? leadsTotal / count : 0

  const lines: TskLine[] = sales.map(({ sale, share }) => {
    const figures = computeSale(sale)
    const totalHt = (figures.intermediationHt + figures.roadFeesHt + n(sale.warranty_extension)) * share
    const tca = figures.tca * share
    const warrantyCost = n(sale.warranty_cost) * share
    const escrow = figures.cashSentinel * share
    const cleaning = figures.cleaning * share
    const margin = totalHt - (tca + warrantyCost + escrow + cleaning + perSaleLeboncoin + perSaleLeads)
    return { sale, share, totalHt, tca, warrantyCost, escrow, cleaning, leboncoin: perSaleLeboncoin, leads: perSaleLeads, margin, commission: 0 }
  })

  const totalHt = lines.reduce((sum, line) => sum + line.totalHt, 0)
  const margin = lines.reduce((sum, line) => sum + line.margin, 0)
  const high = margin >= TSK.threshold
  const rate = high ? TSK.entryHigh + TSK.exitHigh : TSK.entry + TSK.exit
  for (const line of lines) line.commission = line.margin * rate
  const commission = margin * rate
  const premises = totalHt > TSK.threshold ? 0 : -TSK.premisesFee

  return { lines, count, totalHt, margin, rate, high, commission, premises, net: commission + premises, leadsCount, leboncoinTotal, leadsTotal }
}

export interface FlatStatement {
  count: number
  /** Commission actuelle : 40 % de la marge, part du commercial. */
  current: number
  leboncoinTotal: number
  leadsTotal: number
  /** 40 % des charges Leboncoin et leads, à la charge du commercial. */
  charges: number
  commission: number
  leadsCount: number
}

/** Règle actuelle (40 %) et sa variante « après Leboncoin et leads » pour un commercial sur un mois. */
export function flatStatement(sales: AttributedSale[], leadsCount: number, params: CommissionParams): FlatStatement {
  const count = sales.length
  const sellers = Math.max(1, Math.floor(n(params.sellersCount)) || 1)
  const current = sales.reduce((sum, { sale }) => sum + agentShare(sale, computeSale(sale)), 0)
  const leboncoinTotal = count ? n(params.leboncoinPackHt) / sellers : 0
  const leadsTotal = count ? Math.max(0, leadsCount) * n(params.leadPriceHt) : 0
  const charges = (leboncoinTotal + leadsTotal) * FLAT_SHARE
  return { count, current, leboncoinTotal, leadsTotal, charges, commission: current - charges, leadsCount }
}

/** Clé de réglage du nombre de leads saisi à la main pour un commercial et un mois (remplace le compte automatique). */
export function leadsOverrideKey(month: string, sellerId: string): string {
  return `commission_leads:${month}:${sellerId}`
}

/** Nombres de leads saisis à la main, par clé `mois:commercial`. */
export function parseLeadsOverrides(rows: { key: string; value: string }[] | null | undefined): Map<string, number> {
  const map = new Map<string, number>()
  for (const row of rows ?? []) {
    if (!row.key.startsWith('commission_leads:')) continue
    const value = Number(row.value)
    if (Number.isFinite(value) && value >= 0) map.set(row.key.slice('commission_leads:'.length), value)
  }
  return map
}

export const formatPercent = (rate: number) => `${(rate * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`
