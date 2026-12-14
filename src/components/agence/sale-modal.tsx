'use client'

import type { AgencySale, AgencyUser } from '@/lib/agency'
import { SaleForm, type SalePrefill } from './sale-form'
import { Modal } from './ui'
import type { useDocuments } from './use-documents'

/** Fenêtre d'ajout, de modification ou de validation d'un brouillon, partagée par les onglets Finances et Ventes. */
export function SaleModal({
  editing,
  user,
  users,
  docs,
  onSaved,
  onClose,
  prefill,
}: {
  editing: AgencySale | null
  /** Nouvelle vente ouverte depuis une fiche véhicule. */
  prefill?: SalePrefill
  user: AgencyUser
  users: AgencyUser[]
  docs: ReturnType<typeof useDocuments>
  onSaved: (sale: AgencySale) => void
  onClose: () => void
}) {
  const admin = user.role === 'admin'
  const sellers = admin ? users.filter((item) => item.active) : [user]
  const sellerId = admin ? (sellers.some((item) => item.id === user.id) ? user.id : (sellers[0]?.id ?? user.id)) : user.id
  const who = editing && admin ? `${users.find((item) => item.id === editing.seller_id)?.first_name ?? ''} · ` : ''
  return (
    <Modal
      title={editing ? (editing.draft ? 'Compléter le brouillon' : 'Modifier la vente') : 'Ajouter une vente'}
      subtitle={editing ? `${who}${editing.vehicle}` : admin ? 'Part agence et commission calculées au fil de la saisie.' : 'Votre commission se calcule au fil de la saisie.'}
      onClose={onClose}
    >
      <SaleForm
        key={editing?.id ?? 'new'}
        sellers={sellers}
        team={users}
        sellerId={sellerId}
        showAgency={admin}
        initial={editing}
        prefill={prefill}
        documents={editing ? docs.bySale.get(editing.id) ?? [] : []}
        onSaved={onSaved}
        onDocumentAdded={docs.add}
        onDocumentRemoved={docs.remove}
        onPreview={docs.setPreview}
        onCancel={onClose}
      />
    </Modal>
  )
}
