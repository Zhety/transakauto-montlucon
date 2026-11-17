import type { Metadata } from 'next'
import { SITE } from '@/lib/site'

export const metadata: Metadata = {
  title: { absolute: `Agence — ${SITE.name}` },
  // Outil interne : jamais dans les résultats de recherche.
  robots: { index: false, follow: false },
}

/** Pas d'en-tête ni de pied de page du site public : c'est un outil. */
export default function AgencyLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-paper">{children}</div>
}
