import * as cheerio from 'cheerio'
import { fetchMytransakDatatable } from '@/lib/plaquette/mytransak-auth'

/**
 * Mandats « en stock » du back-office mytransak (tableau de bord → Mandats en
 * stock), avec le commercial de chaque mandat. Sert au point du jour : nombre
 * de voitures que chaque commercial a en mandat.
 */
export const MYTRANSAK_SHOP = process.env.MYTRANSAK_SHOP ?? 'shop-montlucon-201'

export interface MandateStockRow {
  /** Référence VO (source_ref des annonces). */
  ref: string
  vehicle: string
  plate: string | null
  /** Commercial tel qu'affiché (« Hugo RENAUD »). */
  commercial: string | null
  entryDate: string | null
}

const text = (html: unknown): string => cheerio.load(`<div>${String(html ?? '')}</div>`)('div').text().replace(/\s+/g, ' ').trim()

/** Colonnes de la table : référence, véhicule, immatriculation, date d'entrée, commercial, prix de vente, prix marché, écart, position, plateformes, commentaire. */
export async function fetchMandateStock(): Promise<MandateStockRow[]> {
  const rows: MandateStockRow[] = []
  for (let start = 0; start < 2000; start += 250) {
    const page = await fetchMytransakDatatable<Record<string, unknown>>(`/${MYTRANSAK_SHOP}/tableau-de-bord/mandates-stock`, 'app_datatable_dashboard_mandatestocktable', { start, length: 250 })
    for (const row of page.data) {
      const ref = /[A-Z]{2}\d{4,}/.exec(text(row['0']))?.[0]
      if (!ref) continue
      // La cellule véhicule répète le libellé (version visible + version mobile) : on garde la première moitié quand elle est doublée.
      const vehicleRaw = text(row['1'])
      const half = vehicleRaw.slice(0, Math.floor(vehicleRaw.length / 2))
      const vehicle = vehicleRaw.length % 2 === 0 && vehicleRaw === half + half ? half : vehicleRaw
      rows.push({ ref, vehicle, plate: text(row['2']) || null, commercial: text(row['4']) || null, entryDate: text(row['3']) || null, })
    }
    if (rows.length >= page.recordsFiltered || page.data.length < 250) break
  }
  return rows
}

const flat = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/**
 * Nombre de mandats par commercial, rapproché d'une liste de personnes
 * (prénom + nom, sans tenir compte de la casse, des accents ni de l'ordre).
 * Les commerciaux de mytransak qui ne correspondent à personne restent sous leur libellé.
 */
export function mandatesBySeller<T extends { id: string; first_name: string; last_name: string | null }>(rows: MandateStockRow[], users: T[]): { byUser: Map<string, number>; unmatched: Map<string, number> } {
  const key = (first: string, last: string) => [flat(first), flat(last)].filter(Boolean).sort().join(' ')
  const byKey = new Map<string, string>()
  for (const user of users) byKey.set(key(user.first_name, user.last_name ?? ''), user.id)
  const byUser = new Map<string, number>()
  const unmatched = new Map<string, number>()
  for (const row of rows) {
    const label = row.commercial ?? ''
    const words = flat(label).split(' ').filter(Boolean)
    const direct = byKey.get(words.sort().join(' '))
    const id = direct ?? users.find((user) => words.includes(flat(user.first_name)) && (user.last_name ? words.includes(flat(user.last_name)) : true))?.id
    if (id) byUser.set(id, (byUser.get(id) ?? 0) + 1)
    else unmatched.set(label || 'Sans commercial', (unmatched.get(label || 'Sans commercial') ?? 0) + 1)
  }
  return { byUser, unmatched }
}
