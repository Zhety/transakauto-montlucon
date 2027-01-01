/**
 * Demande d'avis par e-mail : le commercial envoie au vendeur ou à l'acheteur
 * un lien vers une page du site (`/avis/<id>`) avec cinq étoiles. À 5 étoiles
 * la personne est conduite sur la fiche Google de l'agence pour y publier son
 * avis ; de 1 à 4, elle écrit un commentaire qui reste dans l'espace agence.
 * Module sans import serveur, utilisé aussi côté client.
 */
import { type AgencySale, type ReviewParty, buyerName } from './agency'
import { SITE } from './site'
import { brandModel } from './vehicle-name'

/** Réglage `agency_settings` : lien de la fiche Google où l'on publie un avis. Sans lui, aucune demande ne part. */
export const REVIEW_LINK_KEY = 'avis_google_lien'
/** Réglage `agency_settings` : « oui » ouvre l'envoi aux commerciaux. Avant cela, seul l'envoi d'essai fonctionne. */
export const REVIEW_ACTIVE_KEY = 'avis_demande_active'
/** Réglage `agency_settings` : adresses prévenues d'une note de 1 à 4 (séparées par des virgules). À défaut, celles du point du jour. */
export const REVIEW_ALERT_KEY = 'avis_alerte_destinataires'

/** Ligne de `review_requests` : un mail envoyé. */
export interface ReviewRequest {
  id: string
  created_at: string
  /** null : demande d'essai, sans vente. */
  sale_id: string | null
  party: ReviewParty
  email: string
  sent_by: string | null
  stars: number | null
  rated_at: string | null
  google_at: string | null
  comment: string | null
  comment_at: string | null
  /** Suivi : première ouverture du mail (image invisible) et de la page (clic sur le lien), et nombre de fois. */
  mail_opened_at: string | null
  mail_opens: number
  page_opened_at: string | null
  page_opens: number
  /** Alerte envoyée à l'agence pour une note de 1 à 4. */
  alerted_at: string | null
  /** Mail revenu « non remis » (avis de non-remise lu dans la boîte d'envoi), et motif en clair. */
  bounced_at: string | null
  bounce_reason: string | null
  /** Pièces jointes au mail du vendeur (certificat de cession, carte grise barrée) ; null si aucune. */
  documents: Array<{ id: string; kind: string; version: number }> | null
}

export const STAR_LEGENDS: Record<number, string> = { 1: 'Très déçu(e)', 2: 'Déçu(e)', 3: 'Moyen', 4: 'Bien', 5: 'Excellent !' }

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** Nom connu de la personne à qui la demande s'adresse, ou null si la vente ne le dit pas encore. */
export function partyName(sale: Pick<AgencySale, 'vendor_name' | 'buyer_first_name' | 'buyer_last_name'>, party: ReviewParty): string | null {
  return party === 'vendor' ? sale.vendor_name?.trim() || null : buyerName(sale)
}

export function reviewPageUrl(id: string): string {
  return `${SITE.url}/avis/${id}`
}

/** Image invisible du mail : son chargement signale l'ouverture. */
export function reviewPixelUrl(id: string): string {
  return `${SITE.url}/api/avis/ouverture/${id}`
}

const esc = (value: string) => value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/**
 * Le mail de demande d'avis. `firstName` : prénom de l'acheteur (le vendeur est
 * saisi en un seul champ « nom et prénom », on le salue sans prénom) ;
 * `sellerName` : prénom du commercial qui signe ; `documents` : libellés des
 * pièces jointes au mail du vendeur (le texte les annonce).
 */
