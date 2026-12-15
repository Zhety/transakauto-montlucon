import { ANNONCES_URL, formatKm, formatPrice, type Listing, listingUrl, shortTitle } from '@/lib/listings'
import { MetaError, graph } from '@/lib/meta-ads'
import { SITE } from '@/lib/site'
import { createAdminSupabase } from '@/lib/supabase'

/**
 * Publications des annonces sur la page Facebook et le compte Instagram de
 * l'agence. Chaque nouvelle annonce donne une proposition (texte + 5 photos)
 * dans `social_posts`, qu'un administrateur relit et valide depuis l'onglet
 * « Réseaux sociaux » de l'espace agence. Rien ne part sans cette validation.
 *
 * Côté Meta : jeton de l'utilisateur système (META_ADS_TOKEN) qui doit avoir
 * `pages_manage_posts`, `instagram_basic` et `instagram_content_publish` ; la
 * page META_PAGE_ID doit avoir un compte Instagram professionnel relié.
 */

export type SocialStatus = 'a_valider' | 'publie' | 'ignore' | 'erreur'
export type SocialChannel = 'facebook' | 'instagram'
/** Nouveauté à l'arrivée d'une annonce, ou baisse de prix constatée sur le site du réseau. */
export type SocialKind = 'nouveaute' | 'baisse_prix'
export const SOCIAL_KIND_LABELS: Record<SocialKind, string> = { nouveaute: 'Nouvelle arrivée', baisse_prix: 'Baisse de prix' }
export const SOCIAL_CHANNELS: { key: SocialChannel; label: string }[] = [
  { key: 'facebook', label: 'Facebook' },
  { key: 'instagram', label: 'Instagram' },
]

export interface SocialPost {
  id: string
  listing_id: string
  status: SocialStatus
  text: string
  photos: string[]
  channels: SocialChannel[]
  seed: number
  created_at: string
  decided_at: string | null
  decided_by: string | null
  published_at: string | null
  facebook_post_id: string | null
  facebook_url: string | null
  instagram_media_id: string | null
  instagram_url: string | null
  error: string | null
  /** Texte tel qu'il a été proposé à l'administrateur (modèle ou agent), pour apprendre de ses corrections. */
  proposed_text: string | null
  text_source: 'modele' | 'agent' | 'admin'
  text_edited_at: string | null
  agent_note: string | null
  kind: SocialKind
  /** Baisse de prix : ancien et nouveau prix (€), pour le texte et l'affichage. */
  previous_price: number | null
  new_price: number | null
  /** Dernière modification appliquée après publication, et combien de fois. */
  amended_at: string | null
  amendments: number
}

/** Ce que l'onglet affiche pour chaque proposition : la publication et l'annonce concernée. */
export type SocialPostWithListing = SocialPost & {
  listing: Pick<Listing, 'id' | 'title' | 'slug' | 'price' | 'photos' | 'status' | 'brand' | 'model'>
}

export const SOCIAL_PHOTO_COUNT = 5

const PAGE_ID = process.env.META_PAGE_ID ?? '624474297409236'

// --- Texte ----------------------------------------------------------------------

