import { useEffect, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { supabase, type Enums, type Tables } from '../lib/supabase'
import { humanError } from '../lib/errors'
import { addDays, diffDays, fmtDate, fmtEur, todayISO } from '../lib/format'
import { HK_STATUS } from '../lib/labels'
import { roomLabel } from '../lib/refdata'
import { Button, ErrorBox, Field } from './ui'

export type Segment = Pick<Tables<'reservation_rooms'>, 'id' | 'room_id' | 'arrival_date' | 'departure_date' | 'nightly_rate_ttc' | 'moved_at' | 'move_reason'>

const REASONS = ['Demande du client', 'Problème technique', 'Bruit', 'Geste commercial', 'Organisation']

// Chambres du séjour dans l'ordre des dates, et changement de chambre en cours de séjour
export default function RoomMoves({ reservationId, status, segments, rooms, people, canWrite, onChanged }: {
  reservationId: string; status: Enums<'reservation_status'>; segments: Segment[]; rooms: Tables<'rooms'>[]; people: number; canWrite: boolean; onChanged: () => Promise<void>
}) {
  const today = todayISO()
  const start = segments[0].arrival_date, end = segments[segments.length - 1].departure_date
  const min = today > start ? today : start, max = addDays(end, -1)
  const inHouse = status === 'en_sejour'
  const first = inHouse ? min : (addDays(start, 1) > min ? addDays(start, 1) : min)
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState(first > max ? max : first)
  const [to, setTo] = useState('')
  const [price, setPrice] = useState('')
  const [reason, setReason] = useState('')
  const [taken, setTaken] = useState<Set<string>>(new Set())
  const [hk, setHk] = useState<Map<string, Enums<'hk_status'>>>(new Map())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const label = (id: string | null) => roomLabel(rooms.find((r) => r.id === id))
  const seg = segments.find((s) => s.arrival_date <= from && s.departure_date > from)
  const can = canWrite && ['option', 'confirmee', 'en_sejour'].includes(status) && min <= max && segments.every((s) => s.room_id)

  useEffect(() => {
    if (!open || !seg) return
    void (async () => {
      const [a, s] = await Promise.all([
        supabase.from('room_allocations').select('room_id, reservation_room_id').overlaps('period', `[${from},${seg.departure_date})`),
        supabase.from('room_status').select('room_id, hk_status'),
      ])
      setTaken(new Set((a.data ?? []).map((x) => x.room_id)))
      setHk(new Map((s.data ?? []).map((x) => [x.room_id, x.hk_status])))
    })()
  }, [open, from, seg?.departure_date, seg?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (to && taken.has(to)) setTo('') }, [taken, to])

  const run = async (fn: () => PromiseLike<{ error: unknown }>) => {
    setBusy(true); setError(null)
    const { error: e } = await fn()
    if (e) setError(humanError(e)); else { await onChanged(); setOpen(false); setTo(''); setPrice(''); setReason('') }
    setBusy(false)
  }
  const target = rooms.find((r) => r.id === to)
  const now = inHouse && from === today
  const amount = price.trim() === '' ? null : Number(price.replace(',', '.'))
  const nights = seg ? diffDays(from, seg.departure_date) : 0

  return (
    <div className="mt-3">
      <span className="label">{segments.length > 1 ? 'Chambres du séjour' : 'Chambre'}</span>
      <ErrorBox message={error} />
      <ul className="divide-y divide-beige-200 rounded-md border border-beige-200 bg-white text-sm">
        {segments.map((s, i) => {
          const planned = i > 0 && !s.moved_at && status !== 'terminee'
          return (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span>
                <span className="font-medium">{label(s.room_id)}</span>
                <span className="text-nuit/60"> · {fmtDate(s.arrival_date)} → {fmtDate(s.departure_date)} · {fmtEur(s.nightly_rate_ttc)} / nuit</span>
                {(planned || s.move_reason) && <span className="block text-xs text-nuit/55">{[planned && 'changement prévu', s.move_reason].filter(Boolean).join(' · ')}</span>}
              </span>
              {canWrite && planned && (
                <span className="flex gap-2">
                  {inHouse && s.arrival_date <= today && <Button type="button" variant="gold" busy={busy} onClick={() => void run(() => supabase.rpc('confirm_room_move', { p_rr: s.id }))}>Le client a changé de chambre</Button>}
                  <button type="button" className="text-xs text-rose-700 underline" disabled={busy} onClick={() => confirm('Annuler ce changement de chambre ? Le client garde la chambre précédente.') && void run(() => supabase.rpc('cancel_room_move', { p_rr: s.id }))}>annuler</button>
                </span>
              )}
            </li>
          )
        })}
      </ul>
      {can && !open && <Button type="button" variant="secondary" className="mt-2" onClick={() => setOpen(true)}>Changer de chambre en cours de séjour</Button>}
      {can && open && (
        <div className="mt-2 space-y-3 rounded-md border border-or bg-white p-3" role="group" aria-label="Changement de chambre">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="À partir du"><input className="input" type="date" min={min} max={max} value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></Field>
            <Field label="Prix par nuit TTC (€)" hint={seg ? `Vide : le prix actuel est gardé (${fmtEur(seg.nightly_rate_ttc)})` : undefined}>
              <input className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
            </Field>
            <Field label="Motif"><input className="input" list="motifs-chambre" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            <datalist id="motifs-chambre">{REASONS.map((r) => <option key={r} value={r} />)}</datalist>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {rooms.filter((r) => r.id !== seg?.room_id && r.sellable).map((r) => {
              const off = taken.has(r.id), st = hk.get(r.id)
              return (
                <button key={r.id} type="button" disabled={off} aria-pressed={to === r.id} onClick={() => setTo(r.id)}
                  className={`rounded-md border px-3 py-2 text-left text-sm transition ${to === r.id ? 'border-or bg-or/15 ring-2 ring-or/40' : off ? 'cursor-not-allowed border-beige-200 bg-casse text-nuit/35' : 'border-beige-400 hover:border-or'}`}>
                  <div className="font-medium">{roomLabel(r)}</div>
                  <div className="text-xs text-nuit/55">{off ? 'occupée sur ces dates' : now && st ? HK_STATUS[st].label.toLowerCase() : 'libre'}</div>
                </button>
              )
            })}
          </div>
          {target && (
            <div className="rounded bg-casse px-3 py-2 text-sm">
              <span className="inline-flex flex-wrap items-center gap-1 font-medium">{label(seg?.room_id ?? null)} <ArrowRight size={14} /> {roomLabel(target)}</span>
              <span className="text-nuit/60"> · {now ? 'tout de suite' : `le ${fmtDate(from)}`}, {nights} nuit{nights > 1 ? 's' : ''}{amount !== null && amount >= 0 ? ` à ${fmtEur(amount)}` : ', prix inchangé'}</span>
              {now && hk.get(target.id) && !['prete', 'controlee', 'nettoyee'].includes(hk.get(target.id)!) && <div className="text-xs text-amber-800">⚠ Cette chambre n'est pas prête ({HK_STATUS[hk.get(target.id)!].label.toLowerCase()}).</div>}
              {target.max_capacity && people > target.max_capacity && <div className="text-xs text-amber-800">⚠ {people} personnes pour une capacité de {target.max_capacity}.</div>}
              {target.bathroom_type === 'partagee' && <div className="text-xs text-amber-800">⚠ Salle de bain partagée.</div>}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Fermer</Button>
            <Button type="button" busy={busy} disabled={!target || (amount !== null && !(amount >= 0))}
              onClick={() => void run(() => supabase.rpc('change_room', { p_res: reservationId, p_from: from, p_room: to, p_rate: amount ?? undefined, p_reason: reason || undefined }))}>
              {now ? 'Changer de chambre maintenant' : 'Prévoir le changement'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
