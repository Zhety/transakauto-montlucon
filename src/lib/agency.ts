/**
 * Section « Agence » : types des tables `agency_*` et règles de calcul d'une
 * vente. Les formules sont celles de l'agence, centralisées ici pour que le
 * formulaire, les récapitulatifs et le tableau de bord donnent le même chiffre.
 */

export const AGENCY_ROLES = [
  { key: 'admin', label: 'Administrateur', help: 'Voit toutes les ventes, les charges et la rentabilité' },
  { key: 'referent', label: 'Référent', help: 'Voit les ventes, les pièces et les chiffres de toute l’équipe, sans les charges ni la rentabilité ; ne valide pas les pièces' },
  { key: 'commercial', label: 'Commercial', help: 'Saisit ses ventes et suit son chiffre' },
] as const

export type AgencyRole = (typeof AGENCY_ROLES)[number]['key']

export const ROLE_LABEL: Record<AgencyRole, string> = Object.fromEntries(AGENCY_ROLES.map((role) => [role.key, role.label])) as Record<AgencyRole, string>

/** Voit toute l'équipe (ventes, pièces, rendez-vous, objectifs, contrôles en lecture) : administrateur ou référent. */
export function seesTeam(user: Pick<AgencyUser, 'role'>): boolean {
  return user.role === 'admin' || user.role === 'referent'
}

/** Vend des véhicules : tout le monde sauf l'administrateur (un référent est aussi un commercial). */
export function isSeller(user: Pick<AgencyUser, 'role'>): boolean {
  return user.role !== 'admin'
}

export interface AgencyUser {
  id: string
  /**
   * Adresse du compte qui se connecte : Gmail (connexion Google) ou adresse
   * technique `username@LOGIN_DOMAIN` (identifiant + mot de passe) ;
   * `null` = pas de connexion, un admin saisit ses ventes.
   */
  email: string | null
  /** Identifiant « prenom.nom » de la connexion par mot de passe. */
  username: string | null
  /** Compte Supabase Auth créé pour l'identifiant, supprimé avec le membre. */
  auth_id: string | null
  /** Fiche `members` du tableau des leads reliée à ce compte : la personne ouvre le tableau avec son identifiant ou son adresse Google. */
  member_id: string | null
  first_name: string
  last_name: string | null
  role: AgencyRole
  active: boolean
  created_at: string
}

/** Domaine des adresses techniques derrière les identifiants. */
export const LOGIN_DOMAIN = 'agence.transakautomontlucon.com'
export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{1,62}$/

/** Adresse technique du compte auth d'un identifiant. */
export function loginEmail(username: string): string {
  return `${username}@${LOGIN_DOMAIN}`
}

/** Ce que la personne tape pour se connecter → adresse attendue par Supabase. */
export function loginToEmail(login: string): string {
  const value = login.trim().toLowerCase()
  return value.includes('@') ? value : loginEmail(value)
}

/** `prenom.nom` sans accents ni espaces, à partir du prénom et du nom. */
export function suggestUsername(firstName: string, lastName: string): string {
  const part = (value: string) =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
  return [part(firstName), part(lastName)].filter(Boolean).join('.')
}

export type LoginMode = 'identifiant' | 'google' | 'aucune'

export function loginMode(user: Pick<AgencyUser, 'email' | 'username'>): LoginMode {
  if (user.username) return 'identifiant'
  return user.email ? 'google' : 'aucune'
}

/** Ce qui identifie la personne à la connexion : identifiant, Gmail, ou rien. */
export function loginLabel(user: Pick<AgencyUser, 'email' | 'username'>): string | null {
  return user.username ?? user.email
}

export function agencyUserName(user: Pick<AgencyUser, 'first_name' | 'last_name'>): string {
  return [user.first_name, user.last_name].filter(Boolean).join(' ')
}

