import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Plus, Search } from 'lucide-react'
import { supabase, type Enums } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { fmtEur } from '../lib/format'
import { EVENT_STATUS, contactName, fmtDateTime, fromLocalInput } from '../lib/events'
import { Badge, Button, Empty, ErrorBox, Field, Loading, Modal, PageHeader } from '../components/ui'
import EventFile from '../components/EventFile'

type Activity = 'mariage' | 'seminaire'
type Scope = 'a_venir' | 'passes' | 'tous'

export default function Events({ activity }: { activity: Activity }) {
  const { can } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [scope, setScope] = useState<Scope>('a_venir')
  const [status, setStatus] = useState<Enums<'event_status'> | ''>('')
  const [q, setQ] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const activities = activity === 'mariage' ? ['mariage', 'evenement_prive'] : ['seminaire']

  useEffect(() => {
    const id = new URLSearchParams(location.search).get('dossier')
    if (id) setOpenId(id)
  }, [location.search])

  const list = useData(async () => {
    let query = supabase.from('events')
      .select('id, reference, title, status, start_at, guests_count, budget, seminar_format, event_types!inner(name, activity), contacts(first_name, last_name, partner_first_name, partner_last_name), companies(name)')
      .in('event_types.activity', activities).limit(300)
    const now = new Date().toISOString()
    if (scope === 'a_venir') query = query.gte('end_at', now).order('start_at')
    if (scope === 'passes') query = query.lt('end_at', now).order('start_at', { ascending: false })
    if (scope === 'tous') query = query.order('start_at', { ascending: false })
    if (status) query = query.eq('status', status)
    const t = q.trim().replace(/[%,()]/g, ' ')
    if (t) query = query.or(`title.ilike.%${t}%,reference.ilike.%${t}%`)
    return must(await query)
  }, [scope, status, q, activity], ['events'])

  const signedQuotes = useData(async () => {
    const ids = (list.data ?? []).map((e) => e.id)
    if (!ids.length || !can('quotes.read')) return new Map<string, number>()
    const { data } = await supabase.from('quotes').select('event_id, total_ttc').in('event_id', ids).eq('status', 'accepte')
    return new Map<string, number>((data ?? []).map((x) => [x.event_id as string, Number(x.total_ttc)] as [string, number]))
  }, [list.data])

  const close = () => { setOpenId(null); if (location.search) navigate(location.pathname, { replace: true }) }

  return (
    <>
      <PageHeader title={activity === 'mariage' ? 'Mariages et événements privés' : 'Séminaires et événements professionnels'}
        subtitle="Un dossier par événement : espaces, prestations, devis, paiements, planning et fiche de fonction"
        actions={can('events.write') && <Button onClick={() => setCreating(true)}><Plus size={16} /> Nouveau dossier</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex rounded-md border border-beige-400 bg-white p-0.5">
          {([['a_venir', 'À venir'], ['passes', 'Passés'], ['tous', 'Tous']] as [Scope, string][]).map(([k, l]) => (
            <button key={k} onClick={() => setScope(k)} className={`rounded px-3 py-1.5 text-sm ${scope === k ? 'bg-nuit text-ivoire' : 'hover:bg-casse'}`}>{l}</button>
          ))}
        </div>
        <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value as Enums<'event_status'> | '')}>
          <option value="">Tous les statuts</option>{(Object.keys(EVENT_STATUS) as Enums<'event_status'>[]).map((s) => <option key={s} value={s}>{EVENT_STATUS[s].label}</option>)}
        </select>
        <div className="relative min-w-[220px] flex-1">
          <Search size={15} className="absolute left-3 top-2.5 text-nuit/40" />
          <input className="input pl-9" placeholder="Titre ou référence EVT-…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <ErrorBox message={list.error} />
      {list.loading && !list.data ? <Loading /> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-beige-200 bg-ivoire text-left text-xs uppercase tracking-wide text-nuit/55">
              <tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Dossier</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Client</th><th className="px-3 py-2 text-right">Pers.</th><th className="px-3 py-2 text-right">Signé TTC</th><th className="px-3 py-2">Statut</th></tr>
            </thead>
            <tbody className="divide-y divide-beige-200">
              {list.data?.map((e) => (
                <tr key={e.id} className="cursor-pointer hover:bg-casse" onClick={() => setOpenId(e.id)}>
                  <td className="whitespace-nowrap px-3 py-2">{fmtDateTime(e.start_at)}</td>
                  <td className="px-3 py-2"><span className="font-medium">{e.title}</span><span className="block font-mono text-xs text-nuit/50">{e.reference}</span></td>
                  <td className="px-3 py-2">{e.event_types?.name}</td>
                  <td className="px-3 py-2">{e.companies?.name ?? contactName(e.contacts)}</td>
                  <td className="px-3 py-2 text-right">{e.guests_count ?? '—'}</td>
                  <td className="px-3 py-2 text-right">{signedQuotes.data?.has(e.id) ? fmtEur(signedQuotes.data.get(e.id) ?? 0) : '—'}</td>
                  <td className="px-3 py-2"><Badge className={EVENT_STATUS[e.status].cls}>{EVENT_STATUS[e.status].label}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data?.length === 0 && <Empty>Aucun dossier. Créez-en un, ou convertissez une demande depuis le CRM.</Empty>}
        </div>
      )}
      <NewEvent open={creating} activities={activities} onClose={() => setCreating(false)}
        onCreated={(id) => { setCreating(false); void list.reload(); setOpenId(id) }} />
      <EventFile eventId={openId} onClose={close} onChanged={() => void list.reload()} />
    </>
  )
}

