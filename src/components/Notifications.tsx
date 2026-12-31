import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell } from 'lucide-react'
import { supabase, type Tables } from '../lib/supabase'
import { useAuth } from '../lib/auth'

type N = Tables<'notifications'>
const SEV: Record<string, string> = { urgent: 'border-l-rose-600', attention: 'border-l-amber-500', info: 'border-l-sky-500' }

/** Où mène une alerte : la page qui permet d'agir. */
function target(n: N): string | null {
  switch (n.link_table) {
    case 'quotes': return '/devis'
    case 'invoices': case 'payment_schedules': return '/factures'
    case 'leads': return `/crm?demande=${n.link_id}`
    case 'events': return `/mariages?dossier=${n.link_id}`
    case 'reservations': case 'groups': return '/reservations'
    case 'supplier_invoices': return '/factures-fournisseurs'
    case 'maintenance_tickets': return '/maintenance'
    case 'housekeeping_tasks': case 'rooms': return '/menage'
    case 'pricing_recommendations': return '/revenue'
    default: return null
  }
}

export function NotificationBell({ dark = false }: { dark?: boolean }) {
  const { session } = useAuth()
  const user = session?.user
  const navigate = useNavigate()
  const [items, setItems] = useState<N[]>([])
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  async function load() {
    const { data } = await supabase.from('notifications').select('*').is('read_at', null).order('created_at', { ascending: false }).limit(50)
    setItems((data ?? []) as N[])
  }
  useEffect(() => {
    if (!user) return
    void load()
    const ch = supabase.channel(`notif-bell-${Math.random().toString(36).slice(2)}`).on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, () => void load()).subscribe()
    const t = setInterval(() => void load(), 5 * 60_000)
    return () => { void supabase.removeChannel(ch); clearInterval(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])

  async function markRead(ids: string[]) {
    if (!ids.length) return
    setItems((x) => x.filter((n) => !ids.includes(n.id)))
    await supabase.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids)
  }
  function go(n: N) {
    void markRead([n.id]); setOpen(false)
    const t = target(n); if (t) navigate(t)
  }

  const urgent = items.some((n) => n.severity === 'urgent')
  return (
    <div className="relative" ref={ref}>
      <button aria-label={`Alertes (${items.length})`} onClick={() => setOpen(!open)} className={`relative rounded p-1.5 ${dark ? 'text-ivoire/80 hover:bg-white/10' : 'hover:bg-beige-200'}`}>
        <Bell size={18} />
        {items.length > 0 && <span className={`absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full px-1 text-center text-[10px] font-semibold leading-[18px] text-white ${urgent ? 'bg-rose-600' : 'bg-or-dark'}`}>{items.length > 9 ? '9+' : items.length}</span>}
      </button>
      {open && (
        <div className={`absolute z-50 mt-2 w-[340px] max-w-[90vw] overflow-hidden rounded-lg border border-beige-200 bg-white text-nuit shadow-xl ${dark ? 'left-0' : 'right-0'}`}>
          <div className="flex items-center justify-between border-b border-beige-200 px-3 py-2 text-sm font-medium">
            Alertes
            {items.length > 0 && <button className="text-xs font-normal underline" onClick={() => void markRead(items.map((n) => n.id))}>Tout marquer comme lu</button>}
          </div>
          <ul className="max-h-[60vh] divide-y divide-beige-200 overflow-y-auto">
            {items.length === 0 && <li className="p-4 text-center text-sm text-nuit/50">Aucune alerte non lue.</li>}
            {items.map((n) => (
              <li key={n.id} className={`border-l-4 ${SEV[n.severity] ?? SEV.info}`}>
                <button className="block w-full px-3 py-2 text-left hover:bg-casse" onClick={() => go(n)}>
                  <div className="text-sm font-medium">{n.title}</div>
                  {n.body && <div className="text-xs text-nuit/65">{n.body}</div>}
                  <div className="mt-0.5 text-[11px] text-nuit/45">{new Date(n.created_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
