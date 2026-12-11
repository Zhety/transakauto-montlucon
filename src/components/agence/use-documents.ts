'use client'

import { useCallback, useMemo, useState } from 'react'
import { type AgencySaleDocument, currentMonthKey, documentHistory, documentOfKind, isCurrent, monthKey, monthRange } from '@/lib/agency'
import { useLiveDocuments } from './documents'

/** Mois proposés : du plus ancien avec une vente jusqu'au mois courant, du plus récent au plus ancien. */
export function monthOptions(sales: { sold_at: string }[]): string[] {
  const current = currentMonthKey()
  const earliest = sales.reduce((min, sale) => (monthKey(sale.sold_at) < min ? monthKey(sale.sold_at) : min), current)
  return monthRange(earliest, current)
}

/** Pièces groupées par vente. */
export function groupDocuments(documents: AgencySaleDocument[]): Map<string, AgencySaleDocument[]> {
  const map = new Map<string, AgencySaleDocument[]>()
  for (const doc of documents) {
    const list = map.get(doc.sale_id)
    if (list) list.push(doc)
    else map.set(doc.sale_id, [doc])
  }
  return map
}

/** État partagé des pièces : ajout, retrait, aperçu, rafraîchissement pendant les vérifications. */
export function useDocuments(initial: AgencySaleDocument[]) {
  const [documents, setDocuments] = useState(initial)
  const [preview, setPreview] = useState<AgencySaleDocument | null>(null)
  const bySale = useMemo(() => groupDocuments(documents), [documents])
  const add = useCallback((doc: AgencySaleDocument) => setDocuments((list) => [doc, ...list.filter((item) => item.id !== doc.id)]), [])
  const remove = useCallback((doc: AgencySaleDocument) => setDocuments((list) => list.filter((item) => item.id !== doc.id)), [])
  const dropSale = useCallback((saleId: string) => setDocuments((list) => list.filter((item) => item.sale_id !== saleId)), [])
  const replace = useCallback((list: AgencySaleDocument[]) => {
    setDocuments(list)
    setPreview((current) => (current ? list.find((item) => item.id === current.id) ?? current : current))
  }, [])
  useLiveDocuments(documents, replace)
  // Versions précédentes de la pièce affichée, et pièce courante quand on regarde une ancienne version.
  const previewHistory = useMemo(() => (preview ? documentHistory(documents, preview.sale_id, preview.kind).filter((item) => item.id !== preview.id) : []), [documents, preview])
  const previewCurrent = useMemo(() => (preview && !isCurrent(preview) ? documentOfKind(bySale.get(preview.sale_id), preview.kind) : null), [bySale, preview])
  return { documents, bySale, add, remove, dropSale, preview, setPreview, previewHistory, previewCurrent }
}
