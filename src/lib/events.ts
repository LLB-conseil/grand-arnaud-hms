import type { Enums } from './supabase'

export const PIPELINE: { key: Enums<'pipeline_stage'>; label: string }[] = [
  { key: 'nouveau', label: 'Nouveau contact' },
  { key: 'demande_recue', label: 'Demande reçue' },
  { key: 'qualification', label: 'Qualification' },
  { key: 'visite_programmee', label: 'Visite programmée' },
  { key: 'devis_envoye', label: 'Devis envoyé' },
  { key: 'relance', label: 'Relance à effectuer' },
  { key: 'negociation', label: 'Négociation' },
  { key: 'option', label: 'Option posée' },
  { key: 'confirme', label: 'Confirmé' },
  { key: 'perdu', label: 'Perdu' },
  { key: 'termine', label: 'Événement terminé' },
]
export const STAGE_LABEL = Object.fromEntries(PIPELINE.map((p) => [p.key, p.label])) as Record<Enums<'pipeline_stage'>, string>

export const CONTACT_CATEGORY: Record<Enums<'contact_category'>, string> = {
  prospect_mariage: 'Prospect mariage', client_mariage: 'Client mariage',
  prospect_seminaire: 'Prospect séminaire', client_seminaire: 'Client séminaire',
  entreprise: 'Entreprise', agence: 'Agence événementielle', partenaire: 'Partenaire',
  prestataire: 'Prestataire', particulier: 'Client particulier',
}

export const EVENT_STATUS: Record<Enums<'event_status'>, { label: string; cls: string; bar: string }> = {
  demande:  { label: 'Demande',   cls: 'bg-slate-100 text-slate-700',     bar: 'bg-slate-200 border-slate-400 border-dashed text-nuit' },
  option:   { label: 'Option',    cls: 'bg-amber-100 text-amber-800',     bar: 'bg-amber-200 border-amber-400 text-amber-900' },
  confirme: { label: 'Confirmé',  cls: 'bg-nuit-100 text-nuit',           bar: 'bg-nuit border-nuit text-ivoire' },
  en_cours: { label: 'En cours',  cls: 'bg-emerald-100 text-emerald-800', bar: 'bg-emerald-600 border-emerald-700 text-white' },
  termine:  { label: 'Terminé',   cls: 'bg-beige-200 text-nuit/70',       bar: 'bg-beige-400 border-beige-600 text-nuit' },
  annule:   { label: 'Annulé',    cls: 'bg-rose-100 text-rose-800',       bar: 'bg-rose-100 border-rose-300 text-rose-800' },
  perdu:    { label: 'Perdu',     cls: 'bg-rose-100 text-rose-800',       bar: 'bg-rose-100 border-rose-300 text-rose-800' },
}

export const QUOTE_STATUS: Record<Enums<'quote_status'>, { label: string; cls: string }> = {
  brouillon: { label: 'Brouillon', cls: 'bg-slate-100 text-slate-700' },
  envoye:    { label: 'Envoyé',    cls: 'bg-sky-100 text-sky-800' },
  accepte:   { label: 'Accepté',   cls: 'bg-emerald-100 text-emerald-800' },
  refuse:    { label: 'Refusé',    cls: 'bg-rose-100 text-rose-800' },
  expire:    { label: 'Expiré',    cls: 'bg-amber-100 text-amber-800' },
  remplace:  { label: 'Remplacé',  cls: 'bg-beige-200 text-nuit/60' },
}

export const INVOICE_KIND: Record<Enums<'invoice_kind'>, string> = {
  facture: 'Facture', acompte: "Facture d'acompte", intermediaire: 'Facture intermédiaire',
  finale: 'Facture finale', avoir: 'Avoir', proforma: 'Pro forma',
}

export const SEMINAR_FORMAT: Record<string, string> = {
  journee_etude: "Journée d'étude", residentiel: 'Séminaire résidentiel', demi_journee: 'Demi-journée',
  reunion: 'Réunion', team_building: 'Team building', evenement_pro: 'Événement professionnel', privatisation: 'Privatisation',
}

export const SPACE_USAGE: Record<string, string> = {
  evenement: 'Événement', installation: 'Installation', demontage: 'Démontage', visite: 'Visite',
  fermeture: 'Fermeture', indisponibilite: 'Indisponibilité technique',
}

export const LAYOUTS = ['Théâtre', 'Banquet', 'Cocktail', 'En U', 'Classe', 'Réunion', 'Cabaret']

export const UNIT_LABEL: Record<string, string> = {
  unite: 'unité', personne: 'personne', nuit: 'nuit', chambre_nuit: 'chambre / nuit', jour: 'jour',
  demi_journee: 'demi-journée', heure: 'heure', forfait: 'forfait', bouteille: 'bouteille',
}

export const SUPPLIER_KIND: Record<string, string> = {
  traiteur: 'Traiteur', photographe: 'Photographe', dj: 'DJ', fleuriste: 'Fleuriste', decorateur: 'Décorateur',
  technicien: 'Technicien', animateur: 'Animateur', fournisseur: 'Fournisseur', autre: 'Autre',
}

/** Date + heure locales 'AAAA-MM-JJTHH:MM' <-> ISO */
export const toLocalInput = (iso?: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null)

const dtFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const dFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
export const fmtDateTime = (iso?: string | null) => (iso ? dtFmt.format(new Date(iso)) : '—')
export const fmtDateLongIso = (iso?: string | null) => (iso ? dFmt.format(new Date(iso)) : '—')

export const contactName = (c?: { first_name?: string | null; last_name?: string | null; partner_first_name?: string | null; partner_last_name?: string | null } | null) => {
  if (!c) return '—'
  const a = [c.first_name, c.last_name].filter(Boolean).join(' ')
  const b = [c.partner_first_name, c.partner_last_name].filter(Boolean).join(' ')
  return b ? `${a} & ${b}` : a
}

/** Statut de paiement d'une facture client (calculé en base : v_invoice_status). */
export const INVOICE_PAY_STATUS: Record<string, [string, string]> = {
  brouillon: ['Brouillon', 'bg-beige-200 text-nuit/70'], emise: ['Émise', 'bg-sky-100 text-sky-800'], envoyee: ['Envoyée', 'bg-indigo-100 text-indigo-800'],
  partielle: ['Partiellement payée', 'bg-amber-100 text-amber-800'], payee: ['Payée', 'bg-emerald-100 text-emerald-800'],
  en_retard: ['En retard', 'bg-rose-100 text-rose-800'], annulee: ['Annulée par avoir', 'bg-beige-200 text-nuit/60'], sans_objet: ['—', 'bg-transparent text-nuit/50'],
}
