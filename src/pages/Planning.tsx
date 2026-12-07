import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { supabase, type Enums } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { must, useData } from '../lib/useData'
import { addDays, daysBetween, diffDays, fmtDayShort, fmtMonth, isWeekend, todayISO } from '../lib/format'
import { RESERVATION_STATUS, HK_STATUS } from '../lib/labels'
import { guestName, roomLabel, useRefData } from '../lib/refdata'
import { Button, ErrorBox, Loading, PageHeader } from '../components/ui'
import ReservationForm, { type ReservationPreset } from '../components/ReservationForm'

interface Block {
  id: string
  roomId: string
  start: string
  end: string
  kind: Enums<'allocation_kind'>
  label: string
  status?: Enums<'reservation_status'>
  reservationId?: string
}

/** Extrait [début, fin) d'une plage PostgreSQL '[2026-12-10,2026-12-12)'. */
function parseRange(r: unknown): [string, string] {
  const m = String(r).match(/(\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})/)
  return m ? [m[1], m[2]] : ['', '']
}

const SPANS = [14, 21, 31]

export default function Planning() {
  const { can } = useAuth()
  const ref = useRefData()
  const [start, setStart] = useState(addDays(todayISO(), -2))
  const [span, setSpan] = useState(21)
  const [form, setForm] = useState<{ open: boolean; id?: string | null; preset?: ReservationPreset }>({ open: false })
  const end = addDays(start, span)
  const days = useMemo(() => daysBetween(start, span), [start, span])

  const data = useData(async () => {
    const [alloc, pending, status] = await Promise.all([
      supabase.from('room_allocations')
        .select('id, room_id, period, kind, reason, reservation_rooms(reservation_id, reservations(id, number, status, adults, children, guests(first_name, last_name)))')
        .overlaps('period', `[${start},${end})`),
      supabase.from('reservations')
        .select('id, number, status, arrival_date, departure_date, guests(first_name, last_name), reservation_rooms(room_id)')
        .in('status', ['demande', 'option', 'confirmee'])
        .lt('arrival_date', end).gt('departure_date', start).order('arrival_date'),
      supabase.from('room_status').select('room_id, hk_status, occupied'),
    ])
    const blocks: Block[] = must(alloc).map((a) => {
      const [s, e] = parseRange(a.period)
      const res = a.reservation_rooms?.reservations
      return {
        id: a.id, roomId: a.room_id, start: s, end: e, kind: a.kind,
        label: a.kind === 'hors_service' ? `Hors service – ${a.reason ?? ''}` : `${guestName(res?.guests)}${res ? ` · ${res.adults + res.children} pers.` : ''}`,
        status: res?.status, reservationId: res?.id,
      }
    })
    // Réservations sans chambre physique bloquée (demandes ou chambre non attribuée)
    const unplaced = must(pending).filter((r) => r.status === 'demande' || !r.reservation_rooms?.some((x) => x.room_id))
    return { blocks, unplaced, status: new Map(must(status).map((s) => [s.room_id, s])) }
  }, [start, end], ['room_allocations', 'reservations', 'room_status'])

  const openNew = (preset: ReservationPreset) => can('reservations.write') && setForm({ open: true, id: null, preset })
  const today = todayISO()
  const colW = span > 21 ? 44 : 58

  return (
    <>
      <PageHeader
        title="Planning chambres"
        subtitle={`${fmtMonth(start)} · une ligne par suite, une colonne par nuit`}
        actions={<>
          <div className="flex items-center rounded-md border border-beige-400 bg-white">
            <button className="p-2 hover:bg-casse" aria-label="Période précédente" onClick={() => setStart(addDays(start, -7))}><ChevronLeft size={16} /></button>
            <button className="px-2 text-sm hover:bg-casse" onClick={() => setStart(addDays(today, -2))}>Aujourd'hui</button>
            <button className="p-2 hover:bg-casse" aria-label="Période suivante" onClick={() => setStart(addDays(start, 7))}><ChevronRight size={16} /></button>
          </div>
          <input type="date" className="input w-auto" value={start} onChange={(e) => e.target.value && setStart(e.target.value)} />
          <select className="input w-auto" value={span} onChange={(e) => setSpan(Number(e.target.value))}>
            {SPANS.map((s) => <option key={s} value={s}>{s} jours</option>)}
          </select>
          {can('reservations.write') && <Button onClick={() => openNew({ arrival: today })}><Plus size={16} /> Réservation</Button>}
        </>}
      />
      <ErrorBox message={data.error ?? ref.error} />
      {(ref.loading || (data.loading && !data.data)) ? <Loading /> : (
        <div className="card overflow-x-auto">
          <div style={{ minWidth: 180 + colW * span }}>
            {/* En-tête des jours */}
            <div className="sticky top-0 z-10 flex border-b border-beige-200 bg-ivoire text-xs">
              <div className="w-[180px] shrink-0 px-3 py-2 font-medium text-nuit/60">Suite</div>
              {days.map((d) => (
                <div key={d} style={{ width: colW }}
                  className={`shrink-0 border-l border-beige-200 py-2 text-center ${d === today ? 'bg-or/20 font-semibold' : isWeekend(d) ? 'bg-beige-200/60' : ''}`}>
                  {fmtDayShort(d)}
                </div>
              ))}
            </div>
            {/* Lignes chambres */}
            {ref.data?.rooms.map((room) => {
              const st = data.data?.status.get(room.id)
              const blocks = (data.data?.blocks ?? []).filter((b) => b.roomId === room.id)
              return (
                <div key={room.id} className="relative flex border-b border-beige-200 last:border-0" style={{ height: 52 }}>
                  <div className="flex w-[180px] shrink-0 flex-col justify-center px-3">
                    <span className="truncate text-sm font-medium">{roomLabel(room)}</span>
                    {st && <span className={`mt-0.5 w-fit rounded border px-1.5 text-[10px] ${HK_STATUS[st.hk_status].cls}`}>{HK_STATUS[st.hk_status].label}</span>}
                  </div>
                  {days.map((d) => (
                    <button key={d} style={{ width: colW }} aria-label={`Réserver ${roomLabel(room)} le ${d}`}
                      onClick={() => openNew({ roomId: room.id, arrival: d })}
                      className={`shrink-0 border-l border-beige-200 ${d === today ? 'bg-or/10' : isWeekend(d) ? 'bg-beige-200/40' : ''} ${can('reservations.write') ? 'hover:bg-or/20' : 'cursor-default'}`} />
                  ))}
                  {blocks.map((b) => {
                    const from = Math.max(0, diffDays(start, b.start))
                    const to = Math.min(span, diffDays(start, b.end))
                    if (to <= 0 || from >= span) return null
                    const cls = b.kind === 'hors_service'
                      ? 'bg-[repeating-linear-gradient(45deg,#fecdd3,#fecdd3_6px,#fff1f2_6px,#fff1f2_12px)] text-rose-900 border-rose-400'
                      : RESERVATION_STATUS[b.status ?? 'confirmee'].bar
                    return (
                      <button key={b.id} title={b.label}
                        onClick={() => b.reservationId && setForm({ open: true, id: b.reservationId })}
                        className={`absolute top-2 z-[1] flex h-9 items-center overflow-hidden rounded-md border px-2 text-left text-xs font-medium shadow-sm ${cls}`}
                        style={{ left: 180 + from * colW + colW / 2, width: (to - from) * colW - 4 }}>
                        <span className="truncate">{b.label}</span>
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Légende */}
      <div className="mt-3 flex flex-wrap gap-3 text-xs">
        {(['option', 'confirmee', 'en_sejour', 'terminee'] as const).map((s) => (
          <span key={s} className="flex items-center gap-1.5"><span className={`h-3 w-5 rounded border ${RESERVATION_STATUS[s].bar}`} />{RESERVATION_STATUS[s].label}</span>
        ))}
        <span className="flex items-center gap-1.5"><span className="h-3 w-5 rounded border border-rose-400 bg-rose-200" />Hors service</span>
        <span className="text-nuit/50">Les barres commencent et finissent à mi-colonne : arrivée l'après-midi, départ le matin.</span>
      </div>

      {data.data && data.data.unplaced.length > 0 && (
        <div className="card mt-6 p-4">
          <h2 className="mb-2 text-lg font-semibold">Demandes et réservations sans chambre bloquée</h2>
          <ul className="divide-y divide-beige-200 text-sm">
            {data.data.unplaced.map((r) => (
              <li key={r.id}>
                <button className="flex w-full justify-between py-2 text-left hover:text-or-dark" onClick={() => setForm({ open: true, id: r.id })}>
                  <span>{r.number} · {guestName(r.guests)} · {RESERVATION_STATUS[r.status].label}</span>
                  <span className="text-nuit/60">{r.arrival_date} → {r.departure_date}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <ReservationForm open={form.open} reservationId={form.id} preset={form.preset}
        onClose={() => setForm({ open: false })}
        onSaved={() => { setForm({ open: false }); void data.reload() }} />
    </>
  )
}
