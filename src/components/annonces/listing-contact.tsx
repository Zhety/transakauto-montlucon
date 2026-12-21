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
  const link = 'group inline-flex items-center gap-3 text-white transition-colors hover:text-accent'
  const icon = 'size-5 shrink-0 text-accent'

  return (
    <>
      <div className="mt-6 flex flex-col items-start gap-2">
        <a href={tel} className={`${link} whitespace-nowrap text-xl font-semibold`}>
          <svg viewBox="0 0 24 24" className={icon} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />
          </svg>
          {SITE.phoneDisplay}
        </a>
        <a href={mail} className={`${link} break-all text-base font-medium underline decoration-white/30 underline-offset-4 hover:decoration-accent`}>
          <svg viewBox="0 0 24 24" className={icon} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect x="3" y="5" width="18" height="14" rx="2" />
            <path d="m3 7 9 6 9-6" />
          </svg>
          {SITE.email}
        </a>
      </div>
      <p className="mt-3 text-sm text-white/70">
        {SITE.address.street}, {SITE.address.postalCode} {SITE.address.city}
      </p>
      {!sold && <ListingRequest sourceRef={sourceRef} name={name} />}
    </>
  )
}
