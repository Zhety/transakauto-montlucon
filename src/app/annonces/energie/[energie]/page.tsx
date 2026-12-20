import type { Metadata } from 'next'
import { FacetPage, facetMetadata } from '@/components/annonces/facet-page'

export const revalidate = 600

type Params = Promise<{ energie: string }>

/** « Voitures hybrides d'occasion à Montluçon », « diesel », « essence »… */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { energie } = await params
  return facetMetadata('energie', energie)
}

export default async function EnergyPage({ params }: { params: Params }) {
  const { energie } = await params
  return <FacetPage kind="energie" slug={energie} />
}
