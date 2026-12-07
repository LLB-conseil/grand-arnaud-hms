import { useState } from 'react'
import { Plus, Search } from 'lucide-react'
import { supabase, type Enums } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { must, useData } from '../lib/useData'
import { addDays, fmtDate, fmtEur, todayISO } from '../lib/format'
import { RESERVATION_STATUS } from '../lib/labels'
import { guestName, roomLabel } from '../lib/refdata'
import { Badge, Button, Empty, ErrorBox, Loading, PageHeader } from '../components/ui'
import ReservationForm from '../components/ReservationForm'

type Status = Enums<'reservation_status'>
type Scope = 'a_venir' | 'en_cours' | 'passees' | 'toutes'

export default function Reservations() {
  const { can } = useAuth()
  const [scope, setScope] = useState<Scope>('a_venir')
  const [status, setStatus] = useState<Status | ''>('')
  const [q, setQ] = useState('')
  const [form, setForm] = useState<{ open: boolean; id?: string | null }>({ open: false })
  const today = todayISO()

  const list = useData(async () => {
    let query = supabase.from('reservations')
      .select('id, number, status, arrival_date, departure_date, nights, adults, children, external_ref, created_at, guests!inner(first_name, last_name, email, phone), reservation_channels(name), reservation_rooms(nightly_rate_ttc, rooms(name, number))')
      .limit(300)
    if (scope === 'a_venir') query = query.gte('arrival_date', today).order('arrival_date')
    if (scope === 'en_cours') query = query.lte('arrival_date', today).gt('departure_date', today).order('arrival_date')
    if (scope === 'passees') query = query.lt('departure_date', addDays(today, 1)).order('departure_date', { ascending: false })
    if (scope === 'toutes') query = query.order('arrival_date', { ascending: false })
    if (status) query = query.eq('status', status)
    const term = q.trim().replace(/[%,()]/g, ' ')
    if (term) {
      if (/^RES-/i.test(term)) query = query.ilike('number', `%${term}%`)
      else query = query.or(`last_name.ilike.%${term}%,first_name.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term}%`, { referencedTable: 'guests' })
    }
    return must(await query)
  }, [scope, status, q], ['reservations'])

  const scopes: [Scope, string][] = [['a_venir', 'À venir'], ['en_cours', 'En cours'], ['passees', 'Passées'], ['toutes', 'Toutes']]

  return (
    <>
      <PageHeader title="Réservations" subtitle="Hébergement individuel"
        actions={can('reservations.write') && <Button onClick={() => setForm({ open: true, id: null })}><Plus size={16} /> Nouvelle réservation</Button>} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex rounded-md border border-beige-400 bg-white p-0.5">
          {scopes.map(([k, l]) => (
            <button key={k} onClick={() => setScope(k)} className={`rounded px-3 py-1.5 text-sm ${scope === k ? 'bg-nuit text-ivoire' : 'hover:bg-casse'}`}>{l}</button>
          ))}
        </div>
        <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value as Status | '')}>
          <option value="">Tous les statuts</option>
          {(Object.keys(RESERVATION_STATUS) as Status[]).map((s) => <option key={s} value={s}>{RESERVATION_STATUS[s].label}</option>)}
        </select>
        <div className="relative min-w-[240px] flex-1">
          <Search size={15} className="absolute left-3 top-2.5 text-nuit/40" />
          <input className="input pl-9" placeholder="Nom, email, téléphone ou n° RES-…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      <ErrorBox message={list.error} />
      {list.loading && !list.data ? <Loading /> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-beige-200 bg-ivoire text-left text-xs uppercase tracking-wide text-nuit/55">
              <tr>
                <th className="px-3 py-2">N°</th><th className="px-3 py-2">Client</th><th className="px-3 py-2">Suite</th>
                <th className="px-3 py-2">Arrivée</th><th className="px-3 py-2">Départ</th><th className="px-3 py-2 text-right">Nuits</th>
                <th className="px-3 py-2">Canal</th><th className="px-3 py-2 text-right">Hébergement TTC</th><th className="px-3 py-2">Statut</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-beige-200">
              {list.data?.map((r) => {
                const rr = r.reservation_rooms?.[0]
                return (
                  <tr key={r.id} className="cursor-pointer hover:bg-casse" onClick={() => setForm({ open: true, id: r.id })}>
                    <td className="px-3 py-2 font-mono text-xs">{r.number}</td>
                    <td className="px-3 py-2">{guestName(r.guests)}</td>
                    <td className="px-3 py-2">{rr?.rooms ? roomLabel(rr.rooms) : <span className="text-nuit/40">non attribuée</span>}</td>
                    <td className="px-3 py-2">{fmtDate(r.arrival_date)}</td>
                    <td className="px-3 py-2">{fmtDate(r.departure_date)}</td>
                    <td className="px-3 py-2 text-right">{r.nights}</td>
                    <td className="px-3 py-2">{r.reservation_channels?.name}</td>
                    <td className="px-3 py-2 text-right">{fmtEur((r.reservation_rooms ?? []).reduce((s, x) => s + Number(x.nightly_rate_ttc), 0) * (r.nights ?? 0))}</td>
                    <td className="px-3 py-2"><Badge className={RESERVATION_STATUS[r.status].badge}>{RESERVATION_STATUS[r.status].label}</Badge></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {list.data?.length === 0 && <Empty>Aucune réservation pour ces critères.</Empty>}
        </div>
      )}

      <ReservationForm open={form.open} reservationId={form.id}
        onClose={() => setForm({ open: false })}
        onSaved={(id) => { setForm({ open: true, id }); void list.reload() }} />
    </>
  )
}
