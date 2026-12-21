import type { Metadata } from 'next'
import { StockPage, stockMetadata } from '@/components/annonces/stock-page'

export const revalidate = 600

type Params = Promise<{ marque: string; modele: string }>

/** Page « modèle » : les voitures d'un modèle en vente à l'agence, créée seule à partir du stock (voir stock-page.tsx). */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { marque, modele } = await params
  return stockMetadata(marque, modele)
}

export default async function ModelPage({ params }: { params: Params }) {
  const { marque, modele } = await params
  return <StockPage marque={marque} modele={modele} />
}
