'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { formatDay } from '@/lib/agency'
import { formatPrice } from '@/lib/listings'
import { SOCIAL_CHANNELS, SOCIAL_KIND_LABELS, SOCIAL_PHOTO_COUNT, type SocialChannel, type SocialPostWithListing } from '@/lib/social'
import { ErrorBanner, cardCls, fieldCls, ghostBtn, primaryBtn, tdCls, thCls } from './ui'

type Candidate = { id: string; title: string; slug: string; price: number | null; first_seen_at: string }
type Payload = { posts: SocialPostWithListing[]; candidates: Candidate[]; vehicles: Candidate[]; configured: boolean }

const ANNONCES = 'https://annonces.transakautomontlucon.com'

async function post(body: Record<string, unknown>): Promise<SocialPostWithListing> {
  const response = await fetch('/api/agence/publications', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const json = (await response.json().catch(() => ({}))) as { post?: SocialPostWithListing; error?: string }
  if (!response.ok || !json.post) throw new Error(json.error ?? `Le serveur a répondu ${response.status}`)
  return json.post
}

/**
 * Onglet « Réseaux sociaux » : chaque nouvelle annonce du site arrive ici en
 * proposition (texte + 5 photos). L'administrateur relit, ajuste, puis publie
 * sur la page Facebook et le compte Instagram, ou ignore. Rien ne part seul.
 */
export function PublicationsView() {
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [candidate, setCandidate] = useState('')
  const [dropListing, setDropListing] = useState('')
  const [dropPrevious, setDropPrevious] = useState('')
  const [busy, setBusy] = useState(false)
  /** Publication de l'historique en cours de modification (texte ou photos corrigés après envoi). */
  const [amending, setAmending] = useState<string | null>(null)

  const load = useCallback(async () => {
    const response = await fetch('/api/agence/publications', { cache: 'no-store' })
    const json = (await response.json().catch(() => ({}))) as Payload & { error?: string }
    if (!response.ok) throw new Error(json.error ?? `Le serveur a répondu ${response.status}`)
    setData(json)
  }, [])

  useEffect(() => {
    load().catch((cause) => setError(cause instanceof Error ? cause.message : 'Lecture impossible.'))
  }, [load])

  const replace = (next: SocialPostWithListing) =>
    setData((current) => {
      if (!current) return current
      const exists = current.posts.some((item) => item.id === next.id)
      return {
        ...current,
        posts: exists ? current.posts.map((item) => (item.id === next.id ? next : item)) : [next, ...current.posts],
        candidates: next.kind === 'nouveaute' ? current.candidates.filter((item) => item.id !== next.listing_id) : current.candidates,
      }
    })

  async function propose() {
    if (!candidate) return
    setBusy(true)
    setError(null)
    try {
      replace(await post({ action: 'proposer', listingId: candidate }))
      setCandidate('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Proposition impossible.')
    } finally {
      setBusy(false)
    }
  }

  async function proposeDrop() {
    const previousPrice = Number(dropPrevious.replace(/\D/g, ''))
    if (!dropListing || !previousPrice) return
    setBusy(true)
    setError(null)
    try {
      replace(await post({ action: 'baisse_prix', listingId: dropListing, previousPrice }))
      setDropListing('')
      setDropPrevious('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Proposition impossible.')
    } finally {
      setBusy(false)
    }
  }

  const pending = useMemo(() => data?.posts.filter((item) => item.status === 'a_valider') ?? [], [data])
  const failed = useMemo(() => data?.posts.filter((item) => item.status === 'erreur') ?? [], [data])
  const done = useMemo(() => data?.posts.filter((item) => item.status === 'publie' || item.status === 'ignore') ?? [], [data])

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Réseaux sociaux</h1>
          <p className="mt-1 max-w-2xl text-sm text-graphite">
            Chaque nouvelle annonce publiée sur {ANNONCES.replace('https://', '')} arrive ici avec un texte et cinq photos proposés.
            Relisez, ajustez si besoin, puis publiez sur la page Facebook et le compte Instagram de l&apos;agence. Rien ne part sans
            votre validation, et l&apos;agent s&apos;inspire de vos corrections pour les textes suivants.
          </p>
        </div>
        {data && (
          <form
            className="flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void propose()
            }}
          >
            <label className="block">
              <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-muted">Proposer une annonce</span>
              <select value={candidate} onChange={(event) => setCandidate(event.target.value)} className={`${fieldCls} min-w-[16rem]`}>
                <option value="">Choisir une voiture en ligne…</option>
                {data.candidates.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title.slice(0, 60)} · {formatPrice(item.price)}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" disabled={!candidate || busy} className={ghostBtn}>
              Préparer
            </button>
          </form>
        )}
      </header>

      {data && (
        <form
          className={`${cardCls} flex flex-wrap items-end gap-2 py-3`}
          onSubmit={(event) => {
            event.preventDefault()
            void proposeDrop()
          }}
        >
          <div className="mr-2">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-graphite">Baisse de prix</p>
            <p className="text-[11px] text-muted">Détectée automatiquement à la synchronisation ; ou préparez-la ici en indiquant l&apos;ancien prix.</p>
          </div>
          <label className="block">
            <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-muted">Voiture</span>
            <select value={dropListing} onChange={(event) => setDropListing(event.target.value)} className={`${fieldCls} min-w-[16rem]`}>
              <option value="">Choisir…</option>
              {data.vehicles.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title.slice(0, 60)} · {formatPrice(item.price)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-muted">Ancien prix (€)</span>
            <input inputMode="numeric" value={dropPrevious} onChange={(event) => setDropPrevious(event.target.value)} className={`${fieldCls} w-32`} placeholder="ex. 14 990" />
          </label>
          <button type="submit" disabled={!dropListing || !dropPrevious || busy} className={ghostBtn}>
            Préparer
          </button>
        </form>
      )}

      <ErrorBanner message={error} onClose={() => setError(null)} />

      {data && !data.configured && (
        <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Accès Meta non configuré sur le serveur : les propositions s&apos;accumulent ici, mais la publication échouera tant que le
          jeton n&apos;est pas en place.
        </p>
      )}

      {!data && !error && <p className="text-sm text-muted">Chargement…</p>}

      {data && (
        <>
          <section className="space-y-4">
            <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-graphite">
              À valider {pending.length > 0 && <span className="ml-1 rounded-full bg-accent px-2 py-0.5 text-[11px] text-white">{pending.length}</span>}
            </h2>
            {pending.length === 0 && failed.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-line bg-white p-8 text-center text-sm text-graphite">
                Aucune publication en attente. La prochaine annonce mise en ligne apparaîtra ici automatiquement.
              </div>
            ) : (
              [...failed, ...pending].map((item) => <PostEditor key={item.id} post={item} onChange={replace} onError={setError} />)
            )}
          </section>

          {amending && data.posts.some((item) => item.id === amending) && (
            <section className="space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-graphite">Modifier une publication en ligne</h2>
              <PostEditor
                key={`amend-${amending}`}
                post={data.posts.find((item) => item.id === amending)!}
                amend
                onChange={(next) => {
                  replace(next)
                  if (next.status === 'publie') setAmending(null)
                }}
                onError={setError}
                onClose={() => setAmending(null)}
              />
            </section>
          )}

          {done.length > 0 && (
            <section className={cardCls}>
              <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-graphite">Historique</h2>
              <p className="mt-1 text-[11px] text-muted">
                « Modifier » corrige le texte sur Facebook sans perdre les j&apos;aime ; sur Instagram, l&apos;ancienne publication est supprimée et une nouvelle est publiée.
              </p>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-line">
                      <th className={thCls}>Date</th>
                      <th className={thCls}>Voiture</th>
                      <th className={thCls}>Décision</th>
                      <th className={thCls}>Liens</th>
                      <th className={thCls}>Par</th>
                      <th className={thCls} />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {done.map((item) => (
                      <tr key={item.id}>
                        <td className={`${tdCls} whitespace-nowrap text-muted`}>{formatDay(item.decided_at ?? item.created_at)}</td>
                        <td className={tdCls}>
                          <a href={`${ANNONCES}/${item.listing.slug}`} target="_blank" rel="noreferrer" className="hover:underline">
                            {item.listing.title.slice(0, 70)}
                          </a>
                          {item.kind === 'baisse_prix' && <span className="ml-2 rounded-full bg-paper px-2 py-0.5 text-[11px] text-graphite">Baisse de prix</span>}
                        </td>
                        <td className={tdCls}>
                          {item.status === 'publie' ? (
                            <>
                              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">Publiée</span>
                              {item.amended_at && <span className="ml-2 text-xs text-muted">modifiée le {formatDay(item.amended_at)}</span>}
                            </>
                          ) : (
                            <span className="rounded-full bg-paper px-2 py-0.5 text-xs font-medium text-muted">Ignorée</span>
                          )}
                        </td>
                        <td className={`${tdCls} space-x-3 whitespace-nowrap`}>
                          {item.facebook_url && (
                            <a href={item.facebook_url} target="_blank" rel="noreferrer" className="text-accent-ink hover:underline">
                              Facebook
                            </a>
                          )}
                          {item.instagram_url && (
                            <a href={item.instagram_url} target="_blank" rel="noreferrer" className="text-accent-ink hover:underline">
                              Instagram
                            </a>
                          )}
                        </td>
                        <td className={`${tdCls} text-muted`}>{item.decided_by ?? '—'}</td>
                        <td className={`${tdCls} whitespace-nowrap text-right`}>
                          {item.status === 'publie' && (
                            <button type="button" onClick={() => setAmending(item.id)} className="text-xs text-accent-ink hover:underline">
                              Modifier
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  )
}

function PostEditor({
  post: initial,
  amend = false,
  onChange,
  onError,
  onClose,
}: {
  post: SocialPostWithListing
  /** Modification d'une publication déjà en ligne : on applique la correction aux canaux cochés. */
  amend?: boolean
  onChange: (post: SocialPostWithListing) => void
  onError: (message: string | null) => void
  onClose?: () => void
}) {
  const [text, setText] = useState(initial.text)
  const [photos, setPhotos] = useState<string[]>(initial.photos)
  const [channels, setChannels] = useState<SocialChannel[]>(initial.channels)
  const [apply, setApply] = useState<SocialChannel[]>(initial.channels)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [preview, setPreview] = useState(false)

  useEffect(() => {
    setText(initial.text)
    setPhotos(initial.photos)
    setChannels(initial.channels)
  }, [initial.text, initial.photos, initial.channels])

  const listing = initial.listing
  const dirty = text !== initial.text || photos.join() !== initial.photos.join() || channels.join() !== initial.channels.join()
  const posted = { facebook: Boolean(initial.facebook_post_id), instagram: Boolean(initial.instagram_media_id) }
  const photosChanged = photos.join() !== initial.photos.join()
  const textChanged = text.trim() !== initial.text.trim()
  /** Ce que la modification fera sur chaque canal, pour le dire avant de confirmer. */
  const amendEffect: Record<SocialChannel, string> = {
    facebook: !posted.facebook ? 'publiée' : photosChanged ? 'supprimée puis republiée (photos changées, j’aime perdus)' : 'texte corrigé sur place',
    instagram: !posted.instagram ? 'publiée' : 'ancienne supprimée, nouvelle publiée (j’aime et commentaires perdus)',
  }

  function togglePhoto(url: string) {
    setPhotos((current) => {
      if (current.includes(url)) return current.filter((item) => item !== url)
      if (current.length >= 10) return current
      return [...current, url]
    })
  }

  async function run(action: 'texte' | 'enregistrer' | 'ignorer' | 'publier' | 'modifier') {
    setBusy(action)
    onError(null)
    try {
      const body: Record<string, unknown> = { action, id: initial.id }
      if (action === 'enregistrer' || action === 'publier') Object.assign(body, { text, photos, channels })
      if (action === 'modifier') Object.assign(body, { text, photos, channels, apply })
      onChange(await post(body))
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : 'Action impossible.')
    } finally {
      setBusy(null)
      setConfirm(false)
    }
  }

  const channelLabel = SOCIAL_CHANNELS.filter((item) => channels.includes(item.key))
    .map((item) => item.label)
    .join(' et ')

  return (
    <article className={`${cardCls} ${initial.status === 'erreur' ? 'border-red-200' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted">
            {amend ? `Publiée le ${formatDay(initial.published_at ?? initial.created_at)} · modification` : initial.status === 'erreur' ? 'Échec de publication' : 'Proposition'}
            {!amend && ` · ${formatDay(initial.created_at)}`}
            <span className={`ml-2 rounded-full px-2 py-0.5 ${initial.kind === 'baisse_prix' ? 'bg-accent text-white' : 'bg-paper text-graphite'}`}>{SOCIAL_KIND_LABELS[initial.kind]}</span>
            {listing.status !== 'active' && <span className="ml-2 rounded-full bg-red-50 px-2 py-0.5 text-red-700">Annonce retirée</span>}
          </p>
          <h3 className="mt-1 text-base font-semibold">
            <a href={`${ANNONCES}/${listing.slug}`} target="_blank" rel="noreferrer" className="hover:underline">
              {listing.title}
            </a>
          </h3>
          <p className="text-sm text-graphite">
            {initial.kind === 'baisse_prix' && initial.previous_price ? (
              <>
                <s className="text-muted">{formatPrice(initial.previous_price)}</s> → <strong>{formatPrice(initial.new_price ?? listing.price)}</strong>
              </>
            ) : (
              formatPrice(listing.price)
            )}
          </p>
        </div>
        <button type="button" onClick={() => setPreview((value) => !value)} className={`${ghostBtn} text-xs`}>
          {preview ? 'Masquer l’aperçu' : 'Aperçu du post'}
        </button>
      </div>

      {initial.error && <pre className="mt-3 whitespace-pre-wrap rounded-xl bg-red-50 px-3 py-2 text-xs text-red-800">{initial.error}</pre>}

      <div className="mt-4 grid gap-5 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <div className="flex items-baseline justify-between">
            <span className="text-xs font-medium uppercase tracking-wide text-muted">
              Photos · {photos.length} sélectionnée{photos.length > 1 ? 's' : ''} (conseillé : {SOCIAL_PHOTO_COUNT})
            </span>
            <span className="text-[11px] text-muted">Cliquez pour ajouter ou retirer, l&apos;ordre suit vos clics</span>
          </div>
          <ul className="mt-2 grid max-h-[26rem] grid-cols-3 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-4">
            {listing.photos.map((url, index) => {
              const rank = photos.indexOf(url)
              return (
                <li key={url}>
                  <button
                    type="button"
                    onClick={() => togglePhoto(url)}
                    className={`relative block aspect-[4/3] w-full overflow-hidden rounded-lg border-2 transition ${
                      rank >= 0 ? 'border-accent' : 'border-transparent opacity-60 hover:opacity-100'
                    }`}
                    aria-pressed={rank >= 0}
                    aria-label={`Photo ${index + 1}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" />
                    {rank >= 0 && (
                      <span className="absolute left-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-[11px] font-semibold text-white">
                        {rank + 1}
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>

        <div className="flex flex-col">
          <div className="flex items-baseline justify-between">
            <label htmlFor={`text-${initial.id}`} className="text-xs font-medium uppercase tracking-wide text-muted">
              Texte de la publication
              <span className="ml-2 normal-case tracking-normal text-[11px] font-normal">
                {initial.text_source === 'agent'
                  ? '· rédigé par l’agent d’après vos corrections'
                  : initial.text_source === 'admin'
                    ? '· votre version'
                    : '· texte de départ, l’agent le réécrit sous peu'}
              </span>
            </label>
            {!amend && (
              <button type="button" onClick={() => run('texte')} disabled={busy !== null} className="text-xs text-accent-ink hover:underline disabled:opacity-50">
                {busy === 'texte' ? 'Nouvelle proposition…' : 'Autre proposition'}
              </button>
            )}
          </div>
          <textarea
            id={`text-${initial.id}`}
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={14}
            className={`${fieldCls} mt-2 min-h-[18rem] flex-1 resize-y font-normal leading-relaxed`}
          />
          <p className="mt-1 flex justify-between gap-3 text-[11px] text-muted">
            <span>Vos modifications servent de modèle aux prochains textes.</span>
            <span>{text.length} caractères · Instagram coupe à 2 200</span>
          </p>

          {amend ? (
            <>
              <div className="mt-3 space-y-1.5 text-sm">
                {SOCIAL_CHANNELS.map((item) => (
                  <label key={item.key} className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={apply.includes(item.key)}
                      onChange={(event) => setApply((current) => (event.target.checked ? [...current, item.key] : current.filter((key) => key !== item.key)))}
                      className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]"
                    />
                    <span>
                      {item.label} <span className="text-xs text-muted">· {amendEffect[item.key]}</span>
                    </span>
                  </label>
                ))}
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {confirm ? (
                  <>
                    <span className="text-sm">
                      Appliquer la modification sur {SOCIAL_CHANNELS.filter((item) => apply.includes(item.key)).map((item) => item.label).join(' et ')} ?
                    </span>
                    <button type="button" onClick={() => run('modifier')} disabled={busy !== null} className={primaryBtn}>
                      {busy === 'modifier' ? 'Modification…' : 'Oui, appliquer'}
                    </button>
                    <button type="button" onClick={() => setConfirm(false)} disabled={busy !== null} className={ghostBtn}>
                      Annuler
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setConfirm(true)}
                      disabled={busy !== null || !apply.length || !photos.length || text.trim().length < 10 || (!textChanged && !photosChanged)}
                      className={primaryBtn}
                    >
                      Appliquer la modification
                    </button>
                    <button type="button" onClick={onClose} disabled={busy !== null} className={ghostBtn}>
                      Fermer
                    </button>
                  </>
                )}
              </div>
            </>
          ) : (
            <>
          <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
            {SOCIAL_CHANNELS.map((item) => (
              <label key={item.key} className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={channels.includes(item.key)}
                  disabled={posted[item.key]}
                  onChange={(event) => setChannels((current) => (event.target.checked ? [...current, item.key] : current.filter((key) => key !== item.key)))}
                  className="h-4 w-4 accent-[var(--color-accent)]"
                />
                {item.label}
                {posted[item.key] && <span className="text-xs text-emerald-700">déjà publié</span>}
              </label>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {confirm ? (
              <>
                <span className="text-sm">Publier maintenant sur {channelLabel} ?</span>
                <button type="button" onClick={() => run('publier')} disabled={busy !== null} className={primaryBtn}>
                  {busy === 'publier' ? 'Publication…' : 'Oui, publier'}
                </button>
                <button type="button" onClick={() => setConfirm(false)} disabled={busy !== null} className={ghostBtn}>
                  Annuler
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setConfirm(true)}
                  disabled={busy !== null || !channels.length || !photos.length || text.trim().length < 10 || listing.status !== 'active'}
                  className={primaryBtn}
                >
                  {initial.status === 'erreur' ? 'Réessayer la publication' : `Publier sur ${channelLabel || '…'}`}
                </button>
                {dirty && (
                  <button type="button" onClick={() => run('enregistrer')} disabled={busy !== null} className={ghostBtn}>
                    {busy === 'enregistrer' ? 'Enregistrement…' : 'Enregistrer le brouillon'}
                  </button>
                )}
                <button type="button" onClick={() => run('ignorer')} disabled={busy !== null} className={`${ghostBtn} ml-auto`}>
                  {busy === 'ignorer' ? '…' : 'Ignorer'}
                </button>
              </>
            )}
          </div>
            </>
          )}
        </div>
      </div>

      {preview && (
        <div className="mt-5 grid gap-4 border-t border-line pt-5 lg:grid-cols-2">
          <PhonePreview title="Facebook" text={text} photos={photos} />
          <PhonePreview title="Instagram" text={text} photos={photos} square />
        </div>
      )}
    </article>
  )
}

/** Aperçu approximatif : la première photo, le texte, le nombre de photos. */
function PhonePreview({ title, text, photos, square = false }: { title: string; text: string; photos: string[]; square?: boolean }) {
  return (
    <div className="mx-auto w-full max-w-sm overflow-hidden rounded-2xl border border-line bg-white text-sm shadow-sm">
      <div className="flex items-center gap-2 px-3 py-2">
        <span className="h-8 w-8 rounded-full bg-ink" aria-hidden />
        <div>
          <p className="font-semibold leading-tight">Transakauto Montluçon</p>
          <p className="text-[11px] text-muted">{title}</p>
        </div>
      </div>
      {photos[0] && (
        <div className={`relative ${square ? 'aspect-square' : 'aspect-[4/3]'} bg-ink-soft`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photos[0]} alt="" className="h-full w-full object-cover" />
          {photos.length > 1 && <span className="absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] text-white">1/{photos.length}</span>}
        </div>
      )}
      <p className="whitespace-pre-line px-3 py-3 text-[13px] leading-relaxed text-ink">{text}</p>
    </div>
  )
}
