import type { Metadata } from 'next'
import { StockPage, stockMetadata } from '@/components/annonces/stock-page'

export const revalidate = 600

type Params = Promise<{ marque: string }>

/** Page « marque » : toutes les voitures d'une marque en vente à l'agence (voir stock-page.tsx). */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { marque } = await params
  return stockMetadata(marque)
}

export default async function BrandPage({ params }: { params: Params }) {
  const { marque } = await params
  return <StockPage marque={marque} />
}
