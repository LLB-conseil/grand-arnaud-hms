import { useState } from 'react'
import { humanError } from '../lib/errors'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { must, useData } from '../lib/useData'
import { addDays, fmtDate, fmtDayLong, fmtEur, fmtPct, todayISO } from '../lib/format'
import { HK_STATUS, RESERVATION_STATUS } from '../lib/labels'
import { byDate, guestName, roomLabel } from '../lib/refdata'
import { Badge, Button, Card, Empty, ErrorBox, Loading, PageHeader, Stat } from '../components/ui'
import ReservationForm from '../components/ReservationForm'
import HomeTodo from '../components/HomeTodo'

type Period = 'jour' | 'semaine' | 'mois'

function periodRange(p: Period, today: string): [string, string] {
  if (p === 'jour') return [today, addDays(today, 1)]
  if (p === 'semaine') return [today, addDays(today, 7)]
  const d = new Date(); const first = new Date(d.getFullYear(), d.getMonth(), 1); const next = new Date(d.getFullYear(), d.getMonth() + 1, 1)
  const iso = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
  return [iso(first), iso(next)]
}

export default function Dashboard() {
  const { can, establishment, profile } = useAuth()
  const [actErr, setActErr] = useState<string | null>(null)
  const [acting, setActing] = useState<string | null>(null)
  // Check-in / check-out en un clic (la base vérifie la suite, crée la tâche de ménage au départ)
  async function move(id: string, to: 'en_sejour' | 'terminee', who: string) {
    setActErr(null)
    if (to === 'terminee') {
      const { data: b } = await supabase.from('v_reservation_balance').select('balance').eq('reservation_id', id).maybeSingle()
      const due = Number(b?.balance ?? 0)
      if (due > 0.009 && !confirm(`Il reste ${fmtEur(due)} à payer pour ${who}. Faire le check-out quand même ?`)) return
    }
    setActing(id)
    const { error } = await supabase.from('reservations').update({ status: to }).eq('id', id)
    setActing(null)
    if (error) setActErr(humanError(error)); else void d.reload()
  }
  async function roomMoved(id: string) {
    setActErr(null); setActing(id)
    const { error } = await supabase.rpc('confirm_room_move', { p_rr: id })
    setActing(null)
    if (error) setActErr(humanError(error)); else void d.reload()
  }
  const navigate = useNavigate()
  const [period, setPeriod] = useState<Period>('jour')
  const [openId, setOpenId] = useState<string | null>(null)
  const today = todayISO()
  const [from, to] = periodRange(period, today)
  const canRes = can('reservations.read')
  const canWrite = can('reservations.write')

  const d = useData(async () => {
    const rooms = must(await supabase.from('rooms').select('id, name, number, sellable').eq('active', true).order('sort_order'))
    const status = must(await supabase.from('room_status').select('room_id, hk_status, occupied'))
    const notifications = must(await supabase.from('notifications').select('id, kind, link_table, title, body, severity, created_at').is('read_at', null).order('created_at', { ascending: false }).limit(30))
    if (!canRes) return { rooms, status, notifications, moves: [], arrivals: [], departures: [], inHouse: 0, tonight: [], toConfirm: 0, cancelled: 0, unpaid: [], revenue: null, kpi: null }

    const sel = 'id, number, status, arrival_date, departure_date, eta, etd, adults, children, special_requests, guests(first_name, last_name), reservation_rooms(arrival_date, room_id, rooms(name, number))'
    const [arrivals, departures, inHouse, tonight, toConfirm, cancelled, unpaid, revenue, kpi, moving] = await Promise.all([
      supabase.from('reservations').select(sel).gte('arrival_date', from).lt('arrival_date', to).in('status', ['option', 'confirmee', 'en_sejour', 'demande']).order('arrival_date'),
      supabase.from('reservations').select(sel).gte('departure_date', from).lt('departure_date', to).in('status', ['confirmee', 'en_sejour', 'terminee']).order('departure_date'),
      supabase.from('reservations').select('id', { count: 'exact', head: true }).eq('status', 'en_sejour'),
      supabase.from('room_allocations').select('room_id, kind').overlaps('period', `[${today},${addDays(today, 1)})`),
      supabase.from('reservations').select('id', { count: 'exact', head: true }).in('status', ['demande', 'option']).gte('departure_date', today),
      supabase.from('reservations').select('id', { count: 'exact', head: true }).eq('status', 'annulee').gte('cancelled_at', from),
      can('billing.read')
        ? supabase.from('v_reservation_balance').select('reservation_id, number, deposit_missing, balance').gt('deposit_missing', 0).limit(20)
        : Promise.resolve({ data: [], error: null }),
      supabase.from('v_room_revenue_daily').select('stay_date, rooms_sold, revenue_ht, revenue_ttc').gte('stay_date', from).lt('stay_date', to),
      establishment
        ? supabase.rpc('kpi_period', { p_establishment: establishment.id, p_from: from, p_to: addDays(to, -1) })
        : Promise.resolve({ data: null, error: null }),
      supabase.from('reservation_rooms').select('id, arrival_date, move_reason, room_id, rooms(name, number), reservations!inner(id, status, arrival_date, departure_date, guests(first_name, last_name), reservation_rooms(departure_date, rooms(name, number)))')
        .is('moved_at', null).lt('arrival_date', to).gte('departure_date', today).in('reservations.status', ['confirmee', 'en_sejour']).order('arrival_date'),
    ])
    const rev = must(revenue)
    return {
      rooms, status, notifications,
      moves: must(moving).filter((m) => m.arrival_date > m.reservations.arrival_date), arrivals: must(arrivals), departures: must(departures), inHouse: inHouse.count ?? 0,
      tonight: must(tonight), toConfirm: toConfirm.count ?? 0, cancelled: cancelled.count ?? 0,
      unpaid: (unpaid.data ?? []) as { reservation_id: string | null; number: string | null; deposit_missing: number | null }[],
      revenue: { ht: rev.reduce((s, r) => s + Number(r.revenue_ht ?? 0), 0), ttc: rev.reduce((s, r) => s + Number(r.revenue_ttc ?? 0), 0) },
      kpi: (kpi.data ?? null) as Record<string, number | null> | null,
    }
  }, [period, canRes], ['reservations', 'room_status', 'room_allocations', 'notifications'])

  const [allFigures, setAllFigures] = useState(false)
  const x = d.data
  // Déjà détaillées dans « Demandes à relancer » et « Paiements à suivre »
  const inTodo = [...(can('events.read') ? ['option_expire', 'evenement_a_preparer'] : []), ...(can('crm.read') ? ['relance', 'demande_site'] : []), ...(can('quotes.read') ? ['devis_sans_reponse'] : []), ...(can('billing.read') ? ['paiement_attendu'] : [])]
  const alerts = (x?.notifications ?? []).filter((n) => !inTodo.includes(n.kind) || (n.kind === 'option_expire' && n.link_table !== 'events')).slice(0, 8)
  const hk = (k: string) => x?.status.filter((s) => s.hk_status === k).length ?? 0
  const occupiedTonight = x ? new Set(x.tonight.filter((a) => a.kind === 'reservation').map((a) => a.room_id)).size : 0
  const blockedTonight = x ? new Set(x.tonight.filter((a) => a.kind === 'hors_service').map((a) => a.room_id)).size : 0
  const sellable = x?.rooms.filter((r) => r.sellable).length ?? 0
  const periodLabel = { jour: "aujourd'hui", semaine: '7 prochains jours', mois: 'ce mois-ci' }[period]

  return (
    <>
      <PageHeader title={`Bonjour${profile?.full_name ? ` ${profile.full_name.split(' ')[0]}` : ''}`}
        subtitle={`${establishment?.name ?? ''} · ${fmtDayLong(today)}`}
        actions={canRes && (
          <div role="group" aria-label="Période" className="flex rounded-md border border-beige-400 bg-white p-0.5">
            {(['jour', 'semaine', 'mois'] as Period[]).map((p) => (
              <button key={p} onClick={() => setPeriod(p)} className={`rounded px-3 py-1.5 text-sm capitalize ${period === p ? 'bg-nuit text-ivoire' : 'hover:bg-casse'}`}>{p}</button>
            ))}
          </div>
        )} />
      <ErrorBox message={d.error} />
      <ErrorBox message={actErr} />
      {d.loading && !x ? <Loading /> : x && (
        <div className="space-y-6">
          <div className="grid gap-6 xl:grid-cols-2">
            {canRes && (
              <Card title={`Arrivées ${periodLabel}${x.arrivals.length ? ` (${x.arrivals.length})` : ''}`}>
                {x.arrivals.length === 0 ? <Empty>Aucune arrivée.</Empty> : (
                  <ul className="divide-y divide-beige-200 text-sm">
                    {x.arrivals.map((r) => (
                      <li key={r.id} className="flex items-center gap-2">
                        <button className="flex min-w-0 flex-1 items-center justify-between gap-2 py-2 text-left hover:text-or-dark" onClick={() => setOpenId(r.id)}>
                          <span>
                            <span className="font-medium">{guestName(r.guests)}</span>
                            <span className="text-nuit/55"> · {roomLabel(byDate(r.reservation_rooms)[0]?.rooms) === '—' ? 'suite non attribuée' : roomLabel(byDate(r.reservation_rooms)[0].rooms)}</span>
                            {period !== 'jour' && <span className="text-nuit/55"> · {fmtDate(r.arrival_date)}</span>}
                            {r.eta && <span className="text-nuit/55"> · vers {r.eta.slice(0, 5)}</span>}
                            {r.special_requests && <span className="block text-xs text-amber-700">{r.special_requests}</span>}
                          </span>
                          <Badge className={RESERVATION_STATUS[r.status].badge}>{RESERVATION_STATUS[r.status].label}</Badge>
                        </button>
                        {canWrite && ['confirmee', 'option'].includes(r.status) && r.arrival_date <= today && byDate(r.reservation_rooms)[0]?.rooms && (
                          <Button variant="secondary" busy={acting === r.id} onClick={() => void move(r.id, 'en_sejour', guestName(r.guests))}>Check-in</Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            )}
            {canRes && (
              <Card title={`Départs ${periodLabel}${x.departures.length ? ` (${x.departures.length})` : ''}`}>
                {x.departures.length === 0 ? <Empty>Aucun départ.</Empty> : (
                  <ul className="divide-y divide-beige-200 text-sm">
                    {x.departures.map((r) => (
                      <li key={r.id} className="flex items-center gap-2">
                        <button className="flex min-w-0 flex-1 items-center justify-between gap-2 py-2 text-left hover:text-or-dark" onClick={() => setOpenId(r.id)}>
                          <span>
                            <span className="font-medium">{guestName(r.guests)}</span>
                            <span className="text-nuit/55"> · {roomLabel(byDate(r.reservation_rooms).slice(-1)[0]?.rooms)}</span>
                            {r.etd && <span className="text-nuit/55"> · vers {r.etd.slice(0, 5)}</span>}
                          </span>
                          <Badge className={RESERVATION_STATUS[r.status].badge}>{RESERVATION_STATUS[r.status].label}</Badge>
                        </button>
                        {canWrite && r.status === 'en_sejour' && r.departure_date <= today && (
                          <Button variant="secondary" busy={acting === r.id} onClick={() => void move(r.id, 'terminee', guestName(r.guests))}>Check-out</Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            )}
          </div>
          {x.moves.length > 0 && (
            <Card title={`Changements de chambre ${periodLabel} (${x.moves.length})`}>
              <ul className="divide-y divide-beige-200 text-sm">
                {x.moves.map((m) => {
                  const st = x.status.find((y) => y.room_id === m.room_id)?.hk_status
                  const old = m.reservations.reservation_rooms.find((y) => y.departure_date === m.arrival_date)
                  return (
                    <li key={m.id} className="flex items-center gap-2">
                      <button className="min-w-0 flex-1 py-2 text-left hover:text-or-dark" onClick={() => setOpenId(m.reservations.id)}>
                        <span className="font-medium">{guestName(m.reservations.guests)}</span>
                        <span className="text-nuit/55"> · {roomLabel(old?.rooms)} → {roomLabel(m.rooms)}{m.arrival_date !== today ? ` · ${fmtDate(m.arrival_date)}` : ''}{m.move_reason ? ` · ${m.move_reason}` : ''}</span>
                        {st && m.arrival_date <= today && <span className={`ml-2 inline-block rounded border px-1.5 text-[11px] ${HK_STATUS[st].cls}`}>{HK_STATUS[st].label}</span>}
                      </button>
                      {canWrite && m.reservations.status === 'en_sejour' && m.arrival_date <= today && <Button variant="secondary" busy={acting === m.id} onClick={() => void roomMoved(m.id)}>C'est fait</Button>}
                    </li>
                  )
                })}
              </ul>
            </Card>
          )}
          <HomeTodo />
          {canRes && (
            <section aria-label="Chiffres" className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-semibold">Chiffres</h2>
                <button className="text-sm underline hover:text-or-dark" aria-expanded={allFigures} onClick={() => setAllFigures(!allFigures)}>{allFigures ? 'Réduire' : 'Voir tous les chiffres'}</button>
              </div>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Stat label="Libres ce soir" value={Math.max(0, sellable - occupiedTonight - blockedTonight)} sub={`sur ${sellable} suites`} onClick={() => navigate('/planning')} />
                <Stat label="À nettoyer" value={hk('a_nettoyer') + hk('en_cours')} tone={hk('a_nettoyer') ? 'warn' : 'default'} onClick={() => navigate('/menage')} />
                <Stat label={`Occupation (${periodLabel})`} value={fmtPct(x.kpi?.taux_occupation)} />
                <Stat label={`CA hébergement (${periodLabel})`} value={fmtEur(x.revenue?.ht)} sub="HT, réservations confirmées" />
                {allFigures && <>
                  <Stat label="Clients présents" value={x.inHouse} />
                  <Stat label="Occupées ce soir" value={occupiedTonight} />
                  <Stat label="Prêtes" value={hk('prete') + hk('controlee')} />
                  <Stat label="Bloquées (maintenance)" value={blockedTonight || hk('bloquee')} tone={blockedTonight ? 'alert' : 'default'} onClick={() => navigate('/maintenance')} />
                  <Stat label="Réservations à confirmer" value={x.toConfirm} sub="demandes et options" tone={x.toConfirm ? 'warn' : 'default'} onClick={() => navigate('/reservations')} />
                  <Stat label={`Annulées (${periodLabel})`} value={x.cancelled} />
                  <Stat label="Prix moyen HT (ADR)" value={fmtEur(x.kpi?.adr_ht)} />
                  <Stat label="RevPAR HT" value={fmtEur(x.kpi?.revpar_ht)} />
                </>}
              </div>
            </section>
          )}
          <div className="grid gap-6 xl:grid-cols-2">
            <Card title="État des suites">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {x.rooms.map((r) => {
                  const s = x.status.find((y) => y.room_id === r.id)
                  return (
                    <div key={r.id} className="rounded-md border border-beige-200 bg-ivoire px-3 py-2">
                      <div className="text-sm font-medium">{roomLabel(r)}</div>
                      {s && <span className={`mt-1 inline-block rounded border px-1.5 text-[11px] ${HK_STATUS[s.hk_status].cls}`}>{HK_STATUS[s.hk_status].label}{s.occupied ? ' · occupée' : ''}</span>}
                    </div>
                  )
                })}
              </div>
            </Card>
            <Card title="Alertes">
              {alerts.length === 0 && x.unpaid.length === 0 ? <Empty>Aucune alerte en attente.</Empty> : (
                <ul className="space-y-2 text-sm">
                  {x.unpaid.map((u) => (
                    <li key={u.reservation_id}>
                      <button className="text-left text-amber-800 hover:underline" onClick={() => u.reservation_id && setOpenId(u.reservation_id)}>
                        {u.number} : acompte manquant de {fmtEur(u.deposit_missing)}
                      </button>
                    </li>
                  ))}
                  {alerts.map((n) => (
                    <li key={n.id} className={n.severity === 'urgent' ? 'text-rose-700' : n.severity === 'attention' ? 'text-amber-800' : ''}>
                      <span className="font-medium">{n.title}</span>{n.body && <span className="text-nuit/60"> · {n.body}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}
      <ReservationForm open={!!openId} reservationId={openId} onClose={() => setOpenId(null)} onSaved={() => { setOpenId(null); void d.reload() }} />
    </>
  )
}
