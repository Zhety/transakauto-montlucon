import Link from 'next/link'
import { coverPhoto, formatKm, formatPrice, humanTitle, listingPath, type Listing } from '@/lib/listings'
import { TapCard } from './tap-card'

function Icon({ name }: { name: 'km' | 'gear' | 'calendar' }) {
  const paths = {
    km: 'M12 3a9 9 0 0 0-9 9h2a7 7 0 1 1 14 0h2a9 9 0 0 0-9-9Zm0 6-3.5 5.5L12 13l3.5 1.5L12 9Z',
    gear: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm8.9 3-2.1-.4a7 7 0 0 0-.7-1.7l1.2-1.8-1.4-1.4-1.8 1.2a7 7 0 0 0-1.7-.7L14 3.1h-4l-.4 2.1a7 7 0 0 0-1.7.7L6.1 4.7 4.7 6.1l1.2 1.8a7 7 0 0 0-.7 1.7L3.1 10v4l2.1.4a7 7 0 0 0 .7 1.7l-1.2 1.8 1.4 1.4 1.8-1.2a7 7 0 0 0 1.7.7l.4 2.1h4l.4-2.1a7 7 0 0 0 1.7-.7l1.8 1.2 1.4-1.4-1.2-1.8a7 7 0 0 0 .7-1.7l2.1-.4v-4Z',
    calendar: 'M7 2v2H4a1 1 0 0 0-1 1v15a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1h-3V2h-2v2H9V2H7Zm-2 7h14v10H5V9Z',
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="h-4 w-4 shrink-0 fill-current opacity-50">
      <path d={paths[name]} />
    </svg>
  )
}

/** Carte d'une annonce, dans l'esprit du catalogue du réseau. */
export function ListingCard({ listing, priority = false }: { listing: Listing; priority?: boolean }) {
  const cover = coverPhoto(listing)
  return (
    <TapCard className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-sm hover:shadow-md">
      <div className="relative aspect-[4/3] overflow-hidden bg-ink-soft">
        {cover ? (
          // Photos hébergées par le réseau (mytransak) : balise classique, pas d'optimisation Vercel.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={cover}
            alt={`${humanTitle(listing.title)} d'occasion à Montluçon`}
            width={1600}
            height={1200}
            loading={priority ? 'eager' : 'lazy'}
            fetchPriority={priority ? 'high' : undefined}
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-white/50">Photos à venir</div>
        )}
        {listing.photos.length > 1 && (
          <span className="absolute left-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-medium text-ink">
            {listing.photos.length} photos
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col p-4">
        <h3 className="text-sm font-semibold uppercase leading-snug text-ink">
          <Link href={listingPath(listing)} className="after:absolute after:inset-0">
            {listing.title}
          </Link>
        </h3>
        {listing.model && <p className="mt-1 text-xs font-medium uppercase tracking-wide text-accent-ink">{listing.model}</p>}
        <div className="mt-auto flex items-end justify-between gap-3 pt-3">
          <span className="text-lg font-semibold text-ink">{formatPrice(listing.price)}</span>
          {listing.region && <span className="text-xs text-muted">{listing.region}</span>}
        </div>
      </div>
      <ul className="flex divide-x divide-line border-t border-line bg-white text-xs text-graphite">
        <li className="flex flex-auto items-center justify-center gap-1.5 whitespace-nowrap px-2 py-2.5">
          <Icon name="km" />
          {formatKm(listing.mileage)}
        </li>
        <li className="flex flex-auto items-center justify-center gap-1.5 whitespace-nowrap px-2 py-2.5">
          <Icon name="gear" />
          {listing.transmission ?? '—'}
        </li>
        <li className="flex flex-auto items-center justify-center gap-1.5 whitespace-nowrap px-2 py-2.5">
          <Icon name="calendar" />
          {listing.year ?? '—'}
        </li>
      </ul>
    </TapCard>
  )
}
