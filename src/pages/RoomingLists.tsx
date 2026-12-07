import { useState } from 'react'
import { Download, Plus, Printer, Upload } from 'lucide-react'
import { supabase, type Enums, type Tables } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { fmtDate, fmtEur, todayISO } from '../lib/format'
import { downloadCsv } from '../lib/finance'
import { Badge, Button, Card, Empty, ErrorBox, Field, Loading, Modal, PageHeader } from '../components/ui'
import ReservationForm from '../components/ReservationForm'

type Group = Tables<'groups'>
type Row = {
  group_id: string; reservation_id: string; number: string; status: Enums<'reservation_status'>; reservation_room_id: string; room_id: string | null
  room_number: string | null; room_name: string | null; arrival_date: string; departure_date: string; adults: number; children: number
  occupant_name: string | null; nightly_rate_ttc: number; guest_id: string; first_name: string | null; last_name: string; special_requests: string | null
}
const STATUS: Record<Enums<'group_status'>, { label: string; cls: string }> = {
  tentative: { label: 'Option', cls: 'bg-amber-100 text-amber-900' },
  definitif: { label: 'Confirmé', cls: 'bg-emerald-100 text-emerald-900' },
  annule: { label: 'Annulé', cls: 'bg-rose-100 text-rose-900' },
  termine: { label: 'Terminé', cls: 'bg-beige-200 text-nuit' },
}

