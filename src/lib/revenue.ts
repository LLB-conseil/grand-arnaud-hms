import { parseISO } from './format'

export const IMPACT: Record<string, { label: string; cls: string }> = {
  faible: { label: 'Faible', cls: 'bg-beige-200 text-nuit' },
  moyen: { label: 'Moyen', cls: 'bg-sky-100 text-sky-900' },
  fort: { label: 'Fort', cls: 'bg-amber-100 text-amber-900' },
  tres_fort: { label: 'Très fort', cls: 'bg-rose-100 text-rose-900' },
}
export const DEMAND: Record<string, { label: string; cls: string }> = {
  faible: { label: 'Demande faible', cls: 'bg-sky-100 text-sky-900' },
  normale: { label: 'Demande normale', cls: 'bg-beige-200 text-nuit' },
  forte: { label: 'Demande forte', cls: 'bg-amber-100 text-amber-900' },
  tres_forte: { label: 'Demande très forte', cls: 'bg-rose-100 text-rose-900' },
}
export const EVENT_CATEGORY: Record<string, string> = {
  bordeaux: 'Événement Bordeaux', congres: 'Congrès', salon: 'Salon', festival: 'Festival', sport: 'Sport',
  vacances_scolaires: 'Vacances scolaires', jour_ferie: 'Jour férié', pont: 'Pont', local: 'Local', chateau: 'Événement au château', autre: 'Autre',
}
export const SEASON_LEVEL: Record<string, string> = { basse: 'Basse', moyenne: 'Moyenne', haute: 'Haute', tres_haute: 'Très haute' }
export const ISO_DAYS: [number, string][] = [[1, 'Lun'], [2, 'Mar'], [3, 'Mer'], [4, 'Jeu'], [5, 'Ven'], [6, 'Sam'], [7, 'Dim']]
export const FACTOR_LABEL: Record<string, string> = {
  prix_base: 'Prix de base', saison: 'Coefficient saison', weekend_pct: 'Week-end', evenement_pct: 'Événement',
  occupation_pct: 'Occupation', demande_faible_pct: 'Demande faible', pickup_pct: 'Pickup 7 jours',
  variation_totale_pct: 'Variation totale', occupation_n1: 'Occupation N-1',
}

export const isoDow = (iso: string) => parseISO(iso).getDay() || 7
export const pct = (v?: number | null, digits = 0) => (v === null || v === undefined ? '—' : `${(Number(v) * 100).toFixed(digits).replace('.', ',')} %`)
