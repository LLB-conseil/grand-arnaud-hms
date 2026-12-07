import { useState } from 'react'
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Moon } from 'lucide-react'
import { supabase, type Enums } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { addDays, fmtDayLong, todayISO } from '../lib/format'
import { HK_STATUS } from '../lib/labels'
import { Button, ErrorBox, Field, Loading, Modal, PageHeader } from '../components/ui'

type TaskStatus = Enums<'task_status'>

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
  const [checklist, setChecklist] = useState<{ taskId: string; label: string; items: { label: string; done: boolean }[]; comment: string } | null>(null)

  const board = useData(async () => must(await supabase.rpc('housekeeping_board', { p_date: day })), [day],
    ['housekeeping_tasks', 'room_status', 'room_allocations'])

  async function act(key: string, p: PromiseLike<{ error: unknown }>) {
    setBusy(key); setError(null)
    const { error } = await p
    setBusy(null)
    if (error) setError(humanError(error)); else void board.reload()
  }

  async function openChecklist(taskId: string, label: string) {
    const { data, error } = await supabase.from('housekeeping_tasks').select('checklist, comment').eq('id', taskId).single()
    if (error) { setError(humanError(error)); return }
    const raw = (data.checklist as { label: string; done: boolean }[] | null) ?? []
    setChecklist({ taskId, label, items: raw.length ? raw : DEFAULT_CHECKLIST.map((l) => ({ label: l, done: false })), comment: data.comment ?? '' })
  }

  const rows = board.data ?? []
  const counts = rows.reduce<Record<string, number>>((acc, r) => { acc[r.hk_status] = (acc[r.hk_status] ?? 0) + 1; return acc }, {})
  const canWrite = can('housekeeping.write')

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
                    <span className={`mt-1 inline-block rounded border px-2 py-0.5 text-xs ${st.cls}`}>{st.label}</span>
                  </div>
                  {r.priority === 1 && r.task_status !== 'controle' && <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Prioritaire</span>}
                </div>
                <ul className="mt-3 space-y-1 text-sm text-nuit/75">
                  {r.departure_today && <li className="flex items-center gap-1.5"><ArrowUpRight size={14} /> Départ aujourd'hui{r.etd ? ` vers ${r.etd.slice(0, 5)}` : ''}</li>}
                  {r.arrival_today && <li className="flex items-center gap-1.5 font-medium text-nuit"><ArrowDownRight size={14} /> Arrivée aujourd'hui{r.eta ? ` vers ${r.eta.slice(0, 5)}` : ''}</li>}
                  {r.stayover && <li className="flex items-center gap-1.5"><Moon size={14} /> Recouche (client en séjour)</li>}
                  {r.out_of_order && <li className="flex items-center gap-1.5 text-rose-700"><AlertTriangle size={14} /> Hors service (maintenance)</li>}
                </ul>
                {canWrite && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {!r.task_id && !r.out_of_order && (
                      <Button variant="secondary" busy={busy === r.room_id}
                        onClick={() => void act(r.room_id, supabase.from('housekeeping_tasks').insert({ room_id: r.room_id, task_date: day, kind: r.stayover ? 'recouche' : 'controle', priority: r.arrival_today ? 1 : 2 }))}>
                        Créer une tâche
                      </Button>
                    )}
                    {r.task_id && next && (
                      <Button className="flex-1 py-3 text-base" variant={next.to === 'controle' ? 'gold' : 'primary'} busy={busy === r.room_id}
                        onClick={() => void act(r.room_id, supabase.from('housekeeping_tasks').update({ status: next.to }).eq('id', r.task_id!))}>
                        {next.label}
                      </Button>
                    )}
                    {r.task_id && <Button variant="secondary" onClick={() => void openChecklist(r.task_id!, r.room_name || r.room_number)}>Checklist</Button>}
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
        footer={<Button busy={busy === 'cl'} onClick={() => checklist && void act('cl', supabase.from('housekeeping_tasks').update({ checklist: checklist.items, comment: checklist.comment || null }).eq('id', checklist.taskId)).then(() => setChecklist(null))}>Enregistrer</Button>}>
        {checklist && (
          <div className="space-y-2">
            {checklist.items.map((it, i) => (
              <label key={it.label} className="flex items-center gap-3 rounded-md border border-beige-200 bg-white px-3 py-3 text-sm">
                <input type="checkbox" className="h-5 w-5" checked={it.done}
                  onChange={(e) => setChecklist({ ...checklist, items: checklist.items.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)) })} />
                {it.label}
              </label>
            ))}
            <Field label="Commentaire"><textarea className="input" value={checklist.comment} onChange={(e) => setChecklist({ ...checklist, comment: e.target.value })} /></Field>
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
