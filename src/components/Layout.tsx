import { useEffect, useState } from 'react'
import { NotificationBell } from './Notifications'
import { ErrorBoundary } from './ErrorBoundary'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { LogOut, Menu, X } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { ChannelArrows } from './ChannelArrows'
import { visibleGroups, type NavGroup } from '../lib/nav'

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
  const groups = visibleGroups(can)
  const current = groups.find((g) => g.items.some((n) => n.to === pathname))

  const entry = (g: NavGroup) => {
    const active = g.key === current?.key; const Icon = g.icon
    return (
      <Link key={g.key} to={g.items[0].to} onClick={() => setOpen(false)} aria-current={active ? 'page' : undefined}
        className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-[15px] transition ${active ? 'bg-or/20 text-or-light' : 'text-ivoire/85 hover:bg-white/5 hover:text-ivoire'}`}>
        <Icon size={19} strokeWidth={1.6} /><span className="flex-1">{g.label}</span>
      </Link>)
  }
  const nav = (
    <nav aria-label="Menu principal" className="flex flex-1 flex-col gap-1 overflow-y-auto px-2 py-4">
      {groups.filter((g) => !g.bottom).map(entry)}
      <div className="mt-auto pt-4">{groups.filter((g) => g.bottom).map(entry)}</div>
    </nav>
  )
  const tabs = current && current.items.length > 1 && (
    <nav aria-label={current.label} className="mb-6 flex gap-1 overflow-x-auto border-b border-beige-400">
      {current.items.map((n) => (
        <NavLink key={n.to} to={n.to} className={({ isActive }) => `-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm ${isActive ? 'border-or-dark font-semibold text-nuit' : 'border-transparent text-nuit/65 hover:text-nuit'}`}>{n.label}</NavLink>))}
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
          {tabs}
          <ErrorBoundary key={pathname}><Outlet /></ErrorBoundary>
        </main>
        <footer className="px-8 pb-4 text-xs text-nuit/40">Le pilotage intelligent de notre établissement.</footer>
      </div>
    </div>
  )
}
