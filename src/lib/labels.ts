import type { Enums } from './supabase'

export const RESERVATION_STATUS: Record<Enums<'reservation_status'>, { label: string; bar: string; badge: string }> = {
  demande:   { label: 'Demande',   bar: 'bg-slate-300 text-nuit border-slate-400 border-dashed', badge: 'bg-slate-100 text-slate-700' },
  option:    { label: 'Option',    bar: 'bg-amber-200 text-amber-900 border-amber-400',         badge: 'bg-amber-100 text-amber-800' },
  confirmee: { label: 'Confirmée', bar: 'bg-nuit text-ivoire border-nuit',                      badge: 'bg-nuit-100 text-nuit' },
  en_sejour: { label: 'En séjour', bar: 'bg-emerald-600 text-white border-emerald-700',          badge: 'bg-emerald-100 text-emerald-800' },
  terminee:  { label: 'Terminée',  bar: 'bg-beige-400 text-nuit border-beige-600',              badge: 'bg-beige-200 text-nuit/70' },
  annulee:   { label: 'Annulée',   bar: 'bg-rose-100 text-rose-800 border-rose-300 line-through', badge: 'bg-rose-100 text-rose-800' },
  no_show:   { label: 'No-show',   bar: 'bg-rose-300 text-rose-900 border-rose-500',            badge: 'bg-rose-200 text-rose-900' },
}

export const HK_STATUS: Record<Enums<'hk_status'>, { label: string; cls: string }> = {
  a_nettoyer: { label: 'À nettoyer', cls: 'bg-amber-100 text-amber-800 border-amber-300' },
  en_cours:   { label: 'En nettoyage',   cls: 'bg-sky-100 text-sky-800 border-sky-300' },
  nettoyee:   { label: 'Contrôle nécessaire',   cls: 'bg-teal-100 text-teal-800 border-teal-300' },
  controlee:  { label: 'Propre (contrôlée)',  cls: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
  prete:      { label: 'Propre',      cls: 'bg-emerald-600 text-white border-emerald-700' },
  bloquee:    { label: 'Hors service',    cls: 'bg-rose-600 text-white border-rose-700' },
}

/** Statuts proposés au personnel (ordre du travail). */
export const HK_CHOICES: Enums<'hk_status'>[] = ['a_nettoyer', 'en_cours', 'nettoyee', 'prete', 'bloquee']

export const TICKET_STATUS: Record<Enums<'ticket_status'>, string> = {
  a_traiter: 'À traiter', en_cours: 'En cours', en_attente: 'En attente', termine: 'Terminé',
}

export const PRIORITY_LABEL: Record<string, string> = { basse: 'Basse', normale: 'Normale', haute: 'Haute', urgente: 'Urgente' }

export const STAY_PURPOSE: Record<string, string> = {
  loisir: 'Loisir', affaires: 'Affaires', mariage: 'Mariage', seminaire: 'Séminaire', evenement: 'Événement', autre: 'Autre',
}

/** Statuts qui occupent physiquement une chambre (identique à la règle de la base). */
export const HOLDS_INVENTORY: Enums<'reservation_status'>[] = ['option', 'confirmee', 'en_sejour', 'terminee']
