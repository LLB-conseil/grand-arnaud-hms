import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { addDays, daysBetween, fmtDayShort, fmtMonth, isWeekend, parseISO, todayISO } from '../lib/format'
import { EVENT_STATUS, SPACE_USAGE, fmtDateTime } from '../lib/events'
import { Button, ErrorBox, Field, Loading, Modal, PageHeader } from '../components/ui'
import EventFile, { parseTsRange, tsRange } from '../components/EventFile'

const SPANS: [number, string][] = [[7, 'Semaine'], [31, 'Mois'], [92, 'Trimestre'], [365, 'Année']]

export default function SpacesPlanning() {
  const { can } = useAuth()
  const [start, setStart] = useState(addDays(todayISO(), -1))
  const [span, setSpan] = useState(31)
  const [openId, setOpenId] = useState<string | null>(null)
  const [closing, setClosing] = useState(false)
  const end = addDays(start, span)
  const days = useMemo(() => daysBetween(start, span), [start, span])
  const colW = span <= 7 ? 110 : span <= 31 ? 42 : span <= 92 ? 18 : 6

  const d = useData(async () => {
    const [spaces, bookings] = await Promise.all([
      supabase.from('event_spaces').select('id, name, capacities').eq('active', true).order('sort_order'),
      supabase.from('event_space_bookings').select('id, space_id, usage, slot, layout, firm, notes, events(id, title, status, reference)')
        .overlaps('slot', tsRange(`${start}T00:00`, `${end}T00:00`)),
    ])
    return { spaces: must(spaces), bookings: must(bookings) }
  }, [start, end], ['event_space_bookings', 'events'])

  const t0 = parseISO(start).getTime()
  const pos = (dt: Date) => ((dt.getTime() - t0) / 86_400_000) * colW
  const today = todayISO()

  return (
    <>
      <PageHeader title="Planning des salles et espaces" subtitle={`${fmtMonth(start)} · installations et démontages inclus · conflits bloqués par la base`}
        actions={<>
          <div className="flex items-center rounded-md border border-beige-400 bg-white">
            <button className="p-2 hover:bg-casse" aria-label="Précédent" onClick={() => setStart(addDays(start, -Math.max(7, Math.round(span / 2))))}><ChevronLeft size={16} /></button>
            <button className="px-2 text-sm hover:bg-casse" onClick={() => setStart(addDays(today, -1))}>Aujourd'hui</button>
            <button className="p-2 hover:bg-casse" aria-label="Suivant" onClick={() => setStart(addDays(start, Math.max(7, Math.round(span / 2))))}><ChevronRight size={16} /></button>
          </div>
          <select className="input w-auto" value={span} onChange={(e) => setSpan(Number(e.target.value))}>{SPANS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          {can('events.write') && <Button variant="secondary" onClick={() => setClosing(true)}><Plus size={15} /> Fermeture / indisponibilité</Button>}
        </>} />
      <ErrorBox message={d.error} />
      {d.loading && !d.data ? <Loading /> : d.data && d.data.spaces.length === 0 ? (
        <div className="card p-6 text-sm">Aucun espace paramétré. Ajoutez vos salles et espaces dans <b>Paramètres › Espaces</b> (nom, surface, capacités par configuration).</div>
      ) : (
        <div className="card overflow-x-auto">
          <div style={{ minWidth: 170 + colW * span }}>
            <div className="sticky top-0 z-10 flex border-b border-beige-200 bg-ivoire text-xs">
              <div className="w-[170px] shrink-0 px-3 py-2 font-medium text-nuit/60">Espace</div>
              {days.map((dd) => (
                <div key={dd} style={{ width: colW }} className={`shrink-0 overflow-hidden border-l border-beige-200 py-2 text-center ${dd === today ? 'bg-or/20 font-semibold' : isWeekend(dd) ? 'bg-beige-200/60' : ''}`}>
                  {colW >= 40 ? fmtDayShort(dd) : colW >= 18 && parseISO(dd).getDate() % 7 === 1 ? parseISO(dd).getDate() : ''}
                </div>
              ))}
            </div>
            {d.data?.spaces.map((sp) => (
              <div key={sp.id} className="relative flex border-b border-beige-200 last:border-0" style={{ height: 56 }}>
                <div className="flex w-[170px] shrink-0 items-center px-3 text-sm font-medium">{sp.name}</div>
                {days.map((dd) => <div key={dd} style={{ width: colW }} className={`shrink-0 border-l border-beige-200 ${dd === today ? 'bg-or/10' : isWeekend(dd) ? 'bg-beige-200/40' : ''}`} />)}
                {d.data!.bookings.filter((b) => b.space_id === sp.id).map((b) => {
                  const [a, z] = parseTsRange(b.slot)
                  if (!a || !z) return null
                  const left = Math.max(0, pos(a)), right = Math.min(span * colW, pos(z))
                  if (right <= 0 || left >= span * colW) return null
                  const ev = b.events
                  const cls = !ev ? 'bg-[repeating-linear-gradient(45deg,#fecdd3,#fecdd3_6px,#fff1f2_6px,#fff1f2_12px)] border-rose-400 text-rose-900'
                    : b.usage === 'installation' || b.usage === 'demontage' ? 'bg-beige-400 border-beige-600 text-nuit' : EVENT_STATUS[ev.status].bar
                  const label = ev ? `${ev.title}${b.usage !== 'evenement' ? ` · ${SPACE_USAGE[b.usage]}` : ''}` : `${SPACE_USAGE[b.usage]}${b.notes ? ` – ${b.notes}` : ''}`
                  return (
                    <button key={b.id} title={`${label}\n${fmtDateTime(a.toISOString())} → ${fmtDateTime(z.toISOString())}${b.firm ? '' : '\n(demande : espace non bloqué)'}`}
                      onClick={() => ev && setOpenId(ev.id)}
                      className={`absolute top-2 z-[1] flex h-10 items-center overflow-hidden rounded border px-1.5 text-left text-xs font-medium shadow-sm ${cls} ${b.firm ? '' : 'opacity-60'}`}
                      style={{ left: 170 + left, width: Math.max(4, right - left - 2) }}>
                      <span className="truncate">{label}</span>
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-3 text-xs">
        {(['option', 'confirme', 'en_cours'] as const).map((s) => <span key={s} className="flex items-center gap-1.5"><span className={`h-3 w-5 rounded border ${EVENT_STATUS[s].bar}`} />{EVENT_STATUS[s].label}</span>)}
        <span className="flex items-center gap-1.5"><span className="h-3 w-5 rounded border border-beige-600 bg-beige-400" />Installation / démontage</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-5 rounded border border-rose-400 bg-rose-200" />Fermeture / indisponibilité</span>
        <span className="text-nuit/50">Transparent : demande non confirmée (n'occupe pas l'espace).</span>
      </div>
      <Closure open={closing} spaces={d.data?.spaces ?? []} onClose={() => setClosing(false)} onSaved={() => { setClosing(false); void d.reload() }} />
      <EventFile eventId={openId} onClose={() => setOpenId(null)} onChanged={() => void d.reload()} />
    </>
  )
}

function Closure({ open, spaces, onClose, onSaved }: { open: boolean; spaces: { id: string; name: string }[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ space: '', usage: 'fermeture', from: '', to: '', notes: '' })
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function save() {
    if (!f.space || !f.from || !f.to) { setErr('Espace, début et fin obligatoires.'); return }
    setBusy(true); setErr(null)
    const { error } = await supabase.from('event_space_bookings').insert({ space_id: f.space, usage: f.usage, slot: tsRange(f.from, f.to), notes: f.notes || null, firm: true })
    setBusy(false)
    if (error) setErr(humanError(error)); else onSaved()
  }
  return (
    <Modal open={open} onClose={onClose} title="Fermeture ou indisponibilité d'un espace"
      footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button busy={busy} onClick={() => void save()}>Bloquer l'espace</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><ErrorBox message={err} /></div>
        <Field label="Espace"><select className="input" value={f.space} onChange={(e) => setF({ ...f, space: e.target.value })}><option value="">—</option>{spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="Motif"><select className="input" value={f.usage} onChange={(e) => setF({ ...f, usage: e.target.value })}><option value="fermeture">Fermeture</option><option value="indisponibilite">Indisponibilité technique</option><option value="visite">Visite</option></select></Field>
        <Field label="Du"><input className="input" type="datetime-local" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="Au"><input className="input" type="datetime-local" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        <div className="sm:col-span-2"><Field label="Précision"><input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>
      </div>
    </Modal>
  )
}
