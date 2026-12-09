import { useState } from 'react'
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Moon } from 'lucide-react'
import { supabase, type Enums } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { addDays, fmtDayLong, todayISO } from '../lib/format'
import { HK_CHOICES, HK_STATUS } from '../lib/labels'
import { fmtDateTime } from '../lib/events'
import { Button, ErrorBox, Field, Loading, Modal, PageHeader } from '../components/ui'

type TaskStatus = Enums<'task_status'>
type HkStatus = Enums<'hk_status'>
type LogRow = { changed_at: string; from_status: HkStatus | null; to_status: HkStatus; source: string; note: string | null; who: string | null }
const SOURCE: Record<string, string> = { manuel: 'manuel', tache: 'tâche ménage', maintenance: 'maintenance', automatique: 'automatique' }

const NEXT: Partial<Record<TaskStatus, { to: TaskStatus; label: string }>> = {
  a_faire: { to: 'en_cours', label: 'Commencer' },
  en_cours: { to: 'fait', label: 'Terminé' },
  fait: { to: 'controle', label: 'Contrôler : prête' },
}

const DEFAULT_CHECKLIST = ['Lit refait, draps changés', 'Salle de bain nettoyée et désinfectée', 'Linge de toilette et peignoirs', 'Produits d\'accueil', 'Sols aspirés et lavés', 'Poussière et miroirs', 'Poubelles vidées', 'Aération et température']