export default function RoomingLists() {
  const { can } = useAuth()
  const [past, setPast] = useState(false)
  const [edit, setEdit] = useState<Group | 'new' | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const d = useData(async () => {
    let q = supabase.from('groups').select('*').order('arrival_date', { ascending: !past })
    q = past ? q.lt('departure_date', todayISO()) : q.gte('departure_date', todayISO())
    const groups = must(await q) as Group[]
    const counts = groups.length ? must(await supabase.from('v_rooming_list').select('group_id, status').in('group_id', groups.map((g) => g.id))) as { group_id: string; status: string }[] : []
    return { groups, counts }
  }, [past], ['reservations'])

  return (
    <>
      <PageHeader title="Rooming lists" subtitle="Groupes (mariages, séminaires résidentiels) : suites bloquées et noms des occupants"
        actions={<>
          <select className="input w-auto" value={past ? 'past' : 'next'} onChange={(e) => setPast(e.target.value === 'past')}><option value="next">À venir</option><option value="past">Passés</option></select>
          {can('reservations.write') && <Button onClick={() => setEdit('new')}><Plus size={15} /> Nouveau groupe</Button>}
        </>} />
      <ErrorBox message={d.error} />
      {d.loading && !d.data ? <Loading /> : d.data?.groups.length === 0 ? <Empty>Aucun groupe {past ? 'passé' : 'à venir'}.</Empty> : (
        <ul className="space-y-2">
          {d.data?.groups.map((g) => {
            const named = d.data!.counts.filter((c) => c.group_id === g.id && c.status !== 'annulee').length
            const late = g.cutoff_date && g.cutoff_date < todayISO() && named < g.rooms_blocked && g.status !== 'annule'
            return (
              <li key={g.id} className="card flex cursor-pointer flex-wrap items-center justify-between gap-3 p-4 hover:border-or" onClick={() => setOpenId(g.id)}>
                <div>
                  <div className="font-serif text-lg font-semibold">{g.name} <span className="font-mono text-xs font-normal text-nuit/50">{g.code}</span></div>
                  <div className="text-sm text-nuit/65">Du {fmtDate(g.arrival_date)} au {fmtDate(g.departure_date)}{g.participants ? ` · ${g.participants} participants` : ''}</div>
                </div>
                <div className="flex items-center gap-3 text-sm">
                  <span className={late ? 'font-medium text-rose-700' : ''}>{named} / {g.rooms_blocked} suites nominatives{late ? ' · date limite dépassée' : g.cutoff_date ? ` · noms avant le ${fmtDate(g.cutoff_date)}` : ''}</span>
                  <Badge className={STATUS[g.status].cls}>{STATUS[g.status].label}</Badge>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <GroupEditor group={edit} onClose={() => setEdit(null)} onSaved={(id) => { setEdit(null); void d.reload(); setOpenId(id) }} />
      {openId && <GroupFile id={openId} onClose={() => { setOpenId(null); void d.reload() }} onEdit={(g) => setEdit(g)} />}
    </>
  )
}

function GroupEditor({ group, onClose, onSaved }: { group: Group | 'new' | null; onClose: () => void; onSaved: (id: string) => void }) {
  const { establishment } = useAuth()
  const g = group && group !== 'new' ? group : null
  const ref = useData(async () => {
    const [plans, events] = await Promise.all([
      supabase.from('rate_plans').select('id, name').eq('active', true).order('code'),
      supabase.from('events').select('id, reference, title').in('status', ['option', 'confirme', 'en_cours']).order('start_at'),
    ])
    return { plans: must(plans), events: must(events) }
  }, [group])
  const init = () => ({
    code: g?.code ?? `GRP-${todayISO().replace(/-/g, '').slice(2)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
    name: g?.name ?? '', arrival: g?.arrival_date ?? '', departure: g?.departure_date ?? '', rooms: String(g?.rooms_blocked ?? ''),
    participants: g?.participants?.toString() ?? '', rate: g?.negotiated_rate_ttc?.toString() ?? '', plan: g?.rate_plan_id ?? '',
    cutoff: g?.cutoff_date ?? '', status: g?.status ?? 'tentative', event: g?.event_id ?? '', notes: g?.notes ?? '',
  })
  const [f, setF] = useState(init)
  const [k, setK] = useState('')
  const key = group === null ? '' : g?.id ?? 'new'
  if (key !== k) { setK(key); if (group) setF(init()) }
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function save() {
    if (!establishment || !f.name.trim() || !f.arrival || !f.departure) { setErr('Nom et dates obligatoires.'); return }
    if (f.departure <= f.arrival) { setErr('Le départ doit suivre l\'arrivée.'); return }
    setBusy(true); setErr(null)
    const row = {
      code: f.code.trim(), name: f.name.trim(), arrival_date: f.arrival, departure_date: f.departure, rooms_blocked: Number(f.rooms) || 0,
      participants: f.participants ? Number(f.participants) : null, negotiated_rate_ttc: f.rate ? Number(f.rate.replace(',', '.')) : null,
      rate_plan_id: f.plan || null, cutoff_date: f.cutoff || null, status: f.status as Enums<'group_status'>, event_id: f.event || null, notes: f.notes || null,
    }
    const res = g ? await supabase.from('groups').update(row).eq('id', g.id).select('id').single()
      : await supabase.from('groups').insert({ ...row, establishment_id: establishment.id }).select('id').single()
    setBusy(false)
    if (res.error) setErr(humanError(res.error)); else onSaved(res.data.id)
  }

  return (
    <Modal open={!!group} onClose={onClose} wide title={g ? `Groupe ${g.name}` : 'Nouveau groupe'}
      footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button busy={busy} onClick={() => void save()}>Enregistrer</Button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-3"><ErrorBox message={err ?? ref.error} /></div>
        <div className="sm:col-span-2"><Field label="Nom du groupe *"><input className="input" placeholder="ex. Mariage Martin – Durand" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field></div>
        <Field label="Code"><input className="input font-mono" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
        <Field label="Arrivée *"><input className="input" type="date" value={f.arrival} onChange={(e) => setF({ ...f, arrival: e.target.value })} /></Field>
        <Field label="Départ *"><input className="input" type="date" value={f.departure} onChange={(e) => setF({ ...f, departure: e.target.value })} /></Field>
        <Field label="Statut"><select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Enums<'group_status'> })}>{Object.entries(STATUS).map(([k2, v]) => <option key={k2} value={k2}>{v.label}</option>)}</select></Field>
        <Field label="Suites bloquées"><input className="input" type="number" min={0} max={9} value={f.rooms} onChange={(e) => setF({ ...f, rooms: e.target.value })} /></Field>
        <Field label="Participants"><input className="input" type="number" min={0} value={f.participants} onChange={(e) => setF({ ...f, participants: e.target.value })} /></Field>
        <Field label="Noms attendus avant le" hint="Date de libération des suites non nominatives"><input className="input" type="date" value={f.cutoff} onChange={(e) => setF({ ...f, cutoff: e.target.value })} /></Field>
        <Field label="Plan tarifaire"><select className="input" value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })}><option value="">—</option>{ref.data?.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <Field label="Prix négocié TTC / nuit"><input className="input" inputMode="decimal" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} /></Field>
        <Field label="Dossier événement"><select className="input" value={f.event} onChange={(e) => setF({ ...f, event: e.target.value })}><option value="">Aucun</option>{ref.data?.events.map((e) => <option key={e.id} value={e.id}>{e.reference} · {e.title}</option>)}</select></Field>
        <div className="sm:col-span-3"><Field label="Notes"><textarea className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>
      </div>
    </Modal>
  )
}

function GroupFile({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (g: Group) => void }) {
  const { can, establishment } = useAuth()
  const write = can('reservations.write')
  const [resa, setResa] = useState<{ id?: string | null; occupant?: string } | null>(null)
  const [importing, setImporting] = useState(false)
  const [text, setText] = useState('')
  const [report, setReport] = useState<string[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const d = useData(async () => {
    const [g, rows, rooms, channels] = await Promise.all([
      supabase.from('groups').select('*').eq('id', id).single(),
      supabase.from('v_rooming_list').select('*').eq('group_id', id).order('room_number'),
      supabase.from('rooms').select('id, number, name, room_type_id').eq('active', true).order('sort_order'),
      supabase.from('reservation_channels').select('id, code').eq('code', 'direct').limit(1),
    ])
    return { group: must(g) as Group, rows: must(rows) as Row[], rooms: must(rooms), channel: (channels.data ?? [])[0]?.id as string | undefined }
  }, [id], ['reservations', 'room_allocations'])

  async function setOccupant(r: Row, value: string) {
    if ((r.occupant_name ?? '') === value.trim()) return
    const { error } = await supabase.from('reservation_rooms').update({ occupant_name: value.trim() || null }).eq('id', r.reservation_room_id)
    if (error) setErr(humanError(error)); else void d.reload()
  }

  // Import d'une liste de noms : une ligne = une suite (occupants ; suite facultative)
  async function importList() {
    const g = d.data?.group
    if (!g || !establishment || !d.data?.channel) return
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    if (!lines.length) return
    setBusy(true); setErr(null)
    const out: string[] = []
    for (const line of lines) {
      const [occ, roomTxt] = line.split(/[;\t]/).map((x) => x?.trim())
      const room = roomTxt ? d.data.rooms.find((r) => r.number === roomTxt || r.name?.toLowerCase() === roomTxt.toLowerCase()) : undefined
      if (roomTxt && !room) { out.push(`✗ ${occ} : suite « ${roomTxt} » inconnue`); continue }
      const typeId = room?.room_type_id ?? d.data.rooms[0]?.room_type_id
      const { error } = await supabase.rpc('save_reservation', { p: {
        id: '', establishment_id: establishment.id, guest_id: '', guest: { last_name: occ },
        channel_id: d.data.channel, status: g.status === 'definitif' ? 'confirmee' : 'option', arrival_date: g.arrival_date, departure_date: g.departure_date,
        adults: 2, children: 0, rate_plan_id: g.rate_plan_id ?? '', room_type_id: typeId, room_id: room?.id ?? '',
        nightly_rate_ttc: g.negotiated_rate_ttc ?? 0, group_id: g.id, occupant_name: occ, stay_purpose: 'evenement',
      } })
      out.push(error ? `✗ ${occ} : ${humanError(error)}` : `✓ ${occ}${room ? ` → ${room.name ?? room.number}` : ' (suite à attribuer)'}`)
    }
    setBusy(false); setReport(out); setText(''); void d.reload()
  }

  const g = d.data?.group
  const rows = d.data?.rows ?? []
  const active = rows.filter((r) => r.status !== 'annulee')
  function exportCsv() {
    downloadCsv(`rooming-${g?.code ?? 'groupe'}.csv`, [['Suite', 'Occupants', 'Réservation', 'Payeur', 'Arrivée', 'Départ', 'Adultes', 'Enfants', 'Prix / nuit TTC', 'Remarques'],
      ...active.map((r) => [r.room_name ?? r.room_number ?? 'à attribuer', r.occupant_name, r.number, [r.first_name, r.last_name].filter(Boolean).join(' '), r.arrival_date, r.departure_date, r.adults, r.children, r.nightly_rate_ttc, r.special_requests])])
  }

  return (
    <Modal open onClose={onClose} wide title={g ? `${g.name} · rooming list` : 'Rooming list'}
      footer={g && <>
        <Button variant="ghost" className="mr-auto" onClick={() => onEdit(g)}>Modifier le groupe</Button>
        <Button variant="secondary" onClick={exportCsv} disabled={!active.length}><Download size={15} /> CSV</Button>
        <a href={`/imprimer/rooming/${g.id}`} target="_blank" rel="noreferrer"><Button variant="secondary"><Printer size={15} /> Imprimer / PDF</Button></a>
        {write && <Button variant="secondary" onClick={() => { setImporting(true); setReport(null) }}><Upload size={15} /> Importer des noms</Button>}
        {write && <Button onClick={() => setResa({ id: null })}><Plus size={15} /> Ajouter une suite</Button>}
      </>}>
      {d.loading && !d.data ? <Loading /> : g && (
        <div className="space-y-4">
          <ErrorBox message={err ?? d.error} />
          <p className="text-sm text-nuit/70">Du {fmtDate(g.arrival_date)} au {fmtDate(g.departure_date)} · {active.length} / {g.rooms_blocked} suites nominatives
            {g.negotiated_rate_ttc ? ` · ${fmtEur(g.negotiated_rate_ttc)} / nuit négocié` : ''}{g.cutoff_date ? ` · noms attendus avant le ${fmtDate(g.cutoff_date)}` : ''}</p>
          {active.length === 0 ? <Empty>Aucune suite rattachée : ajoutez-les une par une ou importez la liste des noms.</Empty> : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Suite</th><th>Occupants (noms sur la rooming list)</th><th>Réservation</th><th>Séjour</th><th>Pers.</th></tr></thead>
              <tbody className="divide-y divide-beige-200">
                {active.map((r) => (
                  <tr key={r.reservation_room_id}>
                    <td className={`py-1.5 font-medium ${r.room_id ? '' : 'text-amber-800'}`}>{r.room_name ?? r.room_number ?? 'à attribuer'}</td>
                    <td><input key={r.occupant_name ?? ''} className="input py-1" disabled={!write} defaultValue={r.occupant_name ?? ''} placeholder={`${r.first_name ?? ''} ${r.last_name}`.trim()} onBlur={(e) => void setOccupant(r, e.target.value)} /></td>
                    <td><button className="underline" onClick={() => setResa({ id: r.reservation_id })}>{r.number}</button></td>
                    <td>{fmtDate(r.arrival_date)} → {fmtDate(r.departure_date)}</td>
                    <td>{r.adults + r.children}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {importing && (
            <Card title="Importer une liste de noms">
              <p className="mb-2 text-sm text-nuit/60">Une ligne par suite : <code>Occupants ; Suite</code> (la suite est facultative, numéro ou nom). Chaque ligne crée une réservation du groupe aux dates et au prix du groupe ; une suite déjà occupée est refusée.</p>
              <textarea className="input min-h-[120px] font-mono text-xs" placeholder={'M. et Mme Martin ; Rosa Bonheur\nFamille Durand\nClaire et Hugo Petit ; 3'} value={text} onChange={(e) => setText(e.target.value)} />
              <div className="mt-2 flex justify-end gap-2"><Button variant="secondary" onClick={() => setImporting(false)}>Fermer</Button><Button busy={busy} disabled={!text.trim()} onClick={() => void importList()}>Créer les réservations</Button></div>
              {report && <ul className="mt-2 space-y-0.5 text-sm">{report.map((l, i) => <li key={i} className={l.startsWith('✗') ? 'text-rose-700' : 'text-emerald-800'}>{l}</li>)}</ul>}
            </Card>
          )}
          {resa && <ReservationForm open reservationId={resa.id} preset={{ arrival: g.arrival_date, departure: g.departure_date, groupId: g.id }}
            onClose={() => setResa(null)} onSaved={() => { setResa(null); void d.reload() }} />}
        </div>
      )}
    </Modal>
  )
}
