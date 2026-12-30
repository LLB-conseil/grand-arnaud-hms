import { useEffect, useState } from 'react'
import { NotificationBell } from './Notifications'
import { ErrorBoundary } from './ErrorBoundary'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import {
  ArrowLeftRight, BarChart3, BedDouble, Briefcase, CalendarDays, CalendarRange, ClipboardList, Contact, FileText, Heart,
  LayoutDashboard, ListChecks, LogOut, Menu, PieChart, Receipt, Settings, Sparkles, TrendingUp, Users, Wrench, X, ClipboardCheck } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { ChannelArrows } from './ChannelArrows'

export interface NavItem { to: string; label: string; icon: typeof LayoutDashboard; perm: string; ready: boolean; anyPerm?: string[]; section?: string }

export const canSee = (n: NavItem, can: (p: string) => boolean) => can(n.perm) || (n.anyPerm ?? []).some(can)

// Menu rangé par métier ; l'ordre des parties suit celui de la journée
const RES = 'Réservations individuelles', OPS = 'Ménage et maintenance', COM = 'Commercial et groupes', RM = 'Revenue management', RES_FIN = 'Résultats'
export const NAV: NavItem[] = [
  { to: '/', label: 'Tableau de bord', icon: LayoutDashboard, perm: 'staff.basic', ready: true },
  { to: '/reservations', label: 'Réservations', icon: CalendarDays, perm: 'reservations.read', ready: true, section: RES },
  { to: '/planning', label: 'Planning chambres', icon: BedDouble, perm: 'reservations.read', ready: true, section: RES },
  { to: '/canaux', label: 'Canaux de vente', icon: ArrowLeftRight, perm: 'reservations.read', ready: true, section: RES },
  { to: '/clients', label: 'Clients', icon: Users, perm: 'guests.read', ready: true, section: RES },
  { to: '/cloture', label: 'Clôture du jour', icon: ClipboardCheck, perm: 'billing.read', ready: true, section: RES },
  { to: '/menage', label: 'Ménage', icon: Sparkles, perm: 'housekeeping.read', ready: true, section: OPS },
  { to: '/maintenance', label: 'Maintenance', icon: Wrench, perm: 'maintenance.read', ready: true, section: OPS },
  { to: '/crm', label: 'CRM commercial', icon: Contact, perm: 'crm.read', ready: true, section: COM },
  { to: '/mariages', label: 'Mariages', icon: Heart, perm: 'events.read', ready: true, section: COM },
  { to: '/seminaires', label: 'Séminaires', icon: Briefcase, perm: 'events.read', ready: true, section: COM },
  { to: '/planning-salles', label: 'Planning des salles', icon: CalendarRange, perm: 'events.read', ready: true, section: COM },
  { to: '/fiches-fonction', label: 'Fiches de fonction', icon: ClipboardList, perm: 'function_sheets.read', ready: true, section: COM },
  { to: '/rooming-lists', label: 'Rooming lists', icon: ListChecks, perm: 'reservations.read', ready: true, section: COM },
  { to: '/devis-factures', label: 'Devis et factures', icon: FileText, perm: 'quotes.read', ready: true, anyPerm: ['billing.read'], section: COM },
  { to: '/revenue', label: 'Tarifs et prévisions', icon: TrendingUp, perm: 'revenue.read', ready: true, section: RM },
  { to: '/rapports', label: 'Rapports', icon: BarChart3, perm: 'reports.read', ready: true, section: RES_FIN },
  { to: '/compte-exploitation', label: "Compte d'exploitation", icon: PieChart, perm: 'finance.read', ready: true, section: RES_FIN },
  { to: '/factures-fournisseurs', label: 'Factures fournisseurs', icon: Receipt, perm: 'finance.read', ready: true, section: RES_FIN },
  { to: '/parametres', label: 'Paramètres', icon: Settings, perm: 'settings.admin', ready: true, anyPerm: ['catalog.write'], section: '' },
]

