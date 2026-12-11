import type { Metadata } from 'next'
import { AnnoncesFooter, AnnoncesHeader } from '@/components/annonces/chrome'
import { MetaPixel } from '@/components/annonces/meta-pixel'
import { ANNONCES_URL } from '@/lib/listings'
import { SITE } from '@/lib/site'

/**
 * Pages d'annonces, servies sur annonces.transakautomontlucon.com (le
 * middleware réécrit le sous-domaine vers /annonces). Habillage propre : les
 * liens du site principal y sont absolus.
 */
export const metadata: Metadata = {
  metadataBase: new URL(ANNONCES_URL),
  title: {
    default: `Voitures d'occasion à Montluçon — ${SITE.name}`,
    template: `%s — ${SITE.name}`,
  },
  description:
    "Les voitures d'occasion en vente à l'agence Transakauto de Montluçon : véhicules de particuliers, dossier vérifié, garantie 3 mois comprise, visibles sur rendez-vous.",
  openGraph: { type: 'website', locale: 'fr_FR', siteName: SITE.name },
}

export default function AnnoncesLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AnnoncesHeader />
      <main>{children}</main>
      <AnnoncesFooter />
      <MetaPixel />
    </>
  )
}
