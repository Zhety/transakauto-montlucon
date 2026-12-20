import type { Metadata } from 'next'
import { FacetPage, facetMetadata } from '@/components/annonces/facet-page'

export const revalidate = 600

type Params = Promise<{ boite: string }>

/** « Voitures d'occasion à boîte automatique à Montluçon » et « à boîte manuelle ». */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { boite } = await params
  return facetMetadata('boite', boite)
}

export default async function GearboxPage({ params }: { params: Params }) {
  const { boite } = await params
  return <FacetPage kind="boite" slug={boite} />
}
