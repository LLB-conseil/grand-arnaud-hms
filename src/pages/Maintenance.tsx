import { useState } from 'react'
import { Plus } from 'lucide-react'
import { supabase, type Enums, type Tables } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { addDays, fmtDate, fmtEur, todayISO } from '../lib/format'
import { PRIORITY_LABEL, TICKET_STATUS } from '../lib/labels'
import { roomLabel, useRefData } from '../lib/refdata'
import { Badge, Button, Empty, ErrorBox, Field, Loading, Modal, PageHeader } from '../components/ui'

type Ticket = Tables<'maintenance_tickets'>
type TStatus = Enums<'ticket_status'>
const PRIO_CLS: Record<string, string> = { basse: 'bg-slate-100 text-slate-700', normale: 'bg-sky-100 text-sky-800', haute: 'bg-amber-100 text-amber-800', urgente: 'bg-rose-100 text-rose-800' }

export default function Maintenance() {
  const { can, establishment } = useAuth()
  const ref = useRefData()
  const [filter, setFilter] = useState<'ouverts' | 'termines' | 'tous'>('ouverts')
  const [edit, setEdit] = useState<{ open: boolean; t?: Ticket }>({ open: false })

  const list = useData(async () => {
    let q = supabase.from('maintenance_tickets').select('*').order('created_at', { ascending: false }).limit(300)
    if (filter === 'ouverts') q = q.neq('status', 'termine')
    if (filter === 'termines') q = q.eq('status', 'termine')
    return must(await q)
  }, [filter], ['maintenance_tickets'])

  const rooms = new Map((ref.data?.rooms ?? []).map((r) => [r.id, r]))
  return (
    <>
      <PageHeader title="Maintenance" subtitle="Tickets techniques, historique par suite"
        actions={can('maintenance.write') && <Button onClick={() => setEdit({ open: true })}><Plus size={16} /> Déclarer une anomalie</Button>} />
      <div className="mb-4 flex rounded-md border border-beige-400 bg-white p-0.5 w-fit">
        {(['ouverts', 'termines', 'tous'] as const).map((k) => (
          <button key={k} onClick={() => setFilter(k)} className={`rounded px-3 py-1.5 text-sm capitalize ${filter === k ? 'bg-nuit text-ivoire' : 'hover:bg-casse'}`}>{k === 'termines' ? 'terminés' : k}</button>
        ))}
      </div>
      <ErrorBox message={list.error} />
      {list.loading && !list.data ? <Loading /> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-beige-200 bg-ivoire text-left text-xs uppercase tracking-wide text-nuit/55">
              <tr><th className="px-3 py-2">Déclaré le</th><th className="px-3 py-2">Suite / zone</th><th className="px-3 py-2">Problème</th>
                <th className="px-3 py-2">Priorité</th><th className="px-3 py-2">Statut</th><th className="px-3 py-2">Blocage</th><th className="px-3 py-2 text-right">Coût HT</th></tr>
            </thead>
            <tbody className="divide-y divide-beige-200">
              {list.data?.map((t) => (
                <tr key={t.id} className="cursor-pointer hover:bg-casse" onClick={() => setEdit({ open: true, t })}>
                  <td className="px-3 py-2">{fmtDate(t.created_at)}</td>
                  <td className="px-3 py-2">{t.room_id ? roomLabel(rooms.get(t.room_id)) : t.zone ?? '—'}</td>
                  <td className="px-3 py-2">{t.title}</td>
                  <td className="px-3 py-2"><Badge className={PRIO_CLS[t.priority]}>{PRIORITY_LABEL[t.priority]}</Badge></td>
                  <td className="px-3 py-2">{TICKET_STATUS[t.status]}</td>
                  <td className="px-3 py-2">{t.blocks_room ? `${fmtDate(t.block_from)} → ${fmtDate(t.block_to)}` : '—'}</td>
                  <td className="px-3 py-2 text-right">{fmtEur(t.cost_ht)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data?.length === 0 && <Empty>Aucun ticket.</Empty>}
        </div>
      )}
      <TicketEditor open={edit.open} ticket={edit.t} rooms={ref.data?.rooms ?? []} establishmentId={establishment?.id} canWrite={can('maintenance.write')}
        onClose={() => setEdit({ open: false })} onSaved={() => { setEdit({ open: false }); void list.reload() }} />
    </>
  )
}

function TicketEditor({ open, ticket, rooms, establishmentId, canWrite, onClose, onSaved }:
  { open: boolean; ticket?: Ticket; rooms: Tables<'rooms'>[]; establishmentId?: string; canWrite: boolean; onClose: () => void; onSaved: () => void }) {
  const init = () => ({
    room_id: ticket?.room_id ?? '', zone: ticket?.zone ?? '', title: ticket?.title ?? '', description: ticket?.description ?? '',
    priority: ticket?.priority ?? 'normale', status: (ticket?.status ?? 'a_traiter') as TStatus,
    blocks_room: ticket?.blocks_room ?? false, block_from: ticket?.block_from ?? todayISO(), block_to: ticket?.block_to ?? addDays(todayISO(), 1),
    cost_ht: ticket?.cost_ht?.toString() ?? '', intervention_date: ticket?.intervention_date ?? '', comment: '',
  })
  const [f, setF] = useState(init)
  const [lastKey, setLastKey] = useState<string>('')
  const key = `${open}-${ticket?.id ?? 'new'}`
  if (key !== lastKey) { setLastKey(key); if (open) setF(init()) }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    if (!f.title.trim()) { setError('Décrivez le problème.'); return }
    if (f.blocks_room && !f.room_id) { setError('Choisissez la suite à bloquer.'); return }
    if (!establishmentId) return
    setBusy(true); setError(null)
    const comments = [...((ticket?.comments as { at: string; text: string }[] | null) ?? [])]
    if (f.comment.trim()) comments.push({ at: new Date().toISOString(), text: f.comment.trim() })
    const row = {
      room_id: f.room_id || null, zone: f.zone || null, title: f.title.trim(), description: f.description || null,
      priority: f.priority, status: f.status, blocks_room: f.blocks_room,
      block_from: f.blocks_room ? f.block_from : null, block_to: f.blocks_room ? f.block_to : null,
      cost_ht: f.cost_ht ? Number(f.cost_ht.replace(',', '.')) : null, intervention_date: f.intervention_date || null, comments,
    }
    const res = ticket
      ? await supabase.from('maintenance_tickets').update(row).eq('id', ticket.id)
      : await supabase.from('maintenance_tickets').insert({ ...row, establishment_id: establishmentId })
    setBusy(false)
    if (res.error) setError(humanError(res.error)); else onSaved()
  }

  const set = (k: keyof ReturnType<typeof init>) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  return (
    <Modal open={open} onClose={onClose} title={ticket ? 'Ticket de maintenance' : 'Déclarer une anomalie'}
      footer={canWrite ? <><Button variant="secondary" onClick={onClose}>Annuler</Button><Button onClick={() => void save()} busy={busy}>Enregistrer</Button></> : undefined}>
      <fieldset disabled={!canWrite} className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><ErrorBox message={error} /></div>
        <Field label="Suite">
          <select className="input" value={f.room_id} onChange={set('room_id')}>
            <option value="">— Zone commune —</option>
            {rooms.map((r) => <option key={r.id} value={r.id}>{roomLabel(r)}</option>)}
          </select>
        </Field>
        <Field label="Zone / équipement"><input className="input" placeholder="Ex. chaufferie, parc, cuisine" value={f.zone} onChange={set('zone')} /></Field>
        <div className="sm:col-span-2"><Field label="Problème *"><input className="input" value={f.title} onChange={set('title')} /></Field></div>
        <div className="sm:col-span-2"><Field label="Description"><textarea className="input" value={f.description} onChange={set('description')} /></Field></div>
        <Field label="Priorité">
          <select className="input" value={f.priority} onChange={set('priority')}>
            {Object.entries(PRIORITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Statut">
          <select className="input" value={f.status} onChange={set('status')}>
            {(Object.keys(TICKET_STATUS) as TStatus[]).map((s) => <option key={s} value={s}>{TICKET_STATUS[s]}</option>)}
          </select>
        </Field>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" checked={f.blocks_room} onChange={(e) => setF({ ...f, blocks_room: e.target.checked })} />
          Retirer la suite de la vente pendant l'intervention
        </label>
        {f.blocks_room && <>
          <Field label="Indisponible à partir du"><input className="input" type="date" value={f.block_from} onChange={set('block_from')} /></Field>
          <Field label="Revendable à partir du" hint="Date exclue du blocage"><input className="input" type="date" min={addDays(f.block_from, 1)} value={f.block_to} onChange={set('block_to')} /></Field>
        </>}
        <Field label="Date d'intervention"><input className="input" type="date" value={f.intervention_date} onChange={set('intervention_date')} /></Field>
        <Field label="Coût HT (€)"><input className="input" inputMode="decimal" value={f.cost_ht} onChange={set('cost_ht')} /></Field>
        {((ticket?.comments as { at: string; text: string }[] | null) ?? []).length > 0 && (
          <ul className="space-y-1 text-sm sm:col-span-2">
            {(ticket!.comments as { at: string; text: string }[]).map((c, i) => <li key={i}><span className="text-nuit/50">{fmtDate(c.at)}</span> — {c.text}</li>)}
          </ul>
        )}
        <div className="sm:col-span-2"><Field label="Ajouter un commentaire"><input className="input" value={f.comment} onChange={set('comment')} /></Field></div>
      </fieldset>
    </Modal>
  )
}