/** Ligne de `agency_sales`. PostgREST renvoie les `numeric` en nombres. */
export interface AgencySale {
  id: string
  seller_id: string
  /** Date ISO `AAAA-MM-JJ`. */
  sold_at: string
  vehicle: string
  plate: string | null
  /** Numéro VO du véhicule sur le site annonces (relie la vente à la fiche, aux plaquettes, à l'historique). */
  source_ref: string | null
  /** Date ISO de première mise en circulation ; en dessous de 4 ans à la vente, pas de contrôle technique exigé. Null = inconnue (CT exigé). */
  first_registration: string | null
  /** Vente déclarée sans contrôle technique par le commercial (vente à un professionnel, véhicule de collection…) : avec `no_ct_reason`, la pièce compte au vert. */
  no_ct: boolean
  no_ct_reason: string | null
  /** Vente sans garantie, déclarée par le commercial : la pièce « contrat de garantie » n'est pas demandée. */
  no_warranty: boolean
  road_fees_ttc: number
  intermediation_ttc: number
  warranty_extension: number
  warranty_cost: number
  cleaning_cost: number
  cash_sentinel_cost: number
  comment: string | null
  /** Acheteur du véhicule. */
  buyer_last_name: string | null
  buyer_first_name: string | null
  /** Numéro et rue. */
  buyer_street: string | null
  buyer_postal_code: string | null
  buyer_city: string | null
  /** Calculée par la base : « rue, code postal ville ». */
  buyer_address: string | null
  /** Ce que touche le propriétaire : le prix de l'attestation de vente. Sur le bon de réservation, « prix du véhicule seul » = net vendeur + intermédiation TTC, et « frais d'agence » = mise à la route. */
  net_seller_price: number | null
  /** Vendeur du véhicule (le propriétaire, pas le commercial). */
  vendor_name: string | null
  vendor_street: string | null
  vendor_postal_code: string | null
  vendor_city: string | null
  /** Calculée par la base : « rue, code postal ville ». */
  vendor_address: string | null
  /** Vente de l'historique : aucun dossier de pièces exigé, pas de contrôle. */
  docs_exempt: boolean
  /** Vente scindée : second commercial (entrée du mandat / sortie), commission partagée en deux. */
  split_with: string | null
  /** Brouillon : saisie commencée, comptée nulle part, pièces vérifiées à la validation. */
  draft: boolean
  /** Avis Google du vendeur (propriétaire) : étoiles 1 à 5, commentaire recopié, date de saisie. */
  vendor_review_stars: number | null
  vendor_review_text: string | null
  vendor_review_at: string | null
  /** Avis Google de l'acheteur. */
  buyer_review_stars: number | null
  buyer_review_text: string | null
  buyer_review_at: string | null
  /** Carte grise faite via Eplaque : numéro de dossier pour le suivi, date de clôture (carte grise reçue). */
  eplaque: boolean
  eplaque_ref: string | null
  eplaque_done_at: string | null
  /** Vente « facturée / terminée » : posé par un administrateur (date, auteur). Aucun effet sur les chiffres. */
  invoiced_at: string | null
  invoiced_by: string | null
  /** Adresses e-mail du vendeur et de l'acheteur, pour la demande d'avis. */
  vendor_email: string | null
  buyer_email: string | null
  /** Demande d'avis par e-mail : date du dernier envoi, et dernière note donnée sur la page du site (1 à 5). */
  vendor_review_asked_at: string | null
  buyer_review_asked_at: string | null
  /** Le dernier mail de demande d'avis est revenu « non remis » : adresse à corriger. */
  vendor_review_bounced_at: string | null
  buyer_review_bounced_at: string | null
  vendor_feedback_stars: number | null
  buyer_feedback_stars: number | null
  created_at: string
  updated_at: string
}

// --- Avis Google et objectifs ----------------------------------------------

export type ReviewParty = 'vendor' | 'buyer'
export const REVIEW_PARTIES: ReviewParty[] = ['vendor', 'buyer']
export const REVIEW_PARTY_LABEL: Record<ReviewParty, string> = { vendor: 'Vendeur', buyer: 'Acheteur' }
/** Objectif : la moitié des avis possibles (deux par vente : vendeur et acheteur). */
export const REVIEW_TARGET = 0.5
export const REVIEWS_PER_SALE = 2
/** Objectif : une vente sur trois avec extension de garantie (objectif fixé le 15/12/2026). */
export const WARRANTY_TARGET = 0.3

/** Nombre de garanties (ou d'avis) qu'il manque pour atteindre un objectif, 0 s'il est atteint. */
export function missingForTarget(count: number, total: number, target: number): number {
  return Math.max(0, Math.ceil(total * target - 1e-9) - count)
}

export type ReviewFields = Pick<AgencySale, 'vendor_review_stars' | 'vendor_review_text' | 'vendor_review_at' | 'buyer_review_stars' | 'buyer_review_text' | 'buyer_review_at'>

export function reviewOf(sale: ReviewFields, party: ReviewParty): { stars: number; text: string | null; at: string | null } | null {
  const stars = party === 'vendor' ? sale.vendor_review_stars : sale.buyer_review_stars
  if (!stars) return null
  return { stars, text: party === 'vendor' ? sale.vendor_review_text : sale.buyer_review_text, at: party === 'vendor' ? sale.vendor_review_at : sale.buyer_review_at }
}

