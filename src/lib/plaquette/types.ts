/** Une photo du mandat telle que listée dans l'onglet Photos de mytransak. */
export interface MandatePhoto {
  id: string
  /** Ordre du reportage : la première photo (0) est toujours la couverture. */
  position: number
  fullUrl: string
  thumbUrl: string
}

/** Groupe d'équipements (ex. « Aide à la conduite ») avec ses libellés. */
export interface EquipmentGroup {
  key: string
  name: string
  items: string[]
}

/** Rubriques des pièces déposées sur le mandat qui intéressent la plaquette. */
export type MandateDocumentKind = 'controle_technique' | 'entretien' | 'autre'

/** Une pièce déposée dans l'onglet Documents (« Documents déposés ») du mandat. */
export interface MandateDocument {
  id: string
  kind: MandateDocumentKind
  /** Libellé de la rubrique mytransak : « Contrôle technique », « Entretiens / Frais récents ». */
  label: string
  filename: string
  downloadUrl: string
  /** Date d'envoi affichée, « 22/11/2026 ». */
  sentOn: string | null
}

/** Pièce téléchargée, prête à être lue par l'agent (PDF tel quel, photo redressée et réduite). */
export interface DocumentAsset extends MandateDocument {
  data: Buffer
  mime: 'application/pdf' | 'image/jpeg' | 'image/png'
  /** Nom dans le dossier de travail : `controle-technique-1.jpg`, `entretien-1.pdf`, `entretien-1-p3.jpg`… */
  file: string
  /** Page d'un scan PDF converti en images (une pièce → plusieurs fichiers). */
  page?: { number: number; count: number }
}

/** Tout ce que la plaquette tire de la fiche mandat (onglets Informations, Photos, Équipements, Documents). */
export interface VehicleDossier {
  shop: string
  mandateId: string
  sourceUrl: string
  ref: string
  title: string
  make: string
  model: string
  agency: string
  commercial: string | null
  priceEur: number | null
  /** Frais d'intermédiation : ceux de la fiche, ou le montant saisi avec la demande qui les remplace. */
  feesEur: number | null
  /** « Informations du véhicule » : Version, Finition, Couleur, Puissance DIN… */
  info: Record<string, string>
  /** Bandeau de stats : Mise en service, Carburant, Kilométrage, Boîte. */
  stats: Record<string, string>
  /** « Résumé de la carte grise », clés telles qu'affichées (« Puissance fiscale (P.6) »). */
  registration: Record<string, string>
  photos: MandatePhoto[]
  /** Options enregistrées sur le mandat (celles de l'annonce publique). */
  savedOptions: string[]
  /** Dotation de série d'après Autorigin, par groupe. */
  serie: EquipmentGroup[]
  /** Options d'après Autorigin, par groupe. */
  options: EquipmentGroup[]
  listingUrl: string | null
  /** Pièces déposées sur le mandat (contrôle technique, entretiens et frais récents). */
  documents: MandateDocument[]
}

/** Photo téléchargée et redimensionnée, prête à être embarquée dans le PDF. */
export interface PhotoAsset {
  id: string
  position: number
  /** ~1 100 px de large : pages photos. */
  large: Buffer
  /** ~360 px de large : galerie complète et analyse par l'agent. */
  thumb: Buffer
  /** ~1 500 px de large, seulement pour la première photo (couverture pleine page). */
  hero?: Buffer
  /** Dimensions de `large` : la couverture adapte sa hauteur pour ne jamais recadrer en largeur. */
  width?: number
  height?: number
}

export type PlaquetteErrorKind = 'config' | 'auth' | 'input' | 'notfound' | 'upstream'

export class PlaquetteError extends Error {
  constructor(
    message: string,
    public readonly kind: PlaquetteErrorKind,
  ) {
    super(message)
    this.name = 'PlaquetteError'
  }
}
