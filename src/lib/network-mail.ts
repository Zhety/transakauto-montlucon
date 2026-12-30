/**
 * Lecture des mails envoyés à l'agence par le site du réseau. Leur format est
 * fixe (formulaire du site) : aucune lecture par un modèle, une simple analyse
 * de texte. Module sans import serveur.
 *
 *   « ESTIMATION - MARQUE MODÈLE - Nom Prénom »  demande d'estimation d'un vendeur :
 *       une ligne par champ, « Libellé valeur » → lead du tableau ;
 *   « CONTACT - … »  question d'un acheteur sur une annonce : un libellé entre
 *       astérisques, sa valeur sur les lignes suivantes → lead « contact » ;
 *   autre objet : format inconnu.
 */
import { FUELS, GEARBOXES } from './lead'

/** Ligne à insérer dans `leads` (colonnes de la table), sans date ni identifiant. */
export interface NetworkLeadRow {
  intent: 'estimation' | 'contact'
  make: string | null
  model: string | null
  version: string | null
  year: number | null
  mileage_km: number | null
  fuel: string | null
  gearbox: string | null
  plate: string | null
  service_history: boolean | null
  first_name: string
  last_name: string | null
  email: string
  phone: string | null
  postal_code: string | null
  city: string | null
  message: string | null
  source: string
  utm: Record<string, string> | null
}

export type NetworkMail = { kind: 'estimation' | 'contact'; row: NetworkLeadRow } | { kind: 'inconnu'; reason: string }

export const NETWORK_SOURCE = 'Site du réseau transakauto.com'

/** Libellés du formulaire d'estimation, du plus long au plus court pour que « Nom » ne capte pas « Nombre de portes ». */
const LABELS = [
  'Année de mise en circulation',
  "Historique d'entretien",
  'Motif de la vente',
  'Boîte de vitesse',
  'Chevaux fiscaux',
  'Puissance moteur',
  'Nombre de portes',
  'Immatriculation',
  'Code postal',
  'Kilométrage',
  'Téléphone',
  'Finition',
  'Énergie',
  'Prénom',
  'E-mail',
  'Marque',
  'Modèle',
  'Photos',
  'Pays',
  'Nom',
] as const
type Label = (typeof LABELS)[number]

const SECTIONS = new Set(['Vendeur', 'Véhicule'])
const UTM_KEYS = /^(utm_(?:source|medium|campaign|term|content)|traffic_source|organic_source_str)\s+(.+)$/

const clean = (value: string | undefined) => (value ?? '').replace(/\*/g, '').replace(/\s+/g, ' ').trim()
const digits = (value: string | undefined) => (value ?? '').replace(/\D/g, '')
const capped = (value: string, max: number) => (value.length > max ? value.slice(0, max) : value)

/** « Essence / Électrique » → Hybride ; une énergie hors liste est gardée telle quelle dans le message. */
function fuelOf(value: string): (typeof FUELS)[number] | null {
  const text = value.toLowerCase()
  const electric = /[ée]lectrique/.test(text)
  if (electric && /essence|diesel|gazole/.test(text)) return /rechargeable/.test(text) ? 'Hybride rechargeable' : 'Hybride'
  if (/hybride/.test(text)) return /rechargeable/.test(text) ? 'Hybride rechargeable' : 'Hybride'
  if (electric) return 'Électrique'
  if (/gpl/.test(text)) return 'GPL'
  if (/diesel|gazole/.test(text)) return 'Diesel'
  if (/essence/.test(text)) return 'Essence'
  return null
}

/** Le formulaire écrit parfois le code postal comme un nombre (« 3,190 ») : on rétablit les cinq chiffres. */
function postalOf(value: string | undefined): string | null {
  const postal = digits(value)
  return postal && postal.length <= 5 ? postal.padStart(5, '0') : null
}

function gearboxOf(value: string): (typeof GEARBOXES)[number] | null {
  if (/auto/i.test(value)) return 'Automatique'
  if (/manu/i.test(value)) return 'Manuelle'
  return null
}

