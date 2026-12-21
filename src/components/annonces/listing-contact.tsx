import { ListingRequest } from '@/components/annonces/listing-request'
import { SITE } from '@/lib/site'

/**
 * Bloc contact de la fiche véhicule : le téléphone et l'e-mail de l'agence,
 * bien visibles et cliquables, puis les boutons « Réserver ce véhicule » et
 * « Plaquette PDF de ce véhicule » (masqués une fois la voiture vendue).
 */
export function ListingContact({ sourceRef, name, sold }: { sourceRef: string; name: string; sold: boolean }) {
  const tel = `tel:${SITE.phone.replace(/\s/g, '')}`
  const mail = `mailto:${SITE.email}?subject=${encodeURIComponent(`Véhicule ${name} (réf. ${sourceRef})`)}`
  const card = 'group flex items-center gap-3 rounded-2xl border border-white/20 bg-white/5 px-4 py-3 transition-colors hover:border-accent hover:bg-white/10'
  const icon = 'flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-white'
  const caption = 'block text-[11px] uppercase tracking-[0.2em] text-white/60'

  return (
    <>
      <div className="mt-6 grid gap-3 sm:grid-cols-[auto_1fr]">
        <a href={tel} className={card}>
          <span className={icon} aria-hidden>
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />
            </svg>
          </span>
          <span className="min-w-0">
            <span className={caption}>Appeler l&apos;agence</span>
            <span className="mt-0.5 block whitespace-nowrap text-xl font-semibold text-white">{SITE.phoneDisplay}</span>
          </span>
        </a>
        <a href={mail} className={card}>
          <span className={icon} aria-hidden>
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="m3 7 9 6 9-6" />
            </svg>
          </span>
          <span className="min-w-0">
            <span className={caption}>Écrire à l&apos;agence</span>
            <span className="mt-0.5 block break-all text-sm font-semibold text-white">{SITE.email}</span>
          </span>
        </a>
      </div>
      <p className="mt-3 text-sm text-white/70">
        {SITE.address.street}, {SITE.address.postalCode} {SITE.address.city}
      </p>
      {!sold && <ListingRequest sourceRef={sourceRef} name={name} />}
    </>
  )
}
