import { useState } from 'react'
import { Printer } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { EVENT_STATUS, fmtDateTime } from '../lib/events'
import { Badge, Button, Empty, ErrorBox, Loading, PageHeader } from '../components/ui'

/** Fiches de fonction : accessibles aux équipes opérationnelles (version imprimable et mobile). */
export default function FunctionSheets() {
  const { can } = useAuth()
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const list = useData(async () => {
    const sheets = must(await supabase.from('event_function_sheets').select('event_id, version, generated_at, changes_summary, content').order('version', { ascending: false }))
    const latest = new Map<string, (typeof sheets)[number]>()
    for (const s of sheets) if (!latest.has(s.event_id)) latest.set(s.event_id, s)
    let events: { id: string; title: string; reference: string; start_at: string; status: keyof typeof EVENT_STATUS }[] = []
    if (can('events.read')) {
      events = must(await supabase.from('events').select('id, title, reference, start_at, status').gte('end_at', new Date().toISOString())
        .in('status', ['option', 'confirme', 'en_cours']).order('start_at'))
    } else {
      events = Array.from(latest.values()).map((s) => {
        const c = s.content as { titre?: string; reference?: string; debut?: string; statut?: string }
        return { id: s.event_id, title: c.titre ?? '', reference: c.reference ?? '', start_at: c.debut ?? '', status: (c.statut ?? 'confirme') as keyof typeof EVENT_STATUS }
      }).filter((e) => e.start_at >= new Date(Date.now() - 86_400_000).toISOString()).sort((a, b) => a.start_at.localeCompare(b.start_at))
    }
    return { events, latest }
  }, [])

  async function generate(id: string) {
    setBusy(id); setErr(null)
    const { error } = await supabase.rpc('generate_function_sheet', { p_event: id })
    setBusy(null)
    if (error) setErr(humanError(error)); else void list.reload()
  }

  return (
    <>
      <PageHeader title="Fiches de fonction" subtitle="Événements à venir · chaque modification du dossier crée une nouvelle version" />
      <ErrorBox message={err ?? list.error} />
      {list.loading && !list.data ? <Loading /> : (
        <ul className="space-y-2">
          {list.data?.events.map((e) => {
            const s = list.data!.latest.get(e.id)
            return (
              <li key={e.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <div className="font-serif text-lg font-semibold">{e.title}</div>
                  <div className="text-sm text-nuit/65">{fmtDateTime(e.start_at)} · {e.reference} <Badge className={EVENT_STATUS[e.status]?.cls ?? ''}>{EVENT_STATUS[e.status]?.label ?? e.status}</Badge></div>
                  <div className="text-xs text-nuit/55">{s ? `Version ${s.version} du ${fmtDateTime(s.generated_at)}` : 'Aucune fiche générée'}</div>
                </div>
                <div className="flex gap-2">
                  {can('events.read') && <Button variant="secondary" busy={busy === e.id} onClick={() => void generate(e.id)}>{s ? 'Mettre à jour' : 'Générer'}</Button>}
                  {s && <a href={`/imprimer/fiche/${e.id}`} target="_blank" rel="noreferrer"><Button><Printer size={15} /> Ouvrir / imprimer</Button></a>}
                </div>
              </li>
            )
          })}
          {list.data?.events.length === 0 && <li><Empty>Aucun événement confirmé à venir.</Empty></li>}
        </ul>
      )}
    </>
  )
}