function parseEstimation(body: string): NetworkMail {
  const [form, tracking = ''] = body.split(/\nSource de la demande[^\n]*\n/)
  const fields = new Map<Label, string>()
  let current: Label | null = null
  let softWrap = false
  let photos = 0

  for (const raw of form.split('\n')) {
    const line = raw.trim()
    const label = LABELS.find((item) => line === item || line.startsWith(`${item} `))
    if (label && !fields.has(label)) {
      current = label
      fields.set(label, line.slice(label.length).trim())
    } else if (current === 'Photos') {
      if (line.startsWith('- ')) photos += 1
    } else if (current === 'Motif de la vente' && line && !SECTIONS.has(line)) {
      // Texte libre sur plusieurs lignes : un retour automatique (ligne finie par une espace) est recollé.
      fields.set(current, `${fields.get(current) ?? ''}${softWrap ? ' ' : '\n'}${line}`)
    } else if (SECTIONS.has(line)) {
      current = null
    }
    softWrap = raw.endsWith(' ')
  }

  const email = clean(fields.get('E-mail')).toLowerCase()
  const firstName = clean(fields.get('Prénom'))
  if (!firstName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { kind: 'inconnu', reason: 'prénom ou e-mail introuvable' }

  const year = Number(digits(fields.get('Année de mise en circulation')))
  const mileage = digits(fields.get('Kilométrage'))
  const energy = clean(fields.get('Énergie'))
  const fuel = energy ? fuelOf(energy) : null
  const history = clean(fields.get("Historique d'entretien"))
  const power = clean(fields.get('Puissance moteur'))
  const fiscal = clean(fields.get('Chevaux fiscaux'))
  const doors = clean(fields.get('Nombre de portes'))
  const motive = (fields.get('Motif de la vente') ?? '').replace(/\*/g, '').trim()

  const details = [
    energy && (!fuel || fuel.toLowerCase() !== energy.toLowerCase()) ? `Énergie : ${energy}` : '',
    power ? `Puissance : ${power}` : '',
    fiscal ? `Chevaux fiscaux : ${fiscal}` : '',
    doors ? `Portes : ${doors}` : '',
    history ? `Historique d'entretien : ${history}` : '',
  ].filter(Boolean)
  const message = [
    motive ? `Motif de la vente : ${motive}` : '',
    details.join(' · '),
    photos > 0 ? `${photos} photo${photos > 1 ? 's' : ''} jointe${photos > 1 ? 's' : ''} au mail reçu dans la boîte de l'agence.` : '',
  ]
    .filter(Boolean)
    .join('\n')

  const utm: Record<string, string> = {}
  for (const raw of tracking.split('\n')) {
    const match = UTM_KEYS.exec(raw.trim())
    if (match && !(match[1] in utm)) utm[match[1]] = capped(match[2].trim(), 200)
  }

  return {
    kind: 'estimation',
    row: {
      intent: 'estimation',
      make: capped(clean(fields.get('Marque')), 40) || null,
      model: capped(clean(fields.get('Modèle')), 60) || null,
      version: capped(clean(fields.get('Finition')), 80) || null,
      year: year >= 1950 && year <= 2100 ? year : null,
      mileage_km: mileage ? Number(mileage) : null,
      fuel,
      gearbox: gearboxOf(clean(fields.get('Boîte de vitesse'))),
      plate: capped(clean(fields.get('Immatriculation')).toUpperCase(), 12) || null,
      service_history: /^complet/i.test(history) ? true : /^aucun/i.test(history) ? false : null,
      first_name: capped(firstName, 60),
      last_name: capped(clean(fields.get('Nom')), 60) || null,
      email: capped(email, 160),
      phone: clean(fields.get('Téléphone')).replace(/\s+/g, '') || null,
      postal_code: postalOf(fields.get('Code postal')),
      city: null,
      message: message ? capped(message, 2000) : null,
      source: NETWORK_SOURCE,
      utm: Object.keys(utm).length ? utm : null,
    },
  }
}

/** Formulaire de contact : « *Libellé* » sur une ligne, la valeur sur les suivantes, jusqu'au libellé suivant. */
function parseContact(body: string): NetworkMail {
  const fields = new Map<string, string>()
  let current: string | null = null
  let softWrap = false
  for (const raw of body.split('\n')) {
    const line = raw.trim()
    const label = /^\*([^*]+)\*$/.exec(line)
    if (label) {
      current = label[1].replace(/\s*\(HandL\)$/, '').trim()
      if (fields.has(current)) current = null
      else fields.set(current, '')
    } else if (current && line) {
      const before = fields.get(current) ?? ''
      fields.set(current, before ? `${before}${softWrap ? ' ' : '\n'}${line}` : line)
    }
    softWrap = raw.endsWith(' ')
  }

  const email = clean(fields.get('E-mail')).toLowerCase()
  const firstName = clean(fields.get('Prénom'))
  if (!firstName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { kind: 'inconnu', reason: 'prénom ou e-mail introuvable' }

  // « CUPRA FORMENTOR VZ 245ch … » avec le type « FORMENTOR » → marque CUPRA, modèle FORMENTOR, le reste en version.
  const listing = clean(fields.get('Nom véhicule'))
  const type = clean(fields.get('Type véhicule'))
  const at = type ? listing.toUpperCase().indexOf(type.toUpperCase()) : -1
  const make = at > 0 ? listing.slice(0, at).trim() : ''
  const version = at >= 0 ? listing.slice(at + type.length).replace(/^[\s-]+/, '') : listing

  const subject = clean(fields.get('Sujet de votre demande')).replace(/\s*-\s*ID\s*:\s*$/i, '')
  const text = (fields.get('Message') ?? '').trim()
  const message = [text, subject ? `Sujet : ${subject}` : '', listing ? `Annonce : ${listing}` : ''].filter(Boolean).join('\n')

  const utm: Record<string, string> = {}
  for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'traffic_source', 'organic_source_str']) {
    const value = clean(fields.get(key))
    if (value) utm[key] = capped(value, 200)
  }

  return {
    kind: 'contact',
    row: {
      intent: 'contact',
      make: capped(make, 40) || null,
      model: capped(type, 60) || null,
      version: capped(version, 80) || null,
      year: null,
      mileage_km: null,
      fuel: null,
      gearbox: null,
      plate: null,
      service_history: null,
      first_name: capped(firstName, 60),
      last_name: capped(clean(fields.get('Nom')), 60) || null,
      email: capped(email, 160),
      phone: clean(fields.get('Téléphone')).replace(/\s+/g, '') || null,
      postal_code: postalOf(fields.get('Code Postal')),
      city: capped(clean(fields.get('Ville')), 80) || null,
      message: message ? capped(message, 2000) : null,
      source: NETWORK_SOURCE,
      utm: Object.keys(utm).length ? utm : null,
    },
  }
}

/** Ce que contient un mail du site du réseau. */
export function parseNetworkMail(subject: string, body: string): NetworkMail {
  const title = subject.trim()
  if (/^ESTIMATION\b/i.test(title)) return parseEstimation(body.replace(/\r\n/g, '\n'))
  if (/^CONTACT\b/i.test(title)) return parseContact(body.replace(/\r\n/g, '\n'))
  return { kind: 'inconnu', reason: 'objet non reconnu' }
}
