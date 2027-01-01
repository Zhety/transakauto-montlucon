/**
 * Coordonnées et informations légales de l'agence.
 * Données société vérifiées au registre national des entreprises (SIRET
 * 939 743 308 00016). L'adresse est celle du siège social, qui est aussi
 * celle de l'agence.
 */
export const SITE = {
  name: 'Transakauto Montluçon',
  legalName: 'TFM AUTO (SAS)',
  tagline: "Agence d'intermédiation automobile à Montluçon",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? 'https://transakautomontlucon.com',

  phone: '+33 6 14 90 25 48',
  phoneDisplay: '06 14 90 25 48',
  email: 'montlucon@transakauto.com',

  address: {
    street: '56 rue Eugène Sue',
    postalCode: '03100',
    city: 'Montluçon',
    country: 'France',
  },

  /** Coordonnées GPS de l'adresse (Base Adresse Nationale). */
  geo: { latitude: 46.36267, longitude: 2.599386 },

  hours: 'Du lundi au samedi, 10h - 19h · Fermé le dimanche',

  /**
   * Pages qui présentent l'agence ailleurs sur le web (données structurées
   * `sameAs`). Y ajouter l'URL de la fiche Google Business Profile et de la
   * page Facebook dès qu'elles existent.
   */
  profiles: [
    'https://g.page/r/Caf8KApGhVhkEBM',
    'https://annonces.transakauto.com/concessionnaire-voiture-occasion/agence-montlucon',
    'https://www.facebook.com/624474297409236',
    'https://www.instagram.com/transakautomontlucon/',
  ],

  /** Voitures en vente à l'agence : nos annonces (recopiées depuis la page agence du réseau). */
  stockUrl: 'https://annonces.transakautomontlucon.com',

  // Mentions légales
  siret: 'SIRET 939 743 308 00016',
  rcs: 'RCS Montluçon 939 743 308',
  vat: 'TVA intracommunautaire FR14 939 743 308',
  director: 'François Gayon',
  hosting: 'Vercel Inc., 440 N Barranca Ave #4133, Covina, CA 91723, USA',

  /** Zone d'intervention : les communes par département, de la plus proche à la plus éloignée. */
  areaGroups: [
    {
      label: 'Allier (03)',
      towns: [
        'Montluçon',
        'Domérat',
        'Désertines',
        'Prémilhat',
        'Lavault-Sainte-Anne',
        'Quinssaines',
        'Commentry',
        'Néris-les-Bains',
        'Huriel',
        'Villefranche-d\'Allier',
        'Cosne-d\'Allier',
        'Vallon-en-Sully',
        'Marcillat-en-Combraille',
        'Montmarault',
        'Cérilly',
        'Bourbon-l\'Archambault',
        'Souvigny',
        'Moulins',
        'Yzeure',
        'Avermes',
        'Saint-Pourçain-sur-Sioule',
        'Gannat',
        'Vichy',
        'Cusset',
        'Bellerive-sur-Allier',
        'Lapalisse',
        'Dompierre-sur-Besbre',
      ],
    },
    {
      label: 'Cher (18)',
      towns: [
        'Saint-Amand-Montrond',
        'Orval',
        'Châteaumeillant',
        'Culan',
        'Lignières',
        'Dun-sur-Auron',
        'Sancoins',
        'Saint-Florent-sur-Cher',
        'Bourges',
        'Saint-Doulchard',
        'Mehun-sur-Yèvre',
        'Vierzon',
      ],
    },
    {
      label: 'Creuse (23)',
      towns: ['Guéret', 'Boussac', 'Chambon-sur-Voueize', 'Évaux-les-Bains', 'Auzances', 'Gouzon', 'Ahun', 'Aubusson', 'Bourganeuf', 'La Souterraine', 'Dun-le-Palestel'],
    },
    {
      label: 'Nord du Puy-de-Dôme (63)',
      towns: ['Saint-Éloy-les-Mines', 'Pionsat', 'Montaigut-en-Combraille', 'Saint-Gervais-d\'Auvergne'],
    },
  ],
} as const

/** Toutes les communes de la zone, puis les départements : données structurées `areaServed`, pied de page. */
export const SITE_AREAS: readonly string[] = [
  ...SITE.areaGroups.flatMap((group) => group.towns),
  "tout l'Allier (03)",
  'le Cher (18)',
  'la Creuse (23)',
  'le nord du Puy-de-Dôme (63)',
]

export const NAV = [
  { href: SITE.stockUrl, label: 'Voitures en vente' },
  { href: '/#services', label: 'Nos services' },
  { href: '/#process', label: 'Comment ça marche' },
  { href: '/#faq', label: 'FAQ' },
] as const
