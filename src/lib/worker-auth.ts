import { timingSafeEqual } from 'node:crypto'

/**
 * Jeton partagé par les agents qui tournent sur le Mac de l'agence
 * (annonces, factures, plaquettes) : ANNONCES_WORKER_TOKEN, sinon
 * FACTURE_WORKER_TOKEN, sinon PLAQUETTE_WORKER_TOKEN. En-tête `Authorization: Bearer …`.
 */
export function workerAuthorized(request: Request): boolean {
  const expected = process.env.ANNONCES_WORKER_TOKEN || process.env.FACTURE_WORKER_TOKEN || process.env.PLAQUETTE_WORKER_TOKEN
  const header = request.headers.get('authorization') ?? ''
  const given = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!expected || !given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}
