import type { createAdminSupabase } from './supabase'

/**
 * Réponse automatique aux contacts reçus par e-mail depuis un site d'annonces
 * (Leboncoin) : la plaquette PDF du véhicule, envoyée depuis la boîte de l'agence.
 *
 * Qui fait quoi :
 *  - le script de la boîte Gmail (`scripts/gmail-leads.gs`) transmet les mails
 *    reçus à `/api/reseau/mails` et envoie les réponses prêtes ;
 *  - l'agent « mailtsk » du Mac de l'agence lit chaque mail (adresse du
 *    prospect, numéro VO), demande la plaquette si elle n'existe pas encore,
 *    rédige la réponse et la dépose par `/api/agence/mailtsk` ;
 *  - le service des plaquettes du Mac produit le PDF, comme pour une demande faite à la main.
 *
 * Réglages (`agency_settings`) :
 *  - `mailtsk_actif` = « oui » : la fonction tourne ;
 *  - `mailtsk_essai` = adresse : tant qu'il est posé, TOUTES les réponses partent à cette adresse, jamais au prospect ;
 *  - `mailtsk_envoi_clients` = « oui » : ouvre l'envoi aux prospects (une fois l'essai validé et `mailtsk_essai` retiré) ;
 *  - `mailtsk_depuis` = date ISO : les mails reçus avant ne reçoivent pas de réponse (posé seul à la première connexion du script).
 */
export const MAILTSK_ACTIVE_KEY = 'mailtsk_actif'
export const MAILTSK_TRIAL_KEY = 'mailtsk_essai'
export const MAILTSK_LIVE_KEY = 'mailtsk_envoi_clients'
export const MAILTSK_SINCE_KEY = 'mailtsk_depuis'

export type ProspectMailStatus = 'nouveau' | 'plaquette' | 'a_envoyer' | 'envoye' | 'ignore' | 'ancien' | 'erreur'

export interface ProspectMail {
  id: string
  created_at: string
  mail_id: number
  source: string
  received_at: string
  kind: string | null
  prospect_email: string | null
  prospect_name: string | null
  vo_ref: string | null
  /** Adresse relais du site d'annonces : une par conversation (une personne, une annonce). */
  conversation: string | null
  status: ProspectMailStatus
  note: string | null
  plaquette_id: string | null
  recipient: string | null
  trial: boolean
  subject: string | null
  body_text: string | null
  body_html: string | null
  queued_at: string | null
  sent_at: string | null
  send_error: string | null
}

/** Mails des sites d'annonces : confiés à l'agent, jamais transformés en lead par la route du réseau. */
export const isProspectSender = (sender: string) => /leboncoin/i.test(sender)

export interface MailtskSettings {
  active: boolean
  /** Adresse d'essai : si elle est posée, rien ne part à un prospect. */
  trial: string | null
  live: boolean
  since: string | null
}

type Admin = ReturnType<typeof createAdminSupabase>

export async function mailtskSettings(admin: Admin): Promise<MailtskSettings> {
  const { data } = await admin.from('agency_settings').select('key, value').in('key', [MAILTSK_ACTIVE_KEY, MAILTSK_TRIAL_KEY, MAILTSK_LIVE_KEY, MAILTSK_SINCE_KEY])
  const setting = (key: string) => {
    const value = data?.find((item) => item.key === key)?.value
    return typeof value === 'string' && value.trim() ? value.trim() : null
  }
  const trial = setting(MAILTSK_TRIAL_KEY)
  const since = setting(MAILTSK_SINCE_KEY)
  return {
    active: setting(MAILTSK_ACTIVE_KEY) === 'oui',
    trial: trial && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trial) ? trial.toLowerCase() : null,
    live: setting(MAILTSK_LIVE_KEY) === 'oui',
    since: since && !Number.isNaN(Date.parse(since)) ? new Date(since).toISOString() : null,
  }
}

/** Plaquettes envoyées par e-mail pour un véhicule (numéro VO) : nombre, dont essais, et dernier envoi. */
export interface PlaquetteSends {
  sent: number
  trial: number
  lastAt: string | null
}

/** Envois de plaquettes par numéro VO. Serveur uniquement. */
export async function plaquetteSendsByRef(admin: Admin): Promise<Map<string, PlaquetteSends>> {
  const { data } = await admin.from('prospect_mails').select('vo_ref, trial, sent_at').eq('status', 'envoye').not('vo_ref', 'is', null).limit(5000)
  const map = new Map<string, PlaquetteSends>()
  for (const row of data ?? []) {
    const ref = row.vo_ref as string
    const entry = map.get(ref) ?? { sent: 0, trial: 0, lastAt: null }
    entry.sent++
    if (row.trial) entry.trial++
    const at = row.sent_at as string | null
    if (at && (!entry.lastAt || at > entry.lastAt)) entry.lastAt = at
    map.set(ref, entry)
  }
  return map
}