export function Layout() {
  const { profile, roles, can, signOut, establishment } = useAuth()
  // Déconnexion automatique après 30 minutes sans activité (poste partagé à la réception)
  useEffect(() => {
    const LIMIT = 30 * 60 * 1000
    let last = Date.now()
    const bump = () => { last = Date.now() }
    const evts = ['mousedown', 'keydown', 'touchstart', 'scroll'] as const
    evts.forEach((e) => window.addEventListener(e, bump, { passive: true }))
    const t = setInterval(() => { if (Date.now() - last > LIMIT) { clearInterval(t); void signOut() } }, 30000)
    return () => { clearInterval(t); evts.forEach((e) => window.removeEventListener(e, bump)) }
  }, [signOut])
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const items = NAV.filter((n) => canSee(n, can) || (n.to === '/' && roles.length > 0))

  const nav = (
    <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-2 py-3">
      {items.map(({ to, label, icon: Icon, ready, section }, i) => (
        <div key={to}>
        {section !== undefined && section !== items[i - 1]?.section && (
          section ? <div className="px-3 pb-1 pt-4 text-[10px] font-semibold uppercase tracking-[0.18em] text-or-light/80">{section}</div>
                  : <div className="mx-3 my-3 border-t border-white/10" />
        )}
        <NavLink
          key={to} to={to} end={to === '/'} onClick={() => setOpen(false)}
          className={({ isActive }) =>
            `flex items-center gap-3 rounded-md px-3 py-2 text-sm transition ${
              isActive ? 'bg-or/20 text-or-light' : 'text-ivoire/80 hover:bg-white/5 hover:text-ivoire'}`}
        >
          <Icon size={17} strokeWidth={1.6} />
          <span className="flex-1">{label}</span>
          {!ready && <span className="rounded bg-white/10 px-1.5 text-[10px] uppercase tracking-wide text-ivoire/50">bientôt</span>}
        </NavLink>
        </div>
      ))}
    </nav>
  )

  const sidebar = (
    <div className="flex h-full w-64 flex-col bg-nuit">
      <div className="border-b border-white/10 px-5 py-5">
        <div className="flex items-start justify-between"><div className="font-serif text-xl font-semibold tracking-wide text-ivoire">GRAND ARNAUD</div><div className="hidden lg:block"><NotificationBell dark /></div></div>
        <div className="text-[11px] uppercase tracking-[0.2em] text-or-light">Hotel Management System</div>
      </div>
      {nav}
      {can('reservations.read') && <ChannelArrows onNavigate={() => setOpen(false)} />}
      <div className="border-t border-white/10 px-4 py-3 text-xs text-ivoire/70">
        <div className="truncate font-medium text-ivoire">{profile?.full_name || profile?.email}</div>
        <div className="truncate">{roles.join(', ') || 'aucun rôle'}</div>
        <NavLink to="/mot-de-passe" onClick={() => setOpen(false)} className="mt-2 block text-ivoire/70 hover:text-ivoire">Changer mon mot de passe</NavLink>
        <NavLink to="/securite" onClick={() => setOpen(false)} className="mt-2 block text-ivoire/70 hover:text-ivoire">Double authentification</NavLink>
        <button onClick={() => void signOut()} className="mt-2 flex items-center gap-2 text-ivoire/70 hover:text-ivoire">
          <LogOut size={14} /> Se déconnecter
        </button>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 flex lg:hidden" onClick={() => setOpen(false)}>
          <div onClick={(e) => e.stopPropagation()}>{sidebar}</div>
          <div className="flex-1 bg-nuit/40" />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-beige-200 bg-ivoire/95 px-4 py-3 backdrop-blur lg:hidden">
          <button onClick={() => setOpen(!open)} aria-label="Menu" className="rounded p-1 hover:bg-beige-200">
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
          <span className="flex-1 font-serif text-lg font-semibold">{establishment?.name ?? 'Grand Arnaud'}</span>
          <NotificationBell />
        </header>
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <ErrorBoundary key={pathname}><Outlet /></ErrorBoundary>
        </main>
        <footer className="px-8 pb-4 text-xs text-nuit/40">Le pilotage intelligent de notre établissement.</footer>
      </div>
    </div>
  )
}