function NewEvent({ open, activities, onClose, onCreated }: { open: boolean; activities: string[]; onClose: () => void; onCreated: (id: string) => void }) {
  const { establishment } = useAuth()
  const ref = useData(async () => {
    const [t, c] = await Promise.all([
      supabase.from('event_types').select('id, name, activity').in('activity', activities).order('name'),
      supabase.from('contacts').select('id, first_name, last_name, partner_first_name, partner_last_name, company_id').is('anonymized_at', null).order('last_name'),
    ])
    return { types: must(t), contacts: must(c) }
  }, [open])
  const [f, setF] = useState({ type: '', title: '', contact: '', last_name: '', first_name: '', partner: '', email: '', phone: '', start: '', end: '', guests: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })

  async function create() {
    if (!establishment) return
    if (!f.type || !f.title.trim() || !f.start || !f.end) { setError('Type, titre, début et fin sont obligatoires.'); return }
    setBusy(true); setError(null)
    let contactId = f.contact
    if (!contactId) {
      if (!f.last_name.trim()) { setBusy(false); setError('Choisissez un contact ou saisissez au moins son nom.'); return }
      const act = ref.data?.types.find((t) => t.id === f.type)?.activity
      const [pf, ...pl] = f.partner.trim().split(' ')
      const c = await supabase.from('contacts').insert({ establishment_id: establishment.id, category: act === 'seminaire' ? 'client_seminaire' : act === 'mariage' ? 'client_mariage' : 'particulier',
        last_name: f.last_name.trim(), first_name: f.first_name || null, partner_first_name: pf || null, partner_last_name: pl.join(' ') || null, email: f.email || null, phone: f.phone || null }).select('id').single()
      if (c.error) { setBusy(false); setError(humanError(c.error)); return }
      contactId = c.data.id
    }
    const ev = await supabase.from('events').insert({ establishment_id: establishment.id, event_type_id: f.type, contact_id: contactId, title: f.title.trim(), status: 'demande',
      start_at: fromLocalInput(f.start)!, end_at: fromLocalInput(f.end)!, guests_count: f.guests ? Number(f.guests) : null }).select('id').single()
    setBusy(false)
    if (ev.error) setError(humanError(ev.error)); else onCreated(ev.data.id)
  }

  return (
    <Modal open={open} onClose={onClose} title="Nouveau dossier"
      footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button busy={busy} onClick={() => void create()}>Créer le dossier</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><ErrorBox message={error ?? ref.error} /></div>
        <Field label="Type *"><select className="input" value={f.type} onChange={set('type')}><option value="">—</option>{ref.data?.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
        <Field label="Titre *"><input className="input" placeholder="Mariage Dupont" value={f.title} onChange={set('title')} /></Field>
        <Field label="Début *"><input className="input" type="datetime-local" value={f.start} onChange={set('start')} /></Field>
        <Field label="Fin *"><input className="input" type="datetime-local" value={f.end} onChange={set('end')} /></Field>
        <Field label="Participants"><input className="input" type="number" min={0} value={f.guests} onChange={set('guests')} /></Field>
        <Field label="Contact existant"><select className="input" value={f.contact} onChange={set('contact')}><option value="">— Nouveau contact —</option>{ref.data?.contacts.map((c) => <option key={c.id} value={c.id}>{contactName(c)}</option>)}</select></Field>
        {!f.contact && <>
          <Field label="Nom *"><input className="input" value={f.last_name} onChange={set('last_name')} /></Field>
          <Field label="Prénom"><input className="input" value={f.first_name} onChange={set('first_name')} /></Field>
          <Field label="Conjoint (prénom nom)"><input className="input" value={f.partner} onChange={set('partner')} /></Field>
          <Field label="Email"><input className="input" type="email" value={f.email} onChange={set('email')} /></Field>
          <Field label="Téléphone"><input className="input" value={f.phone} onChange={set('phone')} /></Field>
        </>}
      </div>
    </Modal>
  )
}
