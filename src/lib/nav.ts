import {
  BarChart3, BedDouble, CalendarDays, Contact, Euro, Home, Settings, Sparkles, type LucideIcon,
} from 'lucide-react'

export interface NavItem { to: string; label: string; perm: string; ready: boolean; anyPerm?: string[] }
export interface NavGroup { key: string; label: string; icon: LucideIcon; items: NavItem[]; bottom?: boolean }

export const canSee = (n: NavItem, can: (p: string) => boolean) => can(n.perm) || (n.anyPerm ?? []).some(can)

const item = (to: string, label: string, perm: string, anyPerm?: string[]): NavItem => ({ to, label, perm, anyPerm, ready: true })

/** Le menu : 7 entrées. Les écrans d'une même entrée s'ouvrent par les onglets en haut de la page. */
export const GROUPS: NavGroup[] = [
  { key: 'accueil', label: 'Accueil', icon: Home, items: [item('/', 'Accueil', 'staff.basic')] },
  { key: 'planning', label: 'Planning', icon: BedDouble, items: [
    item('/planning', 'Chambres', 'reservations.read'), item('/planning-salles', 'Salles et espaces', 'events.read')] },
  { key: 'reservations', label: 'Réservations', icon: CalendarDays, items: [
    item('/reservations', 'Réservations', 'reservations.read'), item('/clients', 'Clients', 'guests.read'),
    item('/canaux', 'Canaux de vente', 'reservations.read'), item('/cloture', 'Clôture du jour', 'billing.read')] },
  { key: 'commercial', label: 'Commercial', icon: Contact, items: [
    item('/crm', 'Demandes et contacts', 'crm.read'), item('/societes', 'Sociétés', 'crm.read', ['billing.read', 'guests.read']), item('/mariages', 'Mariages', 'events.read'), item('/seminaires', 'Séminaires', 'events.read'),
    item('/devis', 'Devis', 'quotes.read'), item('/fiches-fonction', 'Fiches de fonction', 'function_sheets.read'), item('/rooming-lists', 'Rooming lists', 'reservations.read')] },
  { key: 'tarifs', label: 'Tarifs', icon: Euro, items: [item('/revenue', 'Tarifs et prévisions', 'revenue.read')] },
  { key: 'finance', label: 'Finance', icon: BarChart3, items: [
    item('/factures', 'Factures clients', 'billing.read'), item('/factures-fournisseurs', 'Factures fournisseurs', 'finance.read'),
    item('/compte-exploitation', 'Budget et exploitation', 'finance.read'), item('/rapports', 'Rapports', 'reports.read')] },
  { key: 'exploitation', label: 'Exploitation', icon: Sparkles, items: [
    item('/menage', 'Ménage', 'housekeeping.read'), item('/maintenance', 'Maintenance', 'maintenance.read')] },
  { key: 'parametres', label: 'Paramètres', icon: Settings, bottom: true, items: [item('/parametres', 'Paramètres', 'settings.admin', ['catalog.write'])] },
]
export const NAV: NavItem[] = GROUPS.flatMap((g) => g.items)

/** Entrées visibles pour ce profil, avec leurs seuls écrans autorisés. */
export const visibleGroups = (can: (p: string) => boolean): NavGroup[] =>
  GROUPS.map((g) => ({ ...g, items: g.items.filter((n) => n.to === '/' || canSee(n, can)) })).filter((g) => g.items.length > 0)
