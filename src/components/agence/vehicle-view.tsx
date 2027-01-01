'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { formatDay, formatEuros } from '@/lib/agency'
import { type Listing, listingSpecs, listingUrl, shortTitle } from '@/lib/listings'
import { PLAQUETTE_STATUS_LABELS } from '@/lib/plaquette/queue'
import { SOCIAL_KIND_LABELS, type SocialPost } from '@/lib/social'
import { HISTORY_STATUS_LABELS, type ListingHistory, type ListingPriceChange, type VehiclePlaquette, type VehiclePlaquetteSend, type VehicleSale, historySummaryText, priceDropPercent } from '@/lib/vehicles'
import { ErrorBanner, IconMail, IconPdf, cardCls, fieldCls, ghostBtn, primaryBtn, tdCls, tdRight, thCls, thRight } from './ui'
import { HistoryChip } from './vehicles-view'

const formatPrice = (value: number | null | undefined) => (value == null ? 'Prix sur demande' : formatEuros(value))

type VehicleListing = Listing & { price_previous: number | null; price_changed_at: string | null }

const formatWhen = (iso: string) => `${formatDay(iso)} ${new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`

async function act(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await fetch('/api/agence/vehicules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown> & { error?: string }
  if (!response.ok) throw new Error(json.error ?? `Le serveur a répondu ${response.status}`)
  return json
}

/**
 * Fiche d'un véhicule du stock dans l'espace agence. L'essentiel : le bloc
 * « Historique d'entretien » avec son texte prêt à copier pour un acheteur
 * (Leboncoin, e-mail), le bouton de relecture des pièces du mandat, et la
 * préparation d'une publication « baisse de prix ».
 */
export function VehicleView({
  listing,
  history,
  changes,
  posts,
  sales,
  plaquettes,
  plaquetteSends,
  listBase,
  publicationsHref,
  ventesHref,
}: {
  listing: VehicleListing
  history: ListingHistory | null
  changes: ListingPriceChange[]
  posts: SocialPost[]
  sales: VehicleSale[]
  plaquettes: VehiclePlaquette[]
  /** Envois de la plaquette par e-mail (réponses automatiques aux contacts des sites d'annonces). */
  plaquetteSends: VehiclePlaquetteSend[]
  listBase: string
  publicationsHref: string
  ventesHref: string
}) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [dropOpen, setDropOpen] = useState(false)
  const [previousPrice, setPreviousPrice] = useState(listing.price_previous ? String(listing.price_previous) : '')
  const [showAllEquipment, setShowAllEquipment] = useState(false)

  const summary = history?.summary_text || (history?.history ? historySummaryText(listing, history.history) : '')
  const drop = priceDropPercent(listing.price_previous, listing.price)
  const specs = listingSpecs(listing)

  async function copy() {
    try {
      await navigator.clipboard.writeText(summary)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      setError('Copie impossible : sélectionnez le texte et copiez-le à la main.')
    }
  }

  async function reread() {
    setBusy('relire')
    setError(null)
    try {
      await act({ action: 'relire', listingId: listing.id })
      router.refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Relecture impossible.')
    } finally {
      setBusy(null)
    }
  }

  async function proposeDrop() {
    const value = Number(previousPrice.replace(/\D/g, ''))
    if (!value) return setError('Indiquez l’ancien prix.')
    setBusy('baisse')
    setError(null)
    try {
      await act({ action: 'baisse_prix', listingId: listing.id, previousPrice: value })
      setDropOpen(false)
      router.push(publicationsHref)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Proposition impossible.')
    } finally {
      setBusy(null)
    }
  }

  const pendingDrop = posts.find((post) => post.kind === 'baisse_prix' && post.status === 'a_valider')
  const sale = sales.find((item) => !item.draft) ?? sales[0] ?? null
  const plaquetteOpen = plaquettes.find((item) => item.status === 'en_attente' || item.status === 'en_cours') ?? null

  /** Demande de plaquette : le service du Mac la produit et la dépose ici (quelques minutes). */
  async function requestPlaquette() {
    setBusy('plaquette')
    setError(null)
    try {
      const response = await fetch('/api/agence/vehicules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'plaquette', listingId: listing.id }) })
      const json = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) throw new Error(json.error ?? 'Demande impossible')
      router.refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Demande impossible')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-6">
      <nav className="text-sm text-muted">
        <Link href={listBase} className="hover:underline">
          Véhicules
        </Link>{' '}
        / <span className="font-mono text-xs">{listing.source_ref}</span>
      </nav>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted">
            {listing.source_ref}
            {listing.status !== 'active' && <span className="ml-2 rounded-full bg-red-50 px-2 py-0.5 text-red-700">Retiré{listing.removed_at ? ` le ${formatDay(listing.removed_at)}` : ''}</span>}
          </p>
          <h1 className="mt-1 text-2xl font-semibold">{shortTitle(listing)}</h1>
          <p className="text-sm text-graphite">{listing.title}</p>
          <p className="mt-2 text-xs text-muted">
            En ligne depuis le {formatDay(listing.first_seen_at)} ·{' '}
            <a href={listingUrl(listing)} target="_blank" rel="noreferrer" className="text-accent-ink hover:underline">
              fiche sur le site annonces
            </a>
            {history?.mandate_url && (
              <>
                {' '}
                ·{' '}
                <a href={history.mandate_url} target="_blank" rel="noreferrer" className="text-accent-ink hover:underline">
                  mandat mytransak
                </a>
              </>
            )}
          </p>
        </div>
        <div className="text-right">
          <p className="text-3xl font-semibold tabular-nums tracking-tight">{formatPrice(listing.price)}</p>
          {drop !== null && (
            <p className="text-sm text-muted">
              <s>{formatPrice(listing.price_previous)}</s> <span className="font-medium text-accent-ink">−{drop} %</span>
              {listing.price_changed_at && <span> · baisse du {formatDay(listing.price_changed_at)}</span>}
            </p>
          )}
          {listing.fees != null && <p className="text-xs text-muted">hors frais d’intermédiation {formatPrice(listing.fees)}</p>}
        </div>
      </header>

      <ErrorBanner message={error} onClose={() => setError(null)} />

      {listing.photos.length > 0 && (
        <ul className="flex gap-2 overflow-x-auto pb-1">
          {listing.photos.slice(0, 8).map((url) => (
            <li key={url} className="h-24 w-32 shrink-0 overflow-hidden rounded-xl bg-ink-soft">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" />
            </li>
          ))}
          {listing.photos.length > 8 && <li className="flex h-24 w-20 shrink-0 items-center justify-center rounded-xl bg-paper text-xs text-muted">+{listing.photos.length - 8}</li>}
        </ul>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.25fr_1fr]">
        {/* Historique d'entretien */}
        <section className={cardCls}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-graphite">Historique d’entretien</h2>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-graphite">
                <HistoryChip status={history?.status ?? null} />
                {history?.read_at && <span className="text-xs text-muted">lu le {formatWhen(history.read_at)}</span>}
                {history?.checked_at && history.status !== 'a_lire' && <span className="text-xs text-muted">· pièces vérifiées le {formatWhen(history.checked_at)}</span>}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {summary && (
                <button type="button" onClick={() => void copy()} className={primaryBtn}>
                  {copied ? 'Copié ✓' : 'Copier pour l’acheteur'}
                </button>
              )}
              <button type="button" onClick={() => void reread()} disabled={busy !== null || history?.status === 'en_cours'} className={ghostBtn}>
                {busy === 'relire' ? '…' : history?.status === 'en_cours' ? 'Lecture en cours' : 'Relire les pièces du mandat'}
              </button>
            </div>
          </div>

          {history?.status === 'erreur' && history.error && <pre className="mt-3 whitespace-pre-wrap rounded-xl bg-red-50 px-3 py-2 text-xs text-red-800">{history.error}</pre>}

          {history?.status === 'sans_piece' && (
            <p className="mt-4 rounded-xl border border-dashed border-line bg-paper px-4 py-3 text-sm text-graphite">
              Aucune pièce d’entretien ni de contrôle technique n’est déposée sur le mandat mytransak. Le commercial peut scanner les factures et le
              procès-verbal en un PDF nommé « ENTRETIEN … » et le déposer dans les documents du mandat : l’historique sera lu dans la journée, ou tout
              de suite avec « Relire les pièces du mandat ».
            </p>
          )}

          {(!history || history.status === 'a_lire' || history.status === 'en_cours') && (
            <p className="mt-4 text-sm text-muted">
              {history?.status === 'en_cours' ? 'Le service du Mac lit les pièces du mandat…' : 'En attente de lecture par le service du Mac de l’agence (quelques minutes).'}
            </p>
          )}

          {summary && (
            <>
              <textarea
                readOnly
                value={summary}
                rows={Math.min(22, summary.split('\n').length + 1)}
                onFocus={(event) => event.currentTarget.select()}
                className={`${fieldCls} mt-4 w-full resize-y font-normal leading-relaxed`}
                aria-label="Texte de l'historique à copier"
              />
              <p className="mt-1 text-[11px] text-muted">Texte sans aucune coordonnée du propriétaire : seuls les faits, dates, kilométrages et montants.</p>
            </>
          )}

          {history?.history?.maintenance?.items.length ? (
            <div className="mt-5 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line">
                    <th className={thCls}>Date</th>
                    <th className={thCls}>Km</th>
                    <th className={thCls}>Intervention</th>
                    <th className={thRight}>Montant</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {history.history.maintenance.items.map((item, index) => (
                    <tr key={index}>
                      <td className={`${tdCls} whitespace-nowrap`}>{item.date}</td>
                      <td className={`${tdCls} whitespace-nowrap text-graphite`}>{item.mileage ?? '—'}</td>
                      <td className={tdCls}>{item.work}</td>
                      <td className={`${tdRight} whitespace-nowrap tabular-nums`}>{item.amountEur ? formatPrice(item.amountEur) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {history && history.documents.length > 0 && (
            <div className="mt-5">
              <h3 className="text-[11px] font-medium uppercase tracking-wide text-muted">Pièces lues sur le mandat</h3>
              <ul className="mt-1 space-y-0.5 text-xs text-graphite">
                {history.documents.map((document) => (
                  <li key={document.id}>
                    <span className="font-medium">{document.label}</span> · {document.filename}
                    {document.sentOn && <span className="text-muted"> · déposée le {document.sentOn}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <div className="space-y-6">
          {/* Caractéristiques */}
          <section className={cardCls}>
            <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-graphite">Caractéristiques</h2>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              {specs.map((row) => (
                <div key={row.label} className="contents">
                  <dt className="text-muted">{row.label}</dt>
                  <dd className="font-medium">{row.value}</dd>
                </div>
              ))}
            </dl>
            {listing.equipment.length > 0 && (
              <div className="mt-4">
                <h3 className="text-[11px] font-medium uppercase tracking-wide text-muted">Équipements ({listing.equipment.length})</h3>
                <p className="mt-1 text-xs leading-relaxed text-graphite">{(showAllEquipment ? listing.equipment : listing.equipment.slice(0, 18)).join(' · ')}</p>
                {listing.equipment.length > 18 && (
                  <button type="button" onClick={() => setShowAllEquipment((value) => !value)} className="mt-1 text-xs text-accent-ink hover:underline">
                    {showAllEquipment ? 'Réduire' : 'Tout afficher'}
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Prix et baisse de prix */}
          <section className={cardCls}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-graphite">Prix</h2>
              {listing.status === 'active' && !dropOpen && (
                <button type="button" onClick={() => setDropOpen(true)} className={`${ghostBtn} text-xs`} disabled={Boolean(pendingDrop)}>
                  {pendingDrop ? 'Baisse de prix à valider' : 'Publier une baisse de prix'}
                </button>
              )}
            </div>
            {pendingDrop && (
              <p className="mt-2 text-xs text-graphite">
                Une publication « baisse de prix » attend votre validation dans{' '}
                <Link href={publicationsHref} className="text-accent-ink hover:underline">
                  Réseaux sociaux
                </Link>
                .
              </p>
            )}
            {dropOpen && (
              <form
                className="mt-3 flex flex-wrap items-end gap-2 rounded-xl bg-paper p-3"
                onSubmit={(event) => {
                  event.preventDefault()
                  void proposeDrop()
                }}
              >
                <label className="block">
                  <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-muted">Ancien prix (€)</span>
                  <input inputMode="numeric" value={previousPrice} onChange={(event) => setPreviousPrice(event.target.value)} className={`${fieldCls} w-32`} placeholder="ex. 14 990" />
                </label>
                <p className="text-sm text-graphite">
                  → <strong>{formatPrice(listing.price)}</strong> aujourd’hui
                </p>
                <button type="submit" disabled={busy !== null} className={primaryBtn}>
                  {busy === 'baisse' ? '…' : 'Préparer la publication'}
                </button>
                <button type="button" onClick={() => setDropOpen(false)} className={ghostBtn}>
                  Annuler
                </button>
                <p className="w-full text-[11px] text-muted">Le texte et les photos arrivent dans « Réseaux sociaux » pour relecture : rien n’est publié sans validation.</p>
              </form>
            )}
            {changes.length > 0 ? (
              <ul className="mt-3 space-y-1 text-sm">
                {changes.map((change) => (
                  <li key={change.id} className="flex justify-between gap-3">
                    <span className="text-muted">{formatDay(change.changed_at)}</span>
                    <span className="tabular-nums">
                      {formatPrice(change.old_price)} → <strong>{formatPrice(change.new_price)}</strong>
                      {change.old_price && change.new_price ? (
                        <span className={`ml-2 text-xs ${change.new_price < change.old_price ? 'text-accent-ink' : 'text-muted'}`}>
                          {change.new_price < change.old_price ? '−' : '+'}
                          {formatPrice(Math.abs(change.new_price - change.old_price))}
                        </span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-muted">Aucun changement de prix depuis la mise en ligne.</p>
            )}
          </section>

          {/* Vente rattachée (même numéro VO dans l'onglet Ventes) */}
          <section className={cardCls}>
            <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-graphite">Vente</h2>
            {sale ? (
              <p className="mt-3 text-sm">
                {sale.draft ? 'Brouillon de vente' : 'Vendu'} le <strong>{formatDay(sale.sold_at)}</strong>
                {sale.seller_name ? ` par ${sale.seller_name}` : ''}
                {sales.length > 1 && <span className="text-xs text-muted"> · {sales.length} ventes portent ce numéro VO</span>}
                <Link href={`${ventesHref}?q=${encodeURIComponent(listing.source_ref)}`} className="ml-2 text-xs text-accent-ink hover:underline">
                  voir dans Ventes
                </Link>
              </p>
            ) : (
              <p className="mt-3 text-sm text-muted">
                Aucune vente saisie avec ce numéro VO.{' '}
                <Link href={`${ventesHref}?vo=${listing.source_ref}&vehicule=${encodeURIComponent(shortTitle(listing))}`} className="text-accent-ink hover:underline">
                  Saisir la vente
                </Link>
              </p>
            )}
          </section>

          {/* Plaquette PDF (produite par le service du Mac) */}
          <section className={cardCls}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-graphite">
                Plaquette PDF
                {plaquettes.some((item) => item.status === 'prete') && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium normal-case tracking-normal text-emerald-700" title="Plaquette PDF faite">
                    <IconPdf className="h-3.5 w-3.5" />
                    faite
                  </span>
                )}
              </h2>
              <button type="button" onClick={() => void requestPlaquette()} disabled={busy === 'plaquette' || Boolean(plaquetteOpen)} className={ghostBtn}>
                {plaquetteOpen ? 'Plaquette en préparation…' : busy === 'plaquette' ? 'Envoi…' : plaquettes.length ? 'Refaire la plaquette' : 'Demander la plaquette'}
              </button>
            </div>
            {plaquettes.length === 0 ? (
              <p className="mt-3 text-sm text-muted">Aucune plaquette pour ce véhicule. La demande est traitée par le service du Mac de l’agence en quelques minutes.</p>
            ) : (
              <ul className="mt-3 space-y-1.5 text-sm">
                {plaquettes.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-muted">{formatWhen(item.created_at)}</span>
                    <span>
                      {item.status === 'prete' && item.download_url ? (
                        <a href={item.download_url} className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 hover:underline">
                          Télécharger le PDF
                        </a>
                      ) : (
                        <span className={`rounded-full px-2 py-0.5 text-xs ${item.status === 'erreur' ? 'bg-red-50 text-red-700' : 'bg-sky-50 text-sky-700'}`} title={item.error ?? undefined}>
                          {PLAQUETTE_STATUS_LABELS[item.status]}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {plaquetteSends.length > 0 && (
              <div className="mt-3 border-t border-line pt-3 text-sm">
                <p className="flex items-center gap-1.5 font-medium">
                  <IconMail className="h-4 w-4 text-emerald-700" />
                  Envoyée {plaquetteSends.length} fois par e-mail
                </p>
                <ul className="mt-1.5 space-y-1 text-xs text-muted">
                  {plaquetteSends.slice(0, 8).map((send, index) => (
                    <li key={`${send.sent_at}-${index}`}>
                      {formatWhen(send.sent_at)} · contact {send.source === 'leboncoin' ? 'Leboncoin' : send.source}
                      {send.trial ? ' · envoi d’essai' : ''}
                    </li>
                  ))}
                  {plaquetteSends.length > 8 && <li>… et {plaquetteSends.length - 8} autres</li>}
                </ul>
              </div>
            )}
          </section>

          {/* Publications */}
          <section className={cardCls}>
            <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-graphite">Publications</h2>
            {posts.length === 0 ? (
              <p className="mt-3 text-sm text-muted">Aucune publication pour ce véhicule.</p>
            ) : (
              <ul className="mt-3 space-y-1.5 text-sm">
                {posts.map((post) => (
                  <li key={post.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <span className="font-medium">{SOCIAL_KIND_LABELS[post.kind]}</span>
                      {post.kind === 'baisse_prix' && post.previous_price && (
                        <span className="text-xs text-muted">
                          {' '}
                          · {formatPrice(post.previous_price)} → {formatPrice(post.new_price)}
                        </span>
                      )}
                      <span className="block text-xs text-muted">{formatDay(post.decided_at ?? post.created_at)}</span>
                    </span>
                    <span>
                      {post.status === 'publie' && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">Publiée</span>}
                      {post.status === 'a_valider' && (
                        <Link href={publicationsHref} className="rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-white">
                          À valider
                        </Link>
                      )}
                      {post.status === 'ignore' && <span className="rounded-full bg-paper px-2 py-0.5 text-xs text-muted">Ignorée</span>}
                      {post.status === 'erreur' && <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700">Échec</span>}
                      {post.facebook_url && (
                        <a href={post.facebook_url} target="_blank" rel="noreferrer" className="ml-2 text-xs text-accent-ink hover:underline">
                          Facebook
                        </a>
                      )}
                      {post.instagram_url && (
                        <a href={post.instagram_url} target="_blank" rel="noreferrer" className="ml-2 text-xs text-accent-ink hover:underline">
                          Instagram
                        </a>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
