import { z } from 'zod'

/**
 * Demandes d'un acheteur depuis une fiche véhicule : réserver la voiture, ou
 * recevoir sa plaquette PDF. Les deux arrivent par e-mail à l'agence, qui
 * rappelle ou envoie la plaquette elle-même : rien n'est envoyé
 * automatiquement au visiteur.
 */
export const BUYER_REQUEST_KINDS = ['reservation', 'plaquette'] as const
export type BuyerRequestKind = (typeof BUYER_REQUEST_KINDS)[number]

export const BUYER_REQUEST_LABELS: Record<BuyerRequestKind, string> = {
  reservation: 'Demande de réservation',
  plaquette: 'Demande de plaquette PDF',
}

/** Ce que l'agence doit faire à réception. */
export const BUYER_REQUEST_TODO: Record<BuyerRequestKind, string> = {
  reservation: 'Rappeler cette personne pour confirmer la réservation du véhicule.',
  plaquette: 'Envoyer la plaquette PDF du véhicule à cette personne, par e-mail et par SMS.',
}

/** Numéro français ou étranger : au moins 9 chiffres, séparateurs libres. */
export const isBuyerPhone = (value: string): boolean => /^\+?[\d\s.()-]{9,24}$/.test(value.trim()) && value.replace(/\D/g, '').length >= 9

export const buyerRequestSchema = z.object({
  kind: z.enum(BUYER_REQUEST_KINDS),
  sourceRef: z.string().regex(/^[A-Z0-9-]{3,20}$/, 'Référence du véhicule invalide'),

  firstName: z.string().trim().min(2, 'Prénom trop court').max(60),
  lastName: z.string().trim().min(2, 'Nom trop court').max(60),
  email: z.string().trim().email('Email invalide').max(160),
  phone: z.string().trim().max(24).refine(isBuyerPhone, 'Numéro de téléphone invalide'),
  consent: z.literal(true, { errorMap: () => ({ message: 'Merci de cocher la case de consentement' }) }),

  // Suivi (Google / Meta Ads)
  source: z.string().trim().max(200).optional(),
  utm: z.record(z.string().max(200)).optional(),

  /** Champ leurre : seuls les robots le remplissent. */
  website: z.string().max(500).optional(),
})

export type BuyerRequestInput = z.infer<typeof buyerRequestSchema>

/** Le véhicule concerné, relu en base à partir de sa référence. */
export interface BuyerRequestVehicle {
  name: string
  ref: string
  price: string | null
  url: string | null
}

export function buyerRequestRows(request: BuyerRequestInput, vehicle: BuyerRequestVehicle): Array<[string, string]> {
  return [
    ['Type de demande', BUYER_REQUEST_LABELS[request.kind]],
    ['Véhicule', vehicle.name],
    ['Référence', vehicle.ref],
    ['Prix affiché', vehicle.price ?? '—'],
    ['Annonce', vehicle.url ?? '—'],
    ['Nom', `${request.firstName} ${request.lastName}`],
    ['Téléphone', request.phone],
    ['Email', request.email],
    ['Page d’origine', request.source || '—'],
    ['Campagne', request.utm && Object.keys(request.utm).length
      ? Object.entries(request.utm).map(([k, v]) => `${k}=${v}`).join(' · ')
      : '—'],
  ]
}