/** Nombre d'avis obtenus sur une vente : 0, 1 ou 2. */
export function reviewCount(sale: ReviewFields): number {
  return REVIEW_PARTIES.filter((party) => reviewOf(sale, party)).length
}

export interface RatioStat {
  /** Numérateur (obtenu). */
  count: number
  /** Dénominateur (possible). */
  total: number
  /** 0–1, ou null sans dénominateur. */
  rate: number | null
}

function ratio(count: number, total: number): RatioStat {
  return { count, total, rate: total > 0 ? count / total : null }
}

/** Avis Google : obtenus sur deux par vente (brouillons exclus). */
export function reviewStat(sales: (ReviewFields & Pick<AgencySale, 'draft'>)[]): RatioStat & { target: number; averageStars: number | null } {
  const counted = sales.filter((sale) => !sale.draft)
  const stars = counted.flatMap((sale) => REVIEW_PARTIES.map((party) => reviewOf(sale, party)?.stars ?? 0).filter(Boolean))
  const stat = ratio(counted.reduce((sum, sale) => sum + reviewCount(sale), 0), counted.length * REVIEWS_PER_SALE)
  return { ...stat, target: Math.ceil(stat.total * REVIEW_TARGET), averageStars: stars.length ? stars.reduce((a, b) => a + b, 0) / stars.length : null }
}

/** Ventes avec une extension de garantie vendue (case « Extension de garantie » renseignée, > 0), sur les ventes comptées. */
export function warrantyStat(sales: Pick<AgencySale, 'warranty_extension' | 'draft'>[]): RatioStat & { target: number } {
  const counted = sales.filter((sale) => !sale.draft)
  const stat = ratio(counted.filter((sale) => Number(sale.warranty_extension) > 0).length, counted.length)
  return { ...stat, target: Math.ceil(stat.total * WARRANTY_TARGET - 1e-9) }
}

/** Dossiers Eplaque (carte grise via Eplaque) sur les ventes comptées : nombre, part, en cours / terminés. */
export function eplaqueStat(sales: Pick<AgencySale, 'eplaque' | 'eplaque_done_at' | 'draft'>[]): RatioStat & { done: number; open: number } {
  const counted = sales.filter((sale) => !sale.draft)
  const dossiers = counted.filter((sale) => sale.eplaque)
  const done = dossiers.filter((sale) => sale.eplaque_done_at).length
  return { ...ratio(dossiers.length, counted.length), done, open: dossiers.length - done }
}

/** Entrées en mandat sur les RDV call center dont l'issue est connue (oui ou non). */
export function mandateStat(appointments: Pick<AgencyAppointment, 'mandate'>[]): RatioStat & { pending: number } {
  const decided = appointments.filter((item) => item.mandate !== null)
  return { ...ratio(decided.filter((item) => item.mandate === true).length, decided.length), pending: appointments.length - decided.length }
}

export function formatRate(rate: number | null): string {
  return rate === null ? '—' : `${Math.round(rate * 100)} %`
}

/** « Prénom NOM » de l'acheteur, ou null si rien n'est renseigné. */
export function buyerName(sale: Pick<AgencySale, 'buyer_first_name' | 'buyer_last_name'>): string | null {
  const name = [sale.buyer_first_name?.trim(), sale.buyer_last_name?.trim().toUpperCase()].filter(Boolean).join(' ')
  return name || null
}

/** Vérification d'un justificatif par l'agent « factures » du Mac. */
export type CheckStatus = 'en_attente' | 'en_cours' | 'conforme' | 'ecart' | 'doute' | 'illisible' | 'erreur'

export const CHECK_STATUS_LABEL: Record<CheckStatus, string> = {
  en_attente: 'En attente de vérification',
  en_cours: 'Vérification en cours',
  conforme: 'Conforme au document',
  ecart: 'Écart avec le document',
  doute: 'Doute, à contrôler',
  illisible: 'Document illisible',
  erreur: 'Vérification en erreur',
}

export type CheckFieldStatus = 'ok' | 'ecart' | 'doute' | 'absent'

/** Un point de comparaison vente saisie ↔ document. */
export interface DocumentCheckItem {
  field: string
  label: string
  entered: string
  found: string | null
  status: CheckFieldStatus
  note?: string | null
}

/** Sortie de l'agent, telle qu'enregistrée dans `check_result`. */
export interface DocumentCheckResult {
  verdict: 'conforme' | 'ecart' | 'doute' | 'illisible'
  documentType: string
  summary: string
  checks: DocumentCheckItem[]
  /** Ce que l'agent a lu dans le document, pour le contrôle visuel. */
  extracted: { vehicle: string | null; plate: string | null; date: string | null; totalTtc: number | null; lines: string[] }
}