export function reviewMail(input: { party: ReviewParty; vehicle: string; firstName: string | null; sellerName: string | null; link: string; pixel?: string; documents?: string[] }): { subject: string; text: string; html: string } {
  const hello = input.firstName ? `Bonjour ${input.firstName},` : 'Bonjour,'
  // Marque et modèle seulement : le nom saisi sur la vente peut être le titre complet de l'annonce.
  const vehicle = brandModel(input.vehicle)
  const thanks =
    input.party === 'vendor'
      ? `Merci de nous avoir confié la vente de votre ${vehicle}.`
      : `Merci de nous avoir fait confiance pour l'achat de votre ${vehicle}.`
  const documents = input.party === 'vendor' ? (input.documents ?? []) : []
  const attached = documents.length
    ? `Vous trouverez en pièces jointes ${documents.length > 1 ? 'les documents' : 'le document'} de la vente : ${documents.join(' et ')}. Conservez-${documents.length > 1 ? 'les' : 'le'} précieusement.`
    : null
  const ask = 'Votre avis nous aide à progresser et guide les automobilistes qui hésitent à nous confier leur projet. Il suffit de choisir une note : cela prend moins d’une minute.'
  const bye = 'Merci d’avance, et bonne route !'
  const signature = [input.sellerName, SITE.name].filter(Boolean).join(' · ')
  const reason = `Vous recevez ce message parce que vous avez ${input.party === 'vendor' ? 'vendu' : 'acheté'} un véhicule par l’intermédiaire de notre agence.`

  const subject = attached ? `Vos documents de vente et votre avis — ${SITE.name}` : `Votre avis sur ${SITE.name}`
  const text = [hello, '', thanks, '', ...(attached ? [attached, ''] : []), ask, '', `Donner mon avis : ${input.link}`, '', bye, signature, `${SITE.phoneDisplay} · ${SITE.address.street}, ${SITE.address.postalCode} ${SITE.address.city}`, '', reason].join('\n')

  const html = `
  <div style="background:#f5f9ff;padding:24px;font-family:Segoe UI,Helvetica,Arial,sans-serif">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e7f1;border-radius:14px;overflow:hidden">
      <div style="background:#000000;color:#ffffff;padding:22px 24px">
        <div style="font-size:21px;font-weight:700;letter-spacing:.16em;color:#ffffff;line-height:1">TRANSAK<span style="color:#ec008c;font-weight:300">AUTO</span></div>
        <div style="font-size:9px;font-weight:600;letter-spacing:.3em;color:#8e949d;margin-top:7px">MONTLU&Ccedil;ON &middot; CONSEIL-ACHAT-VENTE</div>
      </div>
      <div style="height:4px;background:#ec008c;font-size:0;line-height:0">&nbsp;</div>
      <div style="padding:26px 24px 8px;font-size:15px;line-height:1.6;color:#000000">
        <p style="margin:0 0 14px">${esc(hello)}</p>
        <p style="margin:0 0 14px">${esc(thanks)}</p>${attached ? `\n        <p style="margin:0 0 14px;padding:12px 14px;background:#f5f9ff;border-radius:10px">${esc(attached)}</p>` : ''}
        <p style="margin:0 0 22px">${esc(ask)}</p>
        <div style="text-align:center;margin:0 0 10px;font-size:30px;letter-spacing:6px;color:#fbbc04;line-height:1">&#9733;&#9733;&#9733;&#9733;&#9733;</div>
        <div style="text-align:center;margin:0 0 24px">
          <a href="${esc(input.link)}" style="display:inline-block;background:#ec008c;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:13px 30px;border-radius:999px">Donner mon avis</a>
        </div>
        <p style="margin:0 0 4px">${esc(bye)}</p>
        <p style="margin:0 0 18px"><strong>${esc(signature)}</strong><br><span style="color:#8e949d;font-size:13px">${esc(SITE.phoneDisplay)} &middot; ${esc(`${SITE.address.street}, ${SITE.address.postalCode} ${SITE.address.city}`)}</span></p>
      </div>
      <div style="padding:14px 24px 18px;border-top:1px solid #e2e7f1;font-size:12px;line-height:1.5;color:#8e949d">${esc(reason)}</div>
    </div>${input.pixel ? `\n    <img src="${esc(input.pixel)}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px">` : ''}
  </div>`
  return { subject, text, html }
}

/**
 * Alerte envoyée à l'agence quand une personne donne une note de 1 à 4 sur la
 * page d'avis : qui, pour quel véhicule, quelle note, et son commentaire s'il
 * est déjà écrit. Mail interne.
 */
export function badReviewAlert(input: { stars: number; party: ReviewParty; person: string | null; email: string; vehicle: string | null; sellerName: string | null; comment: string | null }): { subject: string; text: string; html: string } {
  const who = input.party === 'vendor' ? 'Vendeur' : 'Acheteur'
  const vehicle = input.vehicle?.trim() || 'Demande d’essai (aucune vente)'
  const subject = `Avis ${input.stars}/5 — ${vehicle}${input.comment ? ' — commentaire reçu' : ''}`
  const rows: Array<[string, string]> = [
    ['Note', `${input.stars}/5 (${STAR_LEGENDS[input.stars] ?? ''})`],
    [who, [input.person, input.email].filter(Boolean).join(' · ')],
    ['Véhicule', vehicle],
    ['Commercial', input.sellerName ?? '—'],
  ]
  const intro = input.comment ? 'Un commentaire vient d’être laissé sur la page d’avis. Il n’est pas publié.' : 'Une note de 1 à 4 vient d’être donnée sur la page d’avis. Rien n’est publié ; un commentaire peut suivre.'
  const text = [intro, '', ...rows.map(([key, value]) => `${key.padEnd(12)}: ${value}`), ...(input.comment ? ['', 'Commentaire :', input.comment] : []), '', `Espace agence : ${SITE.url.replace('https://', 'https://agence.')}`].join('\n')
  const html = `
  <div style="background:#f5f9ff;padding:24px;font-family:Segoe UI,Helvetica,Arial,sans-serif">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e7f1;border-radius:14px;overflow:hidden">
      <div style="background:#000000;color:#ffffff;padding:18px 24px;font-size:16px;font-weight:600">Avis ${input.stars}/5 <span style="color:#fbbc04;letter-spacing:2px">${'&#9733;'.repeat(input.stars)}</span><span style="color:#5b616b;letter-spacing:2px">${'&#9733;'.repeat(5 - input.stars)}</span></div>
      <div style="height:4px;background:#ec008c;font-size:0;line-height:0">&nbsp;</div>
      <div style="padding:20px 24px;font-size:14px;line-height:1.6;color:#000000">
        <p style="margin:0 0 14px">${esc(intro)}</p>
        <table style="border-collapse:collapse;width:100%">${rows
          .map(([key, value]) => `<tr><td style="padding:7px 12px 7px 0;border-bottom:1px solid #e2e7f1;color:#8e949d;font-size:13px;white-space:nowrap;vertical-align:top">${esc(key)}</td><td style="padding:7px 0;border-bottom:1px solid #e2e7f1;font-weight:500">${esc(value)}</td></tr>`)
          .join('')}</table>
        ${input.comment ? `<div style="margin-top:16px;padding:12px 14px;background:#f5f9ff;border-radius:10px;white-space:pre-wrap">${esc(input.comment)}</div>` : ''}
        <p style="margin:18px 0 0;font-size:13px"><a href="${esc(SITE.url.replace('https://', 'https://agence.'))}" style="color:#000">Ouvrir l’espace agence</a></p>
      </div>
    </div>
  </div>`
  return { subject, text, html }
}
