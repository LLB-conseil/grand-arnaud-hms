import type { Enums } from './supabase'

export const SI_STATUS: Record<Enums<'supplier_invoice_status'>, { label: string; cls: string }> = {
  depose: { label: 'Déposée', cls: 'bg-beige-200 text-nuit' },
  extrait: { label: 'Lue automatiquement', cls: 'bg-sky-100 text-sky-900' },
  a_valider: { label: 'À valider', cls: 'bg-amber-100 text-amber-900' },
  valide: { label: 'Validée', cls: 'bg-emerald-100 text-emerald-900' },
  rejete: { label: 'Rejetée', cls: 'bg-rose-100 text-rose-900' },
}

export const PAYMENT_METHODS = ['Virement', 'Prélèvement', 'Carte bancaire', 'Chèque', 'Espèces']

/** Lignes de chiffre d'affaires du compte d'exploitation = codes des lignes budgétaires « revenu ». */
export const REVENUE_LINES: [string, string][] = [
  ['ca_hebergement', 'Hébergement'],
  ['ca_petit_dejeuner', 'Petit-déjeuner'],
  ['ca_mariages', 'Mariages'],
  ['ca_seminaires', 'Séminaires'],
  ['ca_restauration', 'Restauration'],
  ['ca_boissons', 'Boissons'],
  ['autres_revenus', 'Autres revenus'],
]

export const NATURE_LABEL: Record<Enums<'revenue_nature'>, string> = {
  hebergement: 'Hébergement', petit_dejeuner: 'Petit-déjeuner', restauration: 'Restauration', boissons: 'Boissons',
  location_espace: 'Location d\'espace', privatisation: 'Privatisation', materiel: 'Matériel', activite: 'Activité',
  prestation: 'Prestation', taxe_sejour: 'Taxe de séjour', frais: 'Frais', autre: 'Autre',
}
export const ACTIVITY_LABEL: Record<Enums<'revenue_activity'>, string> = {
  hebergement: 'Hébergement', mariage: 'Mariage', seminaire: 'Séminaire', evenement_prive: 'Événement privé', autre: 'Autre',
}

export const MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']

/** Montant saisi « 1 234,56 » -> 1234.56 ; vide -> null */
export const parseAmount = (v: string): number | null => {
  const t = v.replace(/\s/g, '').replace(',', '.')
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null
}
export const amountInput = (n?: number | null) => (n === null || n === undefined ? '' : String(n).replace('.', ','))

/** Export CSV lisible par Excel (séparateur ;, décimales à la française, BOM UTF-8). */
export function downloadCsv(filename: string, rows: (string | number | null | undefined)[][]) {
  const cell = (v: string | number | null | undefined) => {
    if (v === null || v === undefined) return ''
    const s = typeof v === 'number' ? String(v).replace('.', ',') : v
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const blob = new Blob(['﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export async function sha256Hex(file: File): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
}