/** Ligne de `agency_sale_documents`. */
export interface AgencySaleDocument {
  id: string
  sale_id: string
  uploaded_by: string | null
  kind: DocumentKind
  filename: string
  storage_path: string
  size_bytes: number
  created_at: string
  check_status: CheckStatus
  check_result: DocumentCheckResult | null
  check_error: string | null
  checked_at: string | null
  reviewed_at: string | null
  reviewed_by: string | null
  review_note: string | null
  /** Précision d'un admin pour l'agent (pourquoi il lit mal la pièce), reprise à chaque vérification. */
  check_hint: string | null
  /** Numéro de dépôt de ce type de pièce sur la vente : 1 au premier dépôt, puis 2, 3… à chaque remplacement. */
  version: number
  /** Renseigné quand la pièce a été remplacée ou retirée : elle reste en historique, ce n'est plus la pièce courante. */
  replaced_at: string | null
  replaced_by: string | null
}

/** La pièce courante (ni remplacée ni retirée). */
export function isCurrent(doc: Pick<AgencySaleDocument, 'replaced_at'>): boolean {
  return !doc.replaced_at
}

/** Pièce déposée plusieurs fois : la version courante n'est pas la première. */
export function redeposited(doc: Pick<AgencySaleDocument, 'version' | 'replaced_at'>): boolean {
  return isCurrent(doc) && doc.version > 1
}

/**
 * Une pièce demande l'œil d'un admin : écart, doute, illisible, erreur, ou
 * pièce déposée plusieurs fois par le commercial, et pas encore vue.
 */
export function needsReview(doc: Pick<AgencySaleDocument, 'check_status' | 'reviewed_at' | 'version' | 'replaced_at'>): boolean {
  if (!isCurrent(doc) || doc.reviewed_at) return false
  return REVIEW_STATUSES.includes(doc.check_status) || doc.version > 1
}

export const REVIEW_STATUSES: CheckStatus[] = ['ecart', 'doute', 'illisible', 'erreur']

/** Types de pièces du dossier de vente. Les sept premiers sont obligatoires sur toutes les ventes (contrôle technique et contrat de garantie compris). */
export type DocumentKind = 'bon_reservation' | 'attestation_vente' | 'infos_vente' | 'cession' | 'carte_grise' | 'controle_technique' | 'garantie' | 'autre'

export const REQUIRED_KINDS: Exclude<DocumentKind, 'autre'>[] = ['bon_reservation', 'attestation_vente', 'infos_vente', 'cession', 'carte_grise', 'controle_technique', 'garantie']

export const DOCUMENT_KIND_LABEL: Record<DocumentKind, string> = {
  bon_reservation: 'Bon de réservation',
  attestation_vente: 'Attestation de vente',
  infos_vente: 'Informations relatives à la vente',
  cession: 'Certificat de cession',
  carte_grise: 'Carte grise barrée',
  controle_technique: 'Contrôle technique',
  garantie: 'Contrat de garantie',
  autre: 'Autre pièce',
}

/** Libellé court pour les en-têtes de colonnes. */
export const DOCUMENT_KIND_SHORT: Record<DocumentKind, string> = {
  bon_reservation: 'Résa',
  attestation_vente: 'Attest.',
  infos_vente: 'Infos',
  cession: 'Cession',
  carte_grise: 'CG',
  controle_technique: 'CT',
  garantie: 'Garantie',
  autre: 'Autres',
}

/** « NOM DU DOC » dans le nom de fichier normalisé. */
const DOCUMENT_KIND_FILE: Record<Exclude<DocumentKind, 'autre'>, string> = {
  bon_reservation: 'BON DE RESERVATION',
  attestation_vente: 'ATTESTATION DE VENTE',
  infos_vente: 'INFORMATIONS VENTE',
  cession: 'CESSION',
  carte_grise: 'CARTE GRISE BARREE',
  controle_technique: 'CONTROLE TECHNIQUE',
  garantie: 'CONTRAT DE GARANTIE',
}

/** Les pièces sont exigées pour toutes les ventes saisies dans l'espace (ouvert en novembre 2026). */
export const DOCS_REQUIRED_FROM = '2000-01-01'

type WarrantyScope = Pick<AgencySale, 'warranty_extension' | 'warranty_cost' | 'sold_at' | 'first_registration' | 'no_ct' | 'no_ct_reason' | 'no_warranty'>
type DossierScope = Pick<AgencySale, 'sold_at' | 'docs_exempt'> & WarrantyScope

export type RequiredKind = Exclude<DocumentKind, 'autre'>

