import Image from 'next/image'
import Link from 'next/link'
import { SITE } from '@/lib/site'
import logo from '../../../public/transakauto-logo.png'

/**
 * Habillage des pages d'annonces (annonces.transakautomontlucon.com).
 * Les liens vers le site principal sont absolus : sur ce sous-domaine, un
 * chemin relatif serait réécrit vers /annonces/… et tomberait en 404.
 */
export function AnnoncesHeader() {
  return (
    <header className="sticky top-0 z-50 border-b border-white/10 bg-ink/95 backdrop-blur">
      <div className="mx-auto flex h-20 max-w-7xl items-center justify-between gap-4 px-5">
        <Link href="/" className="group inline-flex items-center gap-3" aria-label="Nos véhicules — accueil">
          <Image src={logo} alt="Transakauto" height={38} priority className="h-9 w-auto sm:h-10" />
          <span className="hidden border-l border-white/25 pl-3 text-[11px] font-medium uppercase tracking-[0.28em] text-white/70 sm:block">
            Montluçon · Nos véhicules
          </span>
        </Link>

        <nav className="hidden items-center gap-7 text-sm text-white/70 md:flex">
          <Link href="/" className="transition-colors hover:text-white">
            Toutes les annonces
          </Link>
          <a href={`${SITE.url}/voiture-occasion-montlucon`} className="transition-colors hover:text-white">
            Acheter avec l&apos;agence
          </a>
          <a href={SITE.url} className="transition-colors hover:text-white">
            Vendre ma voiture
          </a>
        </nav>

        <div className="flex items-center gap-2">
          <a
            href={`tel:${SITE.phone.replace(/\s/g, '')}`}
            className="hidden rounded-full border border-white/25 px-4 py-2 text-sm font-medium text-white transition-colors hover:border-white sm:inline-flex"
          >
            {SITE.phoneDisplay}
          </a>
          <a
            href={`${SITE.url}/estimation`}
            className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white transition-transform hover:-translate-y-px"
          >
            Vendre ma voiture
          </a>
        </div>
      </div>
    </header>
  )
}

export function AnnoncesFooter() {
  return (
    <footer className="mt-20 border-t border-line bg-ink text-white/70">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <Image src={logo} alt="Transakauto" height={38} className="h-9 w-auto" />
          <p className="mt-4 max-w-sm text-sm leading-relaxed">
            Les véhicules présentés appartiennent à des particuliers qui ont confié leur vente à l&apos;agence Transakauto de
            Montluçon. Dossier vérifié, garantie 3 mois comprise dans les frais d&apos;intermédiation, paiement sécurisé.
          </p>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-white">Contact</h3>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li>
              <a href={`tel:${SITE.phone.replace(/\s/g, '')}`} className="transition-colors hover:text-accent">
                {SITE.phoneDisplay}
              </a>
            </li>
            <li>
              <a href={`mailto:${SITE.email}`} className="transition-colors hover:text-accent">
                {SITE.email}
              </a>
            </li>
            <li>
              {SITE.address.street}
              <br />
              {SITE.address.postalCode} {SITE.address.city}
            </li>
            <li className="text-white/50">{SITE.hours}</li>
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-white">L&apos;agence</h3>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li>
              <a href={SITE.url} className="transition-colors hover:text-accent">
                Vendre sa voiture avec Transakauto Montluçon
              </a>
            </li>
            <li>
              <a href={`${SITE.url}/estimation`} className="transition-colors hover:text-accent">
                Estimation gratuite
              </a>
            </li>
            <li>
              <a href={`${SITE.url}/reprise`} className="transition-colors hover:text-accent">
                Rachat et reprise
              </a>
            </li>
            <li>
              <a href={`${SITE.url}/voiture-occasion-montlucon`} className="transition-colors hover:text-accent">
                Acheter une voiture d&apos;occasion
              </a>
            </li>
          </ul>
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-5 py-6 text-xs text-white/50 sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {new Date().getFullYear()} {SITE.legalName}. Tous droits réservés. Descriptifs non contractuels, sous réserve d&apos;erreurs.
          </p>
          <div className="flex gap-5">
            <a href={`${SITE.url}/mentions-legales`} className="transition-colors hover:text-white">
              Mentions légales
            </a>
            <a href={`${SITE.url}/confidentialite`} className="transition-colors hover:text-white">
              Confidentialité
            </a>
          </div>
        </div>
      </div>
    </footer>
  )
}