/** Écran mobile du ménage : aucune donnée client n'est chargée (fonction housekeeping_board). */
export default function Housekeeping() {
  const { can, establishment } = useAuth()
  const [day, setDay] = useState(todayISO())
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [issue, setIssue] = useState<{ roomId: string; label: string } | null>(null)
  const [issueText, setIssueText] = useState({ title: '', priority: 'normale', block: false })
  const [checklist, setChecklist] = useState<{ taskId: string | null; roomId: string; label: string; items: { label: string; done: boolean }[]; comment: string; status: HkStatus; initial: HkStatus; log: LogRow[] } | null>(null)

  const board = useData(async () => must(await supabase.rpc('housekeeping_board', { p_date: day })), [day],
    ['housekeeping_tasks', 'room_status', 'room_allocations'])

  async function act(key: string, p: PromiseLike<{ error: unknown }>) {
    setBusy(key); setError(null)
    const { error } = await p
    setBusy(null)
    if (error) setError(humanError(error)); else void board.reload()
  }

  async function openChecklist(roomId: string, taskId: string | null, label: string, status: HkStatus) {
    let items = DEFAULT_CHECKLIST.map((l) => ({ label: l, done: false })); let comment = ''
    if (taskId) {
      const { data, error } = await supabase.from('housekeeping_tasks').select('checklist, comment').eq('id', taskId).single()
      if (error) { setError(humanError(error)); return }
      const raw = (data.checklist as { label: string; done: boolean }[] | null) ?? []
      if (raw.length) items = raw
      comment = data.comment ?? ''
    }
    const log = await supabase.rpc('room_status_log', { p_room: roomId, p_limit: 10 })
    setChecklist({ taskId, roomId, label, items, comment, status, initial: status, log: (log.data ?? []) as LogRow[] })
  }

  function setStatus(roomId: string, status: HkStatus) {
    void act(`st-${roomId}`, supabase.rpc('set_room_status', { p_room: roomId, p_status: status, p_date: day }))
  }

  async function saveChecklist() {
    if (!checklist) return
    setBusy('cl'); setError(null)
    if (checklist.taskId) {
      const r = await supabase.from('housekeeping_tasks').update({ checklist: checklist.items, comment: checklist.comment || null }).eq('id', checklist.taskId)
      if (r.error) { setBusy(null); setError(humanError(r.error)); return }
    }
    if (checklist.status !== checklist.initial) {
      const r = await supabase.rpc('set_room_status', { p_room: checklist.roomId, p_status: checklist.status, p_note: checklist.comment || undefined, p_date: day })
      if (r.error) { setBusy(null); setError(humanError(r.error)); return }
    }
    setBusy(null); setChecklist(null); void board.reload()
  }

  const rows = board.data ?? []
  const counts = rows.reduce<Record<string, number>>((acc, r) => { acc[r.hk_status] = (acc[r.hk_status] ?? 0) + 1; return acc }, {})
  const canWrite = can('housekeeping.write')
  const canStatus = canWrite || can('reservations.write')

  return (
    <>
      <PageHeader title="Ménage" subtitle={fmtDayLong(day)}
        actions={<>
          <Button variant="secondary" onClick={() => setDay(addDays(day, -1))}>Veille</Button>
          <Button variant="secondary" onClick={() => setDay(todayISO())}>Aujourd'hui</Button>
          <Button variant="secondary" onClick={() => setDay(addDays(day, 1))}>Lendemain</Button>
        </>} />
      <div className="mb-4 flex flex-wrap gap-2 text-xs">
        {Object.entries(HK_STATUS).map(([k, v]) => <span key={k} className={`rounded border px-2 py-1 ${v.cls}`}>{v.label} : {counts[k] ?? 0}</span>)}
      </div>
      <ErrorBox message={error ?? board.error} />
      {board.loading && !board.data ? <Loading /> : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => {
            const st = HK_STATUS[r.hk_status]
            const next = r.task_status ? NEXT[r.task_status] : undefined
            return (
              <div key={r.room_id} className={`card p-4 ${r.priority === 1 && r.task_status !== 'controle' ? 'ring-2 ring-amber-400' : ''}`}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-serif text-xl font-semibold">{r.room_name || r.room_number}</div>
                    {canStatus ? (
                      <select aria-label="Statut de la chambre" disabled={busy === `st-${r.room_id}`} className={`mt-1 rounded border px-2 py-1 text-xs font-medium ${st.cls}`}
                        value={r.hk_status} onChange={(e) => setStatus(r.room_id, e.target.value as HkStatus)}>
                        {[...new Set([...HK_CHOICES, r.hk_status])].map((k) => <option key={k} value={k} className="bg-white text-nuit">{HK_STATUS[k].label}</option>)}
                      </select>
                    ) : <span className={`mt-1 inline-block rounded border px-2 py-0.5 text-xs ${st.cls}`}>{st.label}</span>}
                    <div className="mt-1 text-xs text-nuit/55">{r.occupied ? 'Occupée' : 'Libre'}</div>
                  </div>
                  {r.priority === 1 && r.task_status !== 'controle' && <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Prioritaire</span>}
                </div>
                <ul className="mt-3 space-y-1 text-sm text-nuit/75">
                  {r.departure_today && <li className="flex items-center gap-1.5"><ArrowUpRight size={14} /> Départ aujourd'hui{r.etd ? ` vers ${r.etd.slice(0, 5)}` : ''}</li>}
                  {r.arrival_today && <li className="flex items-center gap-1.5 font-medium text-nuit"><ArrowDownRight size={14} /> Arrivée aujourd'hui{r.eta ? ` vers ${r.eta.slice(0, 5)}` : ''}</li>}
                  {r.stayover && <li className="flex items-center gap-1.5"><Moon size={14} /> Recouche (client en séjour)</li>}
                  {r.out_of_order && <li className="flex items-center gap-1.5 text-rose-700"><AlertTriangle size={14} /> Hors service (maintenance)</li>}
                </ul>
                {canStatus && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {canWrite && !r.task_id && !r.out_of_order && (
                      <Button variant="secondary" busy={busy === r.room_id}
                        onClick={() => void act(r.room_id, supabase.from('housekeeping_tasks').insert({ room_id: r.room_id, task_date: day, kind: r.stayover ? 'recouche' : 'controle', priority: r.arrival_today ? 1 : 2 }))}>
                        Créer une tâche
                      </Button>
                    )}
                    {canWrite && r.task_id && next && (
                      <Button className="flex-1 py-3 text-base" variant={next.to === 'controle' ? 'gold' : 'primary'} busy={busy === r.room_id}
                        onClick={() => void act(r.room_id, supabase.from('housekeeping_tasks').update({ status: next.to }).eq('id', r.task_id!))}>
                        {next.label}
                      </Button>
                    )}
                    <Button variant="secondary" onClick={() => void openChecklist(r.room_id, r.task_id, r.room_name || r.room_number, r.hk_status)}>{r.task_id ? 'Checklist' : 'Statut et historique'}</Button>
                    {can('maintenance.write') && (
                      <Button variant="ghost" onClick={() => { setIssue({ roomId: r.room_id, label: r.room_name || r.room_number }); setIssueText({ title: '', priority: 'normale', block: false }) }}>
                        Signaler un problème
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      <Modal open={!!checklist} title={`Checklist · ${checklist?.label ?? ''}`} onClose={() => setChecklist(null)}
        footer={<Button busy={busy === 'cl'} onClick={() => void saveChecklist()}>Enregistrer</Button>}>
        {checklist && (
          <div className="space-y-2">
            <Field label="Statut de la chambre">
              <select className="input" value={checklist.status} disabled={!canStatus} onChange={(e) => setChecklist({ ...checklist, status: e.target.value as HkStatus })}>
                {[...new Set([...HK_CHOICES, checklist.initial])].map((k) => <option key={k} value={k}>{HK_STATUS[k].label}</option>)}
              </select>
            </Field>
            {checklist.status === 'prete' && checklist.items.some((x) => !x.done) && checklist.taskId && <p className="text-xs text-amber-700">Des points de la checklist ne sont pas cochés.</p>}
            {checklist.items.map((it, i) => (
              <label key={it.label} className="flex items-center gap-3 rounded-md border border-beige-200 bg-white px-3 py-3 text-sm">
                <input type="checkbox" className="h-5 w-5" checked={it.done}
                  onChange={(e) => setChecklist({ ...checklist, items: checklist.items.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)) })} />
                {it.label}
              </label>
            ))}
            <Field label="Commentaire"><textarea className="input" value={checklist.comment} onChange={(e) => setChecklist({ ...checklist, comment: e.target.value })} /></Field>
            <div className="pt-2">
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-nuit/55">Historique du statut</div>
              {checklist.log.length === 0 ? <p className="text-xs text-nuit/55">Aucun changement enregistré.</p> : (
                <ul className="space-y-1 text-xs text-nuit/75">
                  {checklist.log.map((l, i) => <li key={i}>{fmtDateTime(l.changed_at)} · {l.from_status ? HK_STATUS[l.from_status].label : '—'} → <b>{HK_STATUS[l.to_status].label}</b> · {l.who ?? '—'} ({SOURCE[l.source] ?? l.source}){l.note ? ` · ${l.note}` : ''}</li>)}
                </ul>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!issue} title={`Signaler un problème · ${issue?.label ?? ''}`} onClose={() => setIssue(null)}
        footer={<Button busy={busy === 'issue'} disabled={!issueText.title.trim() || !establishment}
          onClick={() => issue && establishment && void act('issue', supabase.from('maintenance_tickets').insert({
            establishment_id: establishment.id, room_id: issue.roomId, title: issueText.title.trim(), priority: issueText.priority,
            blocks_room: issueText.block, block_from: issueText.block ? day : null, block_to: issueText.block ? addDays(day, 1) : null,
          })).then(() => setIssue(null))}>Envoyer à la maintenance</Button>}>
        <div className="space-y-3">
          <Field label="Description"><input className="input" placeholder="Ex. fuite sous le lavabo" value={issueText.title} onChange={(e) => setIssueText({ ...issueText, title: e.target.value })} /></Field>
          <Field label="Priorité">
            <select className="input" value={issueText.priority} onChange={(e) => setIssueText({ ...issueText, priority: e.target.value })}>
              <option value="basse">Basse</option><option value="normale">Normale</option><option value="haute">Haute</option><option value="urgente">Urgente</option>
            </select>
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={issueText.block} onChange={(e) => setIssueText({ ...issueText, block: e.target.checked })} />
            La chambre ne peut pas être louée ce soir
          </label>
        </div>
      </Modal>
    </>
  )
}