export function docsRequired(sale: Pick<AgencySale, 'sold_at' | 'docs_exempt'>): boolean {
  return !sale.docs_exempt && sale.sold_at >= DOCS_REQUIRED_FROM
}

/** Une garantie a été vendue : prix de vente et prix d'achat renseignés. */
export function hasWarranty(sale: Pick<AgencySale, 'warranty_extension' | 'warranty_cost'>): boolean {
  return Number(sale.warranty_extension) > 0 && Number(sale.warranty_cost) > 0
}

/** Âge (en années) à partir duquel un véhicule passe au contrôle technique : en dessous, la pièce n'existe pas. */
export const CT_AGE_YEARS = 4

/** Le contrôle technique est exigé sauf si le véhicule a moins de 4 ans à la date de vente (date de mise en circulation connue). */
export function ctRequired(sale: Pick<AgencySale, 'sold_at' | 'first_registration'>): boolean {
  if (!sale.first_registration || !sale.sold_at) return true
  const [year, month, day] = sale.first_registration.slice(0, 10).split('-').map(Number)
  if (!year || !month || !day) return true
  const fourth = `${String(year + CT_AGE_YEARS).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  return sale.sold_at.slice(0, 10) >= fourth
}

/** Vente déclarée sans contrôle technique par le commercial, justification à l'appui : la pièce « contrôle technique » reste exigée mais compte au vert (16/12/2026). Sans justification, la case ne vaut rien. */
export function ctWaived(sale: Pick<AgencySale, 'no_ct' | 'no_ct_reason'>): boolean {
  return Boolean(sale.no_ct && sale.no_ct_reason && sale.no_ct_reason.trim())
}

/** Pièces exigées pour cette vente : les sept, quelle que soit la date et même sans extension de garantie vendue (demande de Théo, 14/12/2026) ; le contrôle technique saute pour un véhicule de moins de 4 ans (15/12/2026) ; le contrat de garantie saute quand le commercial coche « vente sans garantie » (21/12/2026). */
export function requiredKinds(sale: WarrantyScope): RequiredKind[] {
  const ct = ctRequired(sale)
  return REQUIRED_KINDS.filter((kind) => (kind !== 'controle_technique' || ct) && (kind !== 'garantie' || !sale.no_warranty))
}

/** Une pièce exigée compte comme fournie : déposée, ou contrôle technique justifié absent. */
export function kindProvided(sale: WarrantyScope, docs: AgencySaleDocument[] | undefined, kind: RequiredKind): boolean {
  return Boolean(documentOfKind(docs, kind)) || (kind === 'controle_technique' && ctWaived(sale))
}

/** Feu d'une pièce exigée : celui du document déposé, vert pour un contrôle technique justifié absent. */
export function kindLight(sale: WarrantyScope, docs: AgencySaleDocument[] | undefined, kind: RequiredKind): Light {
  const doc = documentOfKind(docs, kind)
  if (!doc && kind === 'controle_technique' && ctWaived(sale)) return 'vert'
  return documentLight(doc)
}

/** La pièce courante d'un type donné (les versions remplacées sont ignorées). */
export function documentOfKind(docs: AgencySaleDocument[] | undefined, kind: DocumentKind): AgencySaleDocument | null {
  const found = (docs ?? []).filter((doc) => doc.kind === kind && isCurrent(doc)).sort((a, b) => b.created_at.localeCompare(a.created_at))
  return found[0] ?? null
}

/** Les versions remplacées ou retirées d'un type de pièce, de la plus récente à la plus ancienne. */
export function documentHistory(docs: AgencySaleDocument[] | undefined, saleId: string, kind: DocumentKind): AgencySaleDocument[] {
  if (kind === 'autre') return []
  return (docs ?? []).filter((doc) => doc.sale_id === saleId && doc.kind === kind && !isCurrent(doc)).sort((a, b) => b.version - a.version || b.created_at.localeCompare(a.created_at))
}

export function missingKinds(sale: WarrantyScope, docs: AgencySaleDocument[] | undefined): RequiredKind[] {
  return requiredKinds(sale).filter((kind) => !kindProvided(sale, docs, kind))
}

/** Dossier complet : toutes les pièces exigées déposées (ou vente antérieure à l'obligation). */
export function dossierComplete(sale: DossierScope, docs: AgencySaleDocument[] | undefined): boolean {
  return !docsRequired(sale) || missingKinds(sale, docs).length === 0
}

/** Pièces exigées au vert : conformes selon l'agent, contrôlées par un admin, ou contrôle technique justifié absent. */
export function greenKinds(sale: WarrantyScope, docs: AgencySaleDocument[] | undefined): RequiredKind[] {
  return requiredKinds(sale).filter((kind) => kindLight(sale, docs, kind) === 'vert')
}

/** Dossier validé : toutes les pièces exigées au vert. La commission ne s'affiche qu'à ce moment-là. */
export function dossierValidated(sale: DossierScope, docs: AgencySaleDocument[] | undefined): boolean {
  return !docsRequired(sale) || greenKinds(sale, docs).length === requiredKinds(sale).length
}

/** Feu d'une pièce : vert = conforme ou contrôlée, jaune = à contrôler, rouge = absente, gris = en attente de l'agent. */
export type Light = 'vert' | 'jaune' | 'rouge' | 'gris'

export function documentLight(doc: Pick<AgencySaleDocument, 'check_status' | 'reviewed_at' | 'version'> | null | undefined): Light {
  if (!doc) return 'rouge'
  if (doc.reviewed_at) return 'vert'
  // Déposée plusieurs fois : un admin doit regarder, même si l'agent la trouve conforme.
  if (doc.version > 1) return 'jaune'
  if (doc.check_status === 'conforme') return 'vert'
  if (doc.check_status === 'en_attente' || doc.check_status === 'en_cours') return 'gris'
  return 'jaune'
}

export const LIGHT_LABEL: Record<Light, string> = {
  vert: 'Conforme',
  jaune: 'À contrôler',
  rouge: 'Pièce manquante',
  gris: 'En attente de vérification',
}

function asciiUpper(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
}

/**
 * Nom de fichier normalisé d'une pièce : `AAAAMMJJ_AA123AB_MARQUE_MODELE_NOM DU DOC.pdf`.
 * Pour une « autre pièce », le nom d'origine (nettoyé) sert de NOM DU DOC.
 */
export function documentFilename(sale: Pick<AgencySale, 'sold_at' | 'plate' | 'vehicle'>, kind: DocumentKind, original = 'DOCUMENT'): string {
  const date = sale.sold_at.replace(/-/g, '')
  const plate = asciiUpper(sale.plate ?? '').replace(/[^A-Z0-9]/g, '') || 'SANS-IMMAT'
  const vehicle = asciiUpper(sale.vehicle).replace(/[^A-Z0-9.]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'VEHICULE'
  const name =
    kind === 'autre'
      ? asciiUpper(original.replace(/\.[a-z0-9]{2,5}$/i, '')).replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || 'DOCUMENT'
      : DOCUMENT_KIND_FILE[kind]
  return `${date}_${plate}_${vehicle}_${name}.pdf`
}

/** Ligne de `agency_costs`. `month` et `end_month` sont des premiers du mois. */
export interface AgencyCost {
  id: string
  label: string
  amount_ht: number
  recurring: boolean
  month: string
  end_month: string | null
  created_at: string
}

/** Rendez-vous pris par le call center pour un commercial. */
export interface AgencyAppointment {
  id: string
  seller_id: string
  /** Date et heure du rendez-vous (ISO). */
  scheduled_at: string
  prospect_name: string
  phone: string | null
  vehicle: string | null
  /** Entré mandat : null = pas encore renseigné, true = oui, false = non (un rappel est alors fixé). */
  mandate: boolean | null
  comment: string | null
  /** Date du rappel du prospect quand il n'est pas entré mandat ; affichée sur les tableaux de bord. */
  callback_at: string | null
  /** Rappel effectué (le commercial l'a coché). */
  callback_done_at: string | null
  created_at: string
  updated_at: string
}

/** Réglages de l'agence (table `agency_settings`, clé / valeur). */
export interface AgencySettings {
  /** Prix HT facturé par le call center pour un rendez-vous (le « lead commercial » des relevés de commissionnement). */
  call_center_rdv_price_ht: number
  /** Relevés de commissionnement : nombre de vendeurs entre lesquels se partage le pack Leboncoin. */
  commission_sellers_count: number
  /** Pack vitrine Leboncoin mensuel, HT. */
  leboncoin_pack_ht: number
}

export const SETTINGS_DEFAULTS: AgencySettings = { call_center_rdv_price_ht: 0, commission_sellers_count: 3, leboncoin_pack_ht: 0 }

export function parseSettings(rows: { key: string; value: string }[] | null | undefined): AgencySettings {
  const map = new Map((rows ?? []).map((row) => [row.key, row.value]))
  const positive = (key: keyof AgencySettings) => {
    const value = Number(map.get(key))
    return Number.isFinite(value) && value >= 0 ? value : SETTINGS_DEFAULTS[key]
  }
  return {
    call_center_rdv_price_ht: positive('call_center_rdv_price_ht'),
    commission_sellers_count: positive('commission_sellers_count'),
    leboncoin_pack_ht: positive('leboncoin_pack_ht'),
  }
}

/** Rappels à faire : prospects pas entrés mandat, avec une date, pas encore rappelés ; du plus urgent au plus lointain. */
export function pendingCallbacks<T extends Pick<AgencyAppointment, 'mandate' | 'callback_at' | 'callback_done_at'>>(appointments: T[]): T[] {
  return appointments.filter((item) => item.mandate === false && item.callback_at && !item.callback_done_at).sort((a, b) => a.callback_at!.localeCompare(b.callback_at!))
}

export type CallbackUrgency = 'retard' | 'aujourdhui' | 'bientot' | 'plus_tard'

/** Urgence d'un rappel par rapport à maintenant : en retard, aujourd'hui, dans la semaine, plus tard. */
export function callbackUrgency(iso: string, now = new Date()): CallbackUrgency {
  const when = new Date(iso)
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const endOfToday = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000)
  if (when < startOfToday) return 'retard'
  if (when < endOfToday) return 'aujourdhui'
  if (when < new Date(startOfToday.getTime() + 7 * 24 * 60 * 60 * 1000)) return 'bientot'
  return 'plus_tard'
}

export const CALLBACK_URGENCY_LABEL: Record<CallbackUrgency, string> = { retard: 'En retard', aujourdhui: "Aujourd'hui", bientot: 'Cette semaine', plus_tard: 'Plus tard' }

/** Part du commercial sur un rendez-vous call center (le reste est une charge de l'agence). */
export const CALL_CENTER_AGENT_SHARE = 0.4

/** Mois `AAAA-MM` d'un rendez-vous, en heure locale. */
export function appointmentMonth(appointment: Pick<AgencyAppointment, 'scheduled_at'>): string {
  return monthKey(new Date(appointment.scheduled_at))
}

/** Facturation call center d'un lot de rendez-vous : total HT, part commerciaux (40 %), part agence (60 %). */
export function callCenterCost(count: number, priceHt: number): { count: number; total: number; agent: number; agency: number } {
  const total = count * priceHt
  return { count, total, agent: total * CALL_CENTER_AGENT_SHARE, agency: total * (1 - CALL_CENTER_AGENT_SHARE) }
}

/** Taux et constantes de l'agence. */
export const VAT = 1.2
export const AGENT_SHARE = 0.4
export const TCA_RATE = 0.18
export const DEFAULT_CASH_SENTINEL = 36
/** Redevance du réseau : 7 % du chiffre d'affaires TTC, ramenée en HT. */
export const ROYALTY_RATE = 0.07

/** Redevance HT d'un mois : total TTC encaissé × 7 % / 1,2. */
export function royaltyHt(totalTtc: number): number {
  return (n(totalTtc) * ROYALTY_RATE) / VAT
}

/** Montants d'une vente, avant calcul. */
export type SaleAmounts = Pick<
  AgencySale,
  'road_fees_ttc' | 'intermediation_ttc' | 'warranty_extension' | 'warranty_cost' | 'cleaning_cost' | 'cash_sentinel_cost'
>

export interface SaleFigures {
  /** Facturé au client TTC : mise à la route + intermédiation + extension de garantie. */
  totalTtc: number
  /** Mise à la route TTC + intermédiation TTC (base de la redevance). */
  feesTtc: number
  intermediationHt: number
  roadFeesHt: number
  /** Extension de garantie − coût garantie ; 0 si aucune extension vendue. */
  warrantyMargin: number
  /** Taxe sur la marge garantie (18 %). */
  tca: number
  cashSentinel: number
  cleaning: number
  /** Chiffre d'affaires HT : intermédiation HT + mise à la route HT + marge garantie. */
  revenueHt: number
  /** TCA + achat garantie + cash sentinel. */
  deductions: number
  agentCommission: number
  agencyCommission: number
  /** Commission agence − nettoyage : ce qui reste à l'agence sur la vente. */
  agencyNet: number
}

const n = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

/**
 * Règles de l'agence :
 *   inter HT = intermédiation TTC / 1,2
 *   mise à la route HT = frais TTC / 1,2
 *   marge garantie = extension − coût garantie (0 si pas d'extension)
 *   TCA = marge garantie × 18 % (si marge)
 *   commission agent = (inter HT + MAR HT + marge garantie) × 40 % − (TCA + achat garantie + cash sentinel) × 40 %
 *   commission agence = (inter HT + MAR HT + marge garantie − commission agent) − (TCA + achat garantie + cash sentinel) × 60 %
 */
export function computeSale(sale: SaleAmounts): SaleFigures {
  const roadFeesTtc = n(sale.road_fees_ttc)
  const intermediationTtc = n(sale.intermediation_ttc)
  const warrantyExtension = n(sale.warranty_extension)
  const warrantyCost = n(sale.warranty_cost)
  const cleaning = n(sale.cleaning_cost)
  const cashSentinel = n(sale.cash_sentinel_cost)

  const intermediationHt = intermediationTtc / VAT
  const roadFeesHt = roadFeesTtc / VAT
  const warrantyMargin = warrantyExtension > 0 ? warrantyExtension - warrantyCost : 0
  const tca = warrantyMargin > 0 ? warrantyMargin * TCA_RATE : 0

  const revenueHt = intermediationHt + roadFeesHt + warrantyMargin
  const deductions = tca + warrantyCost + cashSentinel

  const agentCommission = revenueHt * AGENT_SHARE - deductions * AGENT_SHARE
  const agencyCommission = revenueHt - agentCommission - deductions * (1 - AGENT_SHARE)

  return {
    totalTtc: roadFeesTtc + intermediationTtc + warrantyExtension,
    feesTtc: roadFeesTtc + intermediationTtc,
    intermediationHt,
    roadFeesHt,
    warrantyMargin,
    tca,
    cashSentinel,
    cleaning,
    revenueHt,
    deductions,
    agentCommission,
    agencyCommission,
    agencyNet: agencyCommission - cleaning,
  }
}

/** Part de commission d'un commercial sur une vente : la moitié si la vente est scindée. */
export function agentShare(sale: Pick<AgencySale, 'split_with'>, figures: Pick<SaleFigures, 'agentCommission'>): number {
  return sale.split_with ? figures.agentCommission / 2 : figures.agentCommission
}

/** Somme des chiffres d'un lot de ventes. */
export function sumSales(sales: SaleAmounts[]): SaleFigures & { count: number } {
  const total: SaleFigures & { count: number } = {
    count: sales.length,
    totalTtc: 0,
    feesTtc: 0,
    intermediationHt: 0,
    roadFeesHt: 0,
    warrantyMargin: 0,
    tca: 0,
    cashSentinel: 0,
    cleaning: 0,
    revenueHt: 0,
    deductions: 0,
    agentCommission: 0,
    agencyCommission: 0,
    agencyNet: 0,
  }
  for (const sale of sales) {
    const figures = computeSale(sale)
    for (const key of Object.keys(figures) as (keyof SaleFigures)[]) total[key] += figures[key]
  }
  return total
}

// --- Mois ------------------------------------------------------------------

/** `AAAA-MM` d'une date ISO ou d'un objet Date (heure locale). */
export function monthKey(date: string | Date): string {
  if (typeof date === 'string') return date.slice(0, 7)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

export function currentMonthKey(): string {
  return monthKey(new Date())
}

/** Premier jour du mois, au format attendu par `agency_costs.month`. */
export function monthStart(key: string): string {
  return `${key}-01`
}

export function addMonths(key: string, delta: number): string {
  const [year, month] = key.split('-').map(Number)
  const date = new Date(year, month - 1 + delta, 1)
  return monthKey(date)
}

/** Tous les mois de `from` à `to` inclus, du plus récent au plus ancien. */
export function monthRange(from: string, to: string): string[] {
  const list: string[] = []
  let cursor = to
  while (cursor >= from) {
    list.push(cursor)
    cursor = addMonths(cursor, -1)
  }
  return list
}

export function monthLabel(key: string): string {
  const [year, month] = key.split('-').map(Number)
  const label = new Date(year, month - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
  return label.charAt(0).toUpperCase() + label.slice(1)
}

/** Une charge compte-t-elle pour ce mois ? */
export function costAppliesTo(cost: AgencyCost, key: string): boolean {
  const start = monthKey(cost.month)
  if (!cost.recurring) return start === key
  if (key < start) return false
  if (cost.end_month && key > monthKey(cost.end_month)) return false
  return true
}

export function monthCosts(costs: AgencyCost[], key: string): AgencyCost[] {
  return costs.filter((cost) => costAppliesTo(cost, key))
}

// --- Formats ---------------------------------------------------------------

// Tous les montants s'affichent au centime (deux décimales, jamais arrondis à l'euro) ;
// les calculs gardent leur précision complète, seul l'affichage est coupé au centime.
const eurosCents = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function formatEuros(value: number, _cents = true): string {
  return eurosCents.format(value)
}

export function formatDay(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split('-')
  return `${day}/${month}/${year}`
}

/** Date du jour en `AAAA-MM-JJ`, heure locale. */
export function todayIso(): string {
  const now = new Date()
  return `${monthKey(now)}-${String(now.getDate()).padStart(2, '0')}`
}
