/**
 * « Marque Modèle » à partir du nom de véhicule saisi sur une vente, pour les
 * mails aux clients. Le nom saisi va de « 208 » au titre complet de l'annonce
 * (« PEUGEOT 2008 GT LINE 1.2 110ch - KIT DE DISTRIBUTION… ») : on coupe à la
 * motorisation, à la finition et aux détails, et on remet une casse lisible.
 */

/** Marques connues (clé en majuscules sans accent → écriture affichée). */
const BRANDS: Record<string, string> = {
  ABARTH: 'Abarth', AIXAM: 'Aixam', ALFA: 'Alfa', 'ALFA ROMEO': 'Alfa Romeo', ALPINE: 'Alpine', 'ASTON MARTIN': 'Aston Martin', AUDI: 'Audi', BENTLEY: 'Bentley', BMW: 'BMW', BYD: 'BYD',
  CADILLAC: 'Cadillac', CHEVROLET: 'Chevrolet', CHRYSLER: 'Chrysler', CITROEN: 'Citroën', CUPRA: 'Cupra', DACIA: 'Dacia', DODGE: 'Dodge', DS: 'DS', FERRARI: 'Ferrari', FIAT: 'Fiat', FORD: 'Ford',
  HONDA: 'Honda', HYUNDAI: 'Hyundai', INFINITI: 'Infiniti', ISUZU: 'Isuzu', IVECO: 'Iveco', JAGUAR: 'Jaguar', JEEP: 'Jeep', KIA: 'Kia', LADA: 'Lada', LAMBORGHINI: 'Lamborghini', LANCIA: 'Lancia',
  'LAND ROVER': 'Land Rover', LEXUS: 'Lexus', LIGIER: 'Ligier', LINCOLN: 'Lincoln', MASERATI: 'Maserati', MAZDA: 'Mazda', MERCEDES: 'Mercedes', 'MERCEDES-BENZ': 'Mercedes-Benz', MG: 'MG', MICROCAR: 'Microcar',
  MINI: 'Mini', MITSUBISHI: 'Mitsubishi', NISSAN: 'Nissan', OPEL: 'Opel', PEUGEOT: 'Peugeot', PORSCHE: 'Porsche', 'RANGE ROVER': 'Range Rover', RENAULT: 'Renault', SAAB: 'Saab', SEAT: 'Seat', SKODA: 'Skoda',
  SMART: 'Smart', SSANGYONG: 'SsangYong', SUBARU: 'Subaru', SUZUKI: 'Suzuki', TESLA: 'Tesla', TOYOTA: 'Toyota', VOLKSWAGEN: 'Volkswagen', VOLVO: 'Volvo', VW: 'Volkswagen',
}

/** Premier mot d'un modèle en deux mots (« Classe A », « Série 1 », « Model 3 », « Grand Scénic »). */
const MODEL_PREFIX = new Set(['CLASSE', 'SERIE', 'MODEL', 'GRAND', 'GRANDE', 'RANGE', 'LAND', 'SANTA', 'NEW'])
/** Second mot qui fait partie du modèle (« C4 Picasso », « DS3 Crossback », « Mini Countryman »). */
const MODEL_SUFFIX = new Set(['PICASSO', 'AIRCROSS', 'CACTUS', 'CROSSBACK', 'CLUBMAN', 'COUNTRYMAN', 'CROSS', 'ALLROAD', 'SPACETOURER', 'SPORTSVAN', 'PLUS', 'CRUISER', 'EVOQUE', 'VELAR'])

