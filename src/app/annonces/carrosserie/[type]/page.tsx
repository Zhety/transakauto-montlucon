import type { Metadata } from 'next'
import { FacetPage, facetMetadata } from '@/components/annonces/facet-page'

export const revalidate = 600

type Params = Promise<{ type: string }>

/** « SUV d'occasion à Montluçon », « breaks », « utilitaires »… */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { type } = await params
  return facetMetadata('carrosserie', type)
}

export default async function BodyPage({ params }: { params: Params }) {
  const { type } = await params
  return <FacetPage kind="carrosserie" slug={type} />
}