/** Petit générateur déterministe : même graine, même texte (relecture stable). */
function random(seed: number) {
  let state = (seed >>> 0) || 1
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

const pick = <T>(rand: () => number, items: readonly T[]): T => items[Math.floor(rand() * items.length)]

/**
 * Texte de la publication : sept façons d'ouvrir, trois façons de donner le prix,
 * quatre chutes, quelques équipements tirés au sort. Ni frais d'intermédiation,
 * ni mots-dièse, ni « véhicule contrôlé par l'agence », ni origine du véhicule
 * (demandes de Théo).
 */
export function buildSocialText(listing: Listing, seed: number, kind: SocialKind = 'nouveaute', previousPrice: number | null = null): string {
  if (kind === 'baisse_prix') return buildPriceDropText(listing, seed, previousPrice)
  const rand = random(seed)
  const title = shortTitle(listing)
  const url = listingUrl(listing)

  const openers = [
    `Nouvelle arrivée à l'agence : ${title}.`,
    `Elle vient d'arriver chez Transakauto Montluçon : ${title}.`,
    `À découvrir dès maintenant : ${title}.`,
    `Nouveau à l'agence 🚗 ${title}.`,
    `Disponible dès aujourd'hui : ${title}.`,
    `On vous présente la ${title}, fraîchement arrivée à Montluçon.`,
    `Elle n'attend plus que vous : ${title}.`,
  ]

  const facts = [
    listing.year ? String(listing.year) : null,
    listing.mileage != null ? formatKm(listing.mileage) : null,
    listing.energy,
    listing.transmission ? `boîte ${listing.transmission.toLowerCase()}` : null,
    listing.din_power ? `${listing.din_power} ch` : null,
    listing.color ? listing.color.toLowerCase() : null,
  ].filter((value): value is string => Boolean(value))

  const price = formatPrice(listing.price)
  const priceLines = [`Prix : ${price}, garantie 3 mois incluse.`, `${price}, avec la garantie 3 mois de l'agence.`, `Affichée à ${price}, garantie 3 mois comprise.`]

  const equipment = [...listing.equipment]
  const picked: string[] = []
  while (equipment.length && picked.length < 3) {
    const index = Math.floor(rand() * equipment.length)
    const item = equipment.splice(index, 1)[0]
    if (item && item.length <= 40) picked.push(item.charAt(0).toLowerCase() + item.slice(1))
  }
  const highlightsLead = pick(rand, ['Au programme :', 'À bord :', 'Entre autres :', 'Côté équipements :'])

  // La garantie est déjà dans la ligne de prix ; pas de mention de contrôle ni d'origine (demande de Théo).
  const closers = [
    'Visible et essayable sur rendez-vous à Montluçon.',
    'Essai sur rendez-vous à l’agence, 56 rue Eugène Sue à Montluçon.',
    'À découvrir sur rendez-vous à Montluçon, paiement sécurisé.',
    'Disponible immédiatement, visite sur rendez-vous à Montluçon.',
  ]

  const ctas = [
    `📞 ${SITE.phoneDisplay} · Toutes les photos et le détail : ${url}`,
    `Infos, photos et prise de rendez-vous : ${url} · ${SITE.phoneDisplay}`,
    `Fiche complète : ${url}\n📞 ${SITE.phoneDisplay}`,
  ]

  const parts = [pick(rand, openers)]
  if (facts.length) parts.push(facts.join(' · ') + '.')
  parts.push(pick(rand, priceLines))
  if (picked.length) parts.push(`${highlightsLead} ${picked.join(', ')}.`)
  parts.push(pick(rand, closers))
  parts.push(pick(rand, ctas))
  return parts.join('\n\n')
}

/**
 * Texte d'une baisse de prix : l'ancien prix barré n'existe pas sur Facebook,
 * on l'écrit en toutes lettres. Mêmes interdits que la nouveauté.
 */
function buildPriceDropText(listing: Listing, seed: number, previousPrice: number | null): string {
  const rand = random(seed)
  const title = shortTitle(listing)
  const url = listingUrl(listing)
  const price = formatPrice(listing.price)
  const before = previousPrice ? formatPrice(previousPrice) : null
  const drop = previousPrice && listing.price ? previousPrice - listing.price : null

  const openers = [
    `Baisse de prix 📉 ${title}.`,
    `Prix en baisse à l'agence : ${title}.`,
    `Bonne nouvelle pour ${title} : son prix baisse.`,
    `On ajuste le prix : ${title}.`,
    `${title} : nouveau prix.`,
  ]
  const priceLines = before
    ? [
        `Elle passe de ${before} à ${price}${drop ? `, soit ${formatPrice(drop)} de moins` : ''}. Garantie 3 mois incluse.`,
        `Affichée ${before} jusqu'ici, la voici à ${price}, garantie 3 mois comprise.`,
        `${before} → ${price}${drop ? ` (${formatPrice(drop)} de baisse)` : ''}, avec la garantie 3 mois de l'agence.`,
      ]
    : [`Nouveau prix : ${price}, garantie 3 mois incluse.`, `Désormais à ${price}, avec la garantie 3 mois de l'agence.`]

  const facts = [
    listing.year ? String(listing.year) : null,
    listing.mileage != null ? formatKm(listing.mileage) : null,
    listing.energy,
    listing.transmission ? `boîte ${listing.transmission.toLowerCase()}` : null,
    listing.din_power ? `${listing.din_power} ch` : null,
  ].filter((value): value is string => Boolean(value))

  const closers = [
    'Visible et essayable sur rendez-vous à Montluçon.',
    'Essai sur rendez-vous à l’agence, 56 rue Eugène Sue à Montluçon.',
    'Disponible immédiatement, paiement sécurisé, visite sur rendez-vous.',
    'Elle ne restera pas longtemps à ce prix : essai sur rendez-vous à Montluçon.',
  ]
  const ctas = [
    `📞 ${SITE.phoneDisplay} · Toutes les photos et le détail : ${url}`,
    `Infos, photos et prise de rendez-vous : ${url} · ${SITE.phoneDisplay}`,
    `Fiche complète : ${url}\n📞 ${SITE.phoneDisplay}`,
  ]

  const parts = [pick(rand, openers), pick(rand, priceLines)]
  if (facts.length) parts.push(facts.join(' · ') + '.')
  parts.push(pick(rand, closers))
  parts.push(pick(rand, ctas))
  return parts.join('\n\n')
}

/** Cinq photos réparties dans la série : la couverture puis des vues espacées (extérieur, intérieur…). */
export function pickPhotos(photos: string[], count = SOCIAL_PHOTO_COUNT): string[] {
  if (photos.length <= count) return photos
  const out: string[] = []
  for (let i = 0; i < count; i++) out.push(photos[Math.round((i * (photos.length - 1)) / (count - 1))])
  return Array.from(new Set(out))
}

/** URL servie en JPEG 4:3 par notre convertisseur : Instagram refuse le WebP du réseau. */
export function jpegPhotoUrl(url: string): string {
  return `${ANNONCES_URL}/api/annonces/photo?u=${encodeURIComponent(url)}`
}

export const seedFor = (listing: Pick<Listing, 'source_ref'>, salt = 0): number => {
  let hash = salt * 7919
  for (const char of listing.source_ref) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  // Borné à 31 bits : la colonne et le générateur n'en demandent pas plus.
  return hash % 2147483647
}

// --- Propositions ------------------------------------------------------------------

/** Crée une proposition « nouveauté » à valider pour chaque annonce (ignore celles qui en ont déjà une). */
export async function proposeSocialPosts(listings: Listing[]): Promise<number> {
  const eligible = listings.filter((listing) => listing.photos.length > 0 && listing.price)
  if (!eligible.length) return 0
  const admin = createAdminSupabase()
  const { data: existing } = await admin
    .from('social_posts')
    .select('listing_id')
    .eq('kind', 'nouveaute')
    .in(
      'listing_id',
      eligible.map((listing) => listing.id),
    )
  const taken = new Set((existing ?? []).map((row) => row.listing_id as string))
  const rows = eligible
    .filter((listing) => !taken.has(listing.id))
    .map((listing) => ({
      listing_id: listing.id,
      kind: 'nouveaute',
      status: 'a_valider',
      text: buildSocialText(listing, seedFor(listing)),
      proposed_text: buildSocialText(listing, seedFor(listing)),
      text_source: 'modele',
      photos: pickPhotos(listing.photos),
      seed: seedFor(listing),
      new_price: listing.price,
    }))
  if (!rows.length) return 0
  const { data, error } = await admin.from('social_posts').insert(rows).select('id')
  if (error) throw new Error(`Propositions de publication : ${error.message}`)
  return data?.length ?? 0
}

/**
 * Proposition « baisse de prix » pour une annonce. S'il en existe déjà une en
 * attente, elle est mise à jour avec les nouveaux prix (deux baisses
 * rapprochées ne font qu'une publication). Renvoie l'identifiant.
 */
export async function proposePriceDropPost(listing: Listing, previousPrice: number, salt = 0): Promise<string | null> {
  if (!listing.photos.length || !listing.price || previousPrice <= listing.price) return null
  const admin = createAdminSupabase()
  const seed = seedFor(listing, 500 + salt)
  const text = buildSocialText(listing, seed, 'baisse_prix', previousPrice)
  const { data: pending } = await admin
    .from('social_posts')
    .select('id, previous_price')
    .eq('listing_id', listing.id)
    .eq('kind', 'baisse_prix')
    .eq('status', 'a_valider')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (pending) {
    // On garde le prix le plus ancien comme référence : c'est la vraie baisse.
    const reference = Math.max(previousPrice, (pending.previous_price as number | null) ?? 0)
    const refreshed = buildSocialText(listing, seed, 'baisse_prix', reference)
    const { error } = await admin
      .from('social_posts')
      .update({ text: refreshed, proposed_text: refreshed, text_source: 'modele', text_edited_at: null, agent_note: null, seed, previous_price: reference, new_price: listing.price, photos: pickPhotos(listing.photos) })
      .eq('id', pending.id as string)
    if (error) throw new Error(`Proposition de baisse de prix : ${error.message}`)
    return pending.id as string
  }
  const { data, error } = await admin
    .from('social_posts')
    .insert({ listing_id: listing.id, kind: 'baisse_prix', status: 'a_valider', text, proposed_text: text, text_source: 'modele', photos: pickPhotos(listing.photos), seed, previous_price: previousPrice, new_price: listing.price })
    .select('id')
    .single()
  if (error) throw new Error(`Proposition de baisse de prix : ${error.message}`)
  return data.id as string
}

/** Ce que l'administrateur a corrigé (proposition → version publiée) et ses derniers textes publiés : la matière dont l'agent local s'inspire. */
export async function styleExamples(limit = 12): Promise<{ corrections: { title: string; proposed: string; final: string }[]; published: { title: string; text: string }[] }> {
  const { data } = await createAdminSupabase()
    .from('social_posts')
    .select('text, proposed_text, text_source, status, decided_at, listing:listings(title)')
    .in('status', ['publie', 'erreur'])
    .order('decided_at', { ascending: false })
    .limit(60)
  const rows = (data ?? []) as unknown as { text: string; proposed_text: string | null; text_source: string; status: string; listing: { title: string } | null }[]
  const title = (row: (typeof rows)[number]) => shortTitle({ title: row.listing?.title ?? '' })
  const corrections = rows
    .filter((row) => row.proposed_text && row.proposed_text.trim() !== row.text.trim())
    .slice(0, limit)
    .map((row) => ({ title: title(row), proposed: row.proposed_text as string, final: row.text }))
  const published = rows
    .filter((row) => row.status === 'publie')
    .slice(0, limit)
    .map((row) => ({ title: title(row), text: row.text }))
  return { corrections, published }
}

// --- Publication ----------------------------------------------------------------------

type Published = { facebook?: { id: string; url: string }; instagram?: { id: string; url: string }; errors: Partial<Record<SocialChannel, string>> }

const describe = (cause: unknown) => (cause instanceof Error ? cause.message : 'Erreur Meta.')

async function publishFacebook(text: string, photos: string[]): Promise<{ id: string; url: string }> {
  const page = await graph<{ access_token?: string }>('GET', PAGE_ID, { fields: 'access_token' })
  if (!page.access_token) throw new MetaError("Le jeton n'autorise pas la publication sur la page (droit pages_manage_posts manquant).", 'config')
  const token = page.access_token
  const media: string[] = []
  for (const photo of photos) {
    const uploaded = await graph<{ id?: string }>('POST', `${PAGE_ID}/photos`, { url: jpegPhotoUrl(photo), published: 'false', temporary: 'true' }, token)
    if (uploaded.id) media.push(uploaded.id)
  }
  if (!media.length) throw new MetaError('Aucune photo acceptée par Facebook.', 'api')
  const params: Record<string, string> = { message: text }
  media.forEach((id, index) => (params[`attached_media[${index}]`] = JSON.stringify({ media_fbid: id })))
  const post = await graph<{ id?: string }>('POST', `${PAGE_ID}/feed`, params, token)
  if (!post.id) throw new MetaError("Facebook n'a pas renvoyé l'identifiant de la publication.", 'api')
  return { id: post.id, url: `https://www.facebook.com/${post.id}` }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function publishInstagram(text: string, photos: string[]): Promise<{ id: string; url: string }> {
  const page = await graph<{ instagram_business_account?: { id: string } }>('GET', PAGE_ID, { fields: 'instagram_business_account' })
  const ig = page.instagram_business_account?.id
  if (!ig) throw new MetaError("Aucun compte Instagram professionnel n'est relié à la page Facebook : à faire dans les paramètres de la page (Comptes liés).", 'config')
  const children: string[] = []
  for (const photo of photos) {
    const item = await graph<{ id?: string }>('POST', `${ig}/media`, { image_url: jpegPhotoUrl(photo), is_carousel_item: 'true' })
    if (item.id) children.push(item.id)
  }
  if (!children.length) throw new MetaError('Aucune photo acceptée par Instagram.', 'api')
  const caption = text.length > 2200 ? `${text.slice(0, 2190)}…` : text
  const container =
    children.length === 1
      ? await graph<{ id?: string }>('POST', `${ig}/media`, { image_url: jpegPhotoUrl(photos[0]), caption })
      : await graph<{ id?: string }>('POST', `${ig}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption })
  if (!container.id) throw new MetaError("Instagram n'a pas créé le carrousel.", 'api')
  for (let attempt = 0; attempt < 12; attempt++) {
    const state = await graph<{ status_code?: string; status?: string }>('GET', container.id, { fields: 'status_code,status' })
    if (state.status_code === 'FINISHED') break
    if (state.status_code === 'ERROR' || state.status_code === 'EXPIRED') throw new MetaError(`Instagram a refusé le contenu (${state.status ?? state.status_code}).`, 'api')
    await sleep(2500)
  }
  const published = await graph<{ id?: string }>('POST', `${ig}/media_publish`, { creation_id: container.id })
  if (!published.id) throw new MetaError("Instagram n'a pas publié le carrousel.", 'api')
  const link = await graph<{ permalink?: string }>('GET', published.id, { fields: 'permalink' }).catch(() => ({ permalink: undefined }))
  return { id: published.id, url: link.permalink ?? `https://www.instagram.com/` }
}

/** Jeton de la page (droit pages_manage_posts), pour modifier ou supprimer une publication Facebook. */
async function pageToken(): Promise<string> {
  const page = await graph<{ access_token?: string }>('GET', PAGE_ID, { fields: 'access_token' })
  if (!page.access_token) throw new MetaError("Le jeton n'autorise pas la gestion des publications de la page (droit pages_manage_posts manquant).", 'config')
  return page.access_token
}

/** Corrige le texte d'une publication Facebook existante (les photos, j'aime et commentaires restent). */
async function editFacebookPost(postId: string, text: string): Promise<void> {
  const result = await graph<{ success?: boolean }>('POST', postId, { message: text }, await pageToken())
  if (result.success === false) throw new MetaError("Facebook n'a pas accepté la modification.", 'api')
}

async function deleteFacebookPost(postId: string): Promise<void> {
  await graph('DELETE', postId, {}, await pageToken())
}

/** Instagram ne sait pas modifier une légende : on supprime la publication (le carrousel entier) avant d'en publier une autre. */
async function deleteInstagramMedia(mediaId: string): Promise<void> {
  await graph('DELETE', mediaId)
}

export type Amendment = { text: string; photos: string[]; apply: SocialChannel[] }

/**
 * Applique une modification à une publication déjà envoyée, canal par canal :
 * Facebook corrige le texte sur place quand seules les lettres changent, sinon
 * supprime et republie ; Instagram supprime et republie toujours (pas de
 * modification de légende dans l'API). Un canal coché mais jamais publié est
 * simplement publié.
 */
export async function amendSocialPost(post: Pick<SocialPost, 'text' | 'photos' | 'facebook_post_id' | 'facebook_url' | 'instagram_media_id' | 'instagram_url'>, next: Amendment): Promise<Published> {
  const out: Published = { errors: {} }
  const photos = next.photos.slice(0, 10)
  const photosChanged = photos.join('\n') !== post.photos.join('\n')
  const textChanged = next.text.trim() !== post.text.trim()
  if (next.apply.includes('facebook')) {
    try {
      if (post.facebook_post_id && !photosChanged) {
        if (textChanged) await editFacebookPost(post.facebook_post_id, next.text)
        out.facebook = { id: post.facebook_post_id, url: post.facebook_url ?? `https://www.facebook.com/${post.facebook_post_id}` }
      } else {
        if (post.facebook_post_id) await deleteFacebookPost(post.facebook_post_id)
        out.facebook = await publishFacebook(next.text, photos)
      }
    } catch (cause) {
      out.errors.facebook = describe(cause)
    }
  }
  if (next.apply.includes('instagram')) {
    try {
      if (post.instagram_media_id && (textChanged || photosChanged)) await deleteInstagramMedia(post.instagram_media_id)
      out.instagram = post.instagram_media_id && !textChanged && !photosChanged ? { id: post.instagram_media_id, url: post.instagram_url ?? 'https://www.instagram.com/' } : await publishInstagram(next.text, photos)
    } catch (cause) {
      out.errors.instagram = describe(cause)
    }
  }
  return out
}

/** Publie sur les canaux demandés qui n'ont pas encore reçu la publication. */
export async function publishSocialPost(post: Pick<SocialPost, 'text' | 'photos' | 'channels' | 'facebook_post_id' | 'instagram_media_id'>): Promise<Published> {
  const out: Published = { errors: {} }
  const photos = post.photos.slice(0, 10)
  if (post.channels.includes('facebook') && !post.facebook_post_id) {
    try {
      out.facebook = await publishFacebook(post.text, photos)
    } catch (cause) {
      out.errors.facebook = describe(cause)
    }
  }
  if (post.channels.includes('instagram') && !post.instagram_media_id) {
    try {
      out.instagram = await publishInstagram(post.text, photos)
    } catch (cause) {
      out.errors.instagram = describe(cause)
    }
  }
  return out
}