/** Mots de motorisation, de boîte ou de transmission : le nom s'arrête avant. */
const ENGINE = new Set([
  'TDI', 'HDI', 'BLUEHDI', 'BLUE-HDI', 'E-HDI', 'EHDI', 'TDCI', 'DCI', 'TCE', 'SCE', 'PURETECH', 'VTI', 'THP', 'TSI', 'TFSI', 'FSI', 'CDTI', 'CDI', 'CRDI', 'JTD', 'JTDM', 'MJT', 'MULTIJET', 'GDI', 'T-GDI', 'MPI',
  'ECOBOOST', 'ECOBLUE', 'SKYACTIV', 'HYBRID', 'HYBRIDE', 'ELECTRIQUE', 'E-TECH', 'ETECH', 'XDRIVE', 'SDRIVE', 'QUATTRO', '4X4', '4X2', '4MATIC', '4MOTION', 'EDC', 'TRONIC', 'S-TRONIC', 'STRONIC',
  'AUTO', 'AUTOMATIQUE', 'ESSENCE', 'DIESEL', 'D4D', 'D-4D', 'BLUEMOTION', 'KOMPRESSOR', 'DIG-T', 'CH', 'CV',
])
/** Sigles de modèle à laisser en majuscules. */
const ACRONYMS = new Set(['SLK', 'GLA', 'GLB', 'GLC', 'GLE', 'GLK', 'GLS', 'CLA', 'CLS', 'CLK', 'TT', 'TTS', 'ML', 'RS', 'GTI', 'GTD', 'GTE', 'GTV', 'CC', 'SW', 'RR', 'LS', 'KA', 'RAM', 'WRC', 'CRV', 'MX', 'ST', 'UP'])

const key = (token: string) => token.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()

function isStop(token: string, afterModel: boolean): boolean {
  const k = key(token)
  if (/\d[.,]\d/.test(k)) return true
  if (/^\d{2,3}(CH|CV)$/.test(k)) return true
  if (/^(BVA|BVM|EAT|DSG)\d?$/.test(k)) return true
  if (ENGINE.has(k)) return true
  // « X1 20d », « A6 Avant 40 TDI », « Classe A 250 e » : un nombre de cylindrée après le modèle.
  return afterModel && /^\d{2,3}[A-Z]?$/.test(k)
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const current = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1))
      previous = current
    }
  }
  return row[b.length]
}

/** Marque reconnue en tête du nom, faute de frappe légère comprise (« PEUEGOT », « Renualt »). */
function brandAt(tokens: string[]): { name: string; length: number } | null {
  const two = tokens.length > 1 ? BRANDS[`${key(tokens[0])} ${key(tokens[1])}`] : undefined
  if (two) return { name: two, length: 2 }
  const first = key(tokens[0] ?? '')
  if (BRANDS[first]) return { name: BRANDS[first], length: 1 }
  if (first.length < 5 || /\d/.test(first)) return null
  const tolerance = first.length >= 7 ? 2 : 1
  for (const [brand, name] of Object.entries(BRANDS)) {
    if (brand.includes(' ') || brand.length < 5 || brand[0] !== first[0]) continue
    if (Math.abs(brand.length - first.length) <= tolerance && distance(first, brand) <= tolerance) return { name, length: 1 }
  }
  return null
}

function pretty(token: string): string {
  const k = key(token)
  // « 320d », « 218i », « C220d » : la lettre de motorisation collée au nombre reste en minuscule.
  if (/\d/.test(k)) return token.toUpperCase().replace(/(\d)([A-Z])$/, (_, digit: string, letter: string) => digit + letter.toLowerCase())
  if (ACRONYMS.has(k) || (k.length <= 3 && token === token.toUpperCase())) return token.toUpperCase()
  return token
    .toLowerCase()
    .split('-')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
    .join('-')
}

/** « Peugeot 2008 », « Mercedes-Benz Classe A », « Clio 4 » ; le nom saisi tel quel s'il n'y a rien à en tirer. */
export function brandModel(vehicle: string): string {
  const typed = vehicle.trim().replace(/\s+/g, ' ')
  const head = typed.split(/\s[-–—/|]\s/)[0].trim()
  const tokens = head.split(' ').filter(Boolean)
  if (!tokens.length) return typed
  const brand = brandAt(tokens)
  const rest = tokens.slice(brand?.length ?? 0)
  // Sans marque reconnue, le premier mot peut en être une (« BMX 640d ») : le nombre qui suit est alors le modèle.
  const firstModel = brand ? 0 : 1
  const stop = rest.findIndex((token, index) => isStop(token, index > firstModel))
  let model = stop === -1 ? rest : rest.slice(0, stop)
  // Nom long (motorisation ou détails derrière) : le modèle tient en un mot, deux pour « Classe A » ou « C4 Picasso ».
  if (stop !== -1 || head !== typed) {
    const two = model.length > 1 && (MODEL_PREFIX.has(key(model[0])) || MODEL_SUFFIX.has(key(model[1])))
    model = model.slice(0, brand ? (two ? 2 : 1) : 2)
  }
  const name = [brand?.name, ...model.map(pretty)].filter(Boolean).join(' ')
  return name || typed
}
