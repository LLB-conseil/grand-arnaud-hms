import AiDraftReply from '../components/AiDraftReply'
import GdprActions from '../components/GdprActions'
import { useAiAvailable } from '../lib/ai'
import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Plus, Search, Sparkles } from 'lucide-react'
import { supabase, type Enums, type Tables } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { fmtDate, fmtEur, todayISO } from '../lib/format'
import { CONTACT_CATEGORY, PIPELINE, SUPPLIER_KIND, contactName } from '../lib/events'
import { Badge, Button, Empty, ErrorBox, Field, Loading, Modal, PageHeader } from '../components/ui'

type Tab = 'pipeline' | 'contacts' | 'prestataires'
type Stage = Enums<'pipeline_stage'>

export default function Crm() {
  const [tab, setTab] = useState<Tab>('pipeline')
  return (
    <>
      <PageHeader title="Demandes et contacts" subtitle="Prospects, clients, entreprises, agences et prestataires" />
      <div className="mb-5 flex w-fit rounded-md border border-beige-400 bg-white p-0.5">
        {([['pipeline', 'Pipeline'], ['contacts', 'Contacts'], ['prestataires', 'Prestataires']] as [Tab, string][]).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded px-3 py-1.5 text-sm ${tab === k ? 'bg-nuit text-ivoire' : 'hover:bg-casse'}`}>{l}</button>
        ))}
      </div>
      {tab === 'pipeline' && <Pipeline />}
      {tab === 'contacts' && <Contacts />}
      {tab === 'prestataires' && <Suppliers />}
    </>
  )
}

/* ------------------------------- Pipeline ------------------------------- */

type LeadRow = Tables<'leads'> & { contacts: Pick<Tables<'contacts'>, 'first_name' | 'last_name' | 'partner_first_name' | 'partner_last_name' | 'email' | 'phone'> | null; event_types: { name: string; activity: string } | null }

function Pipeline() {
  const { can } = useAuth()
  const [showClosed, setShowClosed] = useState(false)
  const [edit, setEdit] = useState<{ open: boolean; id?: string | null }>({ open: false })
  // Lien direct depuis l'accueil ou une alerte ; l'adresse est nettoyée pour ne pas rouvrir la fiche ensuite
  const [params, setParams] = useSearchParams()
  const asked = params.get('demande')
  useEffect(() => { if (asked) { setEdit({ open: true, id: asked }); setParams({}, { replace: true }) } }, [asked, setParams])
  const leads = useData(async () => must(await supabase.from('leads')
    .select('*, contacts(first_name, last_name, partner_first_name, partner_last_name, email, phone), event_types(name, activity)')
    .order('desired_date', { nullsFirst: false })) as LeadRow[], [], ['leads'])
  const today = todayISO()
  const stages = PIPELINE.filter((s) => showClosed || !['perdu', 'termine'].includes(s.key))

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        {can('crm.write') && <Button onClick={() => setEdit({ open: true, id: null })}><Plus size={16} /> Nouvelle demande</Button>}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Afficher perdus et terminés</label>
      </div>
      <ErrorBox message={leads.error} />
      {leads.loading && !leads.data ? <Loading /> : (
        <div className="flex gap-3 overflow-x-auto pb-4">
          {stages.map((s) => {
            const items = (leads.data ?? []).filter((l) => l.stage === s.key)
            const total = items.reduce((t, l) => t + Number(l.budget_estimate ?? 0), 0)
            return (
              <div key={s.key} className="w-64 shrink-0 rounded-lg bg-beige-200/50 p-2">
                <div className="mb-2 flex items-baseline justify-between px-1">
                  <span className="text-sm font-semibold">{s.label}</span>
                  <span className="text-xs text-nuit/55">{items.length}{total ? ` · ${fmtEur(total)}` : ''}</span>
                </div>
                <div className="space-y-2">
                  {items.map((l) => {
                    const late = l.next_action_at && l.next_action_at <= today
                    return (
                      <button key={l.id} onClick={() => setEdit({ open: true, id: l.id })} className="card w-full p-3 text-left text-sm transition hover:border-or">
                        <div className="font-medium">{l.title}</div>
                        <div className="text-xs text-nuit/60">{contactName(l.contacts)}</div>
                        <div className="mt-1 flex flex-wrap gap-1 text-xs text-nuit/60">
                          {l.event_types && <Badge className="bg-beige-200 text-nuit">{l.event_types.name}</Badge>}
                          {l.desired_date && <span>{fmtDate(l.desired_date)}</span>}
                          {l.guests_count && <span>· {l.guests_count} pers.</span>}
                        </div>
                        {l.next_action && <div className={`mt-1.5 text-xs ${late ? 'font-medium text-rose-700' : 'text-nuit/60'}`}>→ {l.next_action}{l.next_action_at ? ` (${fmtDate(l.next_action_at)})` : ''}</div>}
                      </button>
                    )
                  })}
                  {items.length === 0 && <p className="px-1 py-3 text-center text-xs text-nuit/40">—</p>}
                </div>
              </div>
            )
          })}
        </div>
      )}
      <LeadEditor open={edit.open} leadId={edit.id} onClose={() => setEdit({ open: false })} onSaved={() => { setEdit({ open: false }); void leads.reload() }} />
    </>
  )
}

function LeadEditor({ open, leadId, onClose, onSaved }: { open: boolean; leadId?: string | null; onClose: () => void; onSaved: () => void }) {
  const { establishment, can } = useAuth()
  const navigate = useNavigate()
  const ref = useData(async () => {
    const [types, contacts] = await Promise.all([
      supabase.from('event_types').select('*').order('name'),
      supabase.from('contacts').select('id, first_name, last_name, partner_first_name, partner_last_name, category, company_id').is('anonymized_at', null).order('last_name'),
    ])
    return { types: must(types), contacts: must(contacts) }
  }, [open])
  const blank = { title: '', stage: 'demande_recue' as Stage, contact_id: '', event_type_id: '', desired_date: '', desired_date_alt: '', guests_count: '', budget_estimate: '', needs: '', next_action: '', next_action_at: '', lost_reason: '' }
  const [f, setF] = useState(blank)
  const [nc, setNc] = useState({ first_name: '', last_name: '', partner_first_name: '', partner_last_name: '', email: '', phone: '', source: '' })
  const [inter, setInter] = useState<Tables<'interactions'>[]>([])
  const [note, setNote] = useState({ kind: 'appel', subject: '' })
  const [eventId, setEventId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ai = useAiAvailable()
  const [drafting, setDrafting] = useState<{ email: string | null } | null>(null)
  async function openDraft() {
    const { data } = f.contact_id ? await supabase.from('contacts').select('email').eq('id', f.contact_id).maybeSingle() : { data: null }
    setDrafting({ email: data?.email ?? null })
  }
  const [k, setK] = useState('')
  const key = `${open}-${leadId ?? 'new'}`
  if (key !== k) {
    setK(key)
    if (open) {
      setError(null); setF(blank); setNc({ first_name: '', last_name: '', partner_first_name: '', partner_last_name: '', email: '', phone: '', source: '' }); setInter([]); setEventId(null)
      if (leadId) void (async () => {
        const [l, i, ev] = await Promise.all([
          supabase.from('leads').select('*').eq('id', leadId).single(),
          supabase.from('interactions').select('*').eq('lead_id', leadId).order('occurred_at', { ascending: false }),
          supabase.from('events').select('id').eq('lead_id', leadId).limit(1).maybeSingle(),
        ])
        if (l.error) { setError(humanError(l.error)); return }
        const d = l.data
        setF({ title: d.title, stage: d.stage, contact_id: d.contact_id, event_type_id: d.event_type_id ?? '', desired_date: d.desired_date ?? '',
          desired_date_alt: d.desired_date_alt ?? '', guests_count: d.guests_count?.toString() ?? '', budget_estimate: d.budget_estimate?.toString() ?? '',
          needs: d.needs ?? '', next_action: d.next_action ?? '', next_action_at: d.next_action_at ?? '', lost_reason: d.lost_reason ?? '' })
        setInter(i.data ?? []); setEventId(ev.data?.id ?? null)
      })()
    }
  }
  const set = (n: keyof typeof blank) => (e: { target: { value: string } }) => setF({ ...f, [n]: e.target.value })
  const type = ref.data?.types.find((t) => t.id === f.event_type_id)

  async function save(): Promise<{ id: string; contactId: string } | null> {
    if (!establishment) return null
    if (!f.title.trim()) { setError('Donnez un titre à la demande (ex. « Mariage Dupont – juin 2027 »).'); return null }
    setBusy(true); setError(null)
    let contactId = f.contact_id
    if (!contactId) {
      if (!nc.last_name.trim()) { setBusy(false); setError('Choisissez un contact existant ou saisissez au moins le nom du nouveau contact.'); return null }
      const cat = type?.activity === 'mariage' ? 'prospect_mariage' : type?.activity === 'seminaire' ? 'prospect_seminaire' : 'particulier'
      const c = await supabase.from('contacts').insert({ establishment_id: establishment.id, category: cat, first_name: nc.first_name || null, last_name: nc.last_name.trim(),
        partner_first_name: nc.partner_first_name || null, partner_last_name: nc.partner_last_name || null, email: nc.email || null, phone: nc.phone || null, source: nc.source || null }).select('id').single()
      if (c.error) { setBusy(false); setError(humanError(c.error)); return null }
      contactId = c.data.id
    }
    const row = {
      title: f.title.trim(), stage: f.stage, contact_id: contactId, event_type_id: f.event_type_id || null,
      desired_date: f.desired_date || null, desired_date_alt: f.desired_date_alt || null,
      guests_count: f.guests_count ? Number(f.guests_count) : null, budget_estimate: f.budget_estimate ? Number(f.budget_estimate.replace(',', '.')) : null,
      needs: f.needs || null, next_action: f.next_action || null, next_action_at: f.next_action_at || null, lost_reason: f.stage === 'perdu' ? f.lost_reason || null : null,
    }
    const res = leadId
      ? await supabase.from('leads').update(row).eq('id', leadId).select('id').single()
      : await supabase.from('leads').insert({ ...row, establishment_id: establishment.id }).select('id').single()
    setBusy(false)
    if (res.error) { setError(humanError(res.error)); return null }
    setF({ ...f, contact_id: contactId })
    return { id: res.data.id, contactId }
  }

  async function createFile() {
    if (!establishment) return
    if (!f.event_type_id) { setError("Choisissez d'abord le type d'événement."); return }
    if (!f.desired_date) { setError("Indiquez la date souhaitée pour créer le dossier."); return }
    const saved = await save(); if (!saved) return
    setBusy(true)
    const start = new Date(`${f.desired_date}T15:00`), end = new Date(start.getTime() + (type?.activity === 'mariage' ? 13 : 3) * 3600_000)
    const ev = await supabase.from('events').insert({
      establishment_id: establishment.id, lead_id: saved.id, event_type_id: f.event_type_id, contact_id: saved.contactId,
      title: f.title.trim(), status: 'demande', start_at: start.toISOString(), end_at: end.toISOString(),
      guests_count: f.guests_count ? Number(f.guests_count) : null, budget: f.budget_estimate ? Number(f.budget_estimate.replace(',', '.')) : null, internal_notes: f.needs || null,
    }).select('id').single()
    setBusy(false)
    if (ev.error) { setError(humanError(ev.error)); return }
    navigate(`/${type?.activity === 'seminaire' ? 'seminaires' : 'mariages'}?dossier=${ev.data.id}`)
  }

  async function addInteraction() {
    if (!establishment || !leadId || !note.subject.trim()) return
    const { error } = await supabase.from('interactions').insert({ establishment_id: establishment.id, lead_id: leadId, contact_id: f.contact_id || null, kind: note.kind, subject: note.subject.trim() })
    if (error) { setError(humanError(error)); return }
    setNote({ ...note, subject: '' })
    setInter(must(await supabase.from('interactions').select('*').eq('lead_id', leadId).order('occurred_at', { ascending: false })))
  }

  const canWrite = can('crm.write')
  return (
    <Modal open={open} onClose={onClose} wide title={leadId ? 'Demande commerciale' : 'Nouvelle demande'}
      footer={canWrite ? <>
        {leadId && ai && <Button variant="ghost" className="mr-auto" onClick={() => void openDraft()}><Sparkles size={15} /> Rédiger une réponse (IA)</Button>}
        {eventId
          ? <Button variant="ghost" onClick={() => navigate(`/${type?.activity === 'seminaire' ? 'seminaires' : 'mariages'}?dossier=${eventId}`)}>Ouvrir le dossier</Button>
          : can('events.write') && <Button variant="gold" busy={busy} onClick={() => void createFile()}>Créer le dossier événement</Button>}
        <Button variant="secondary" onClick={onClose}>Fermer</Button>
        <Button busy={busy} onClick={() => void save().then((r) => r && onSaved())}>Enregistrer</Button>
      </> : undefined}>
      {ref.loading && !ref.data ? <Loading /> : (
        <fieldset disabled={!canWrite} className="space-y-4">
          <ErrorBox message={error ?? ref.error} />
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2"><Field label="Titre *"><input className="input" placeholder="Mariage Dupont – juin 2027" value={f.title} onChange={set('title')} /></Field></div>
            <Field label="Étape">
              <select className="input" value={f.stage} onChange={set('stage')}>{PIPELINE.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select>
            </Field>
            <Field label="Type d'événement">
              <select className="input" value={f.event_type_id} onChange={set('event_type_id')}>
                <option value="">—</option>{ref.data?.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Field>
            <Field label="Date souhaitée"><input className="input" type="date" value={f.desired_date} onChange={set('desired_date')} /></Field>
            <Field label="Date alternative"><input className="input" type="date" value={f.desired_date_alt} onChange={set('desired_date_alt')} /></Field>
            <Field label="Participants"><input className="input" type="number" min={0} value={f.guests_count} onChange={set('guests_count')} /></Field>
            <Field label="Budget estimé (€)"><input className="input" inputMode="decimal" value={f.budget_estimate} onChange={set('budget_estimate')} /></Field>
          </div>
          <section>
            <span className="label">Contact</span>
            <select className="input" value={f.contact_id} onChange={set('contact_id')}>
              <option value="">— Nouveau contact —</option>
              {ref.data?.contacts.map((c) => <option key={c.id} value={c.id}>{contactName(c)} · {CONTACT_CATEGORY[c.category]}</option>)}
            </select>
            {!f.contact_id && (
              <div className="mt-2 grid gap-2 sm:grid-cols-4">
                <input className="input" placeholder="Prénom" value={nc.first_name} onChange={(e) => setNc({ ...nc, first_name: e.target.value })} />
                <input className="input" placeholder="Nom *" value={nc.last_name} onChange={(e) => setNc({ ...nc, last_name: e.target.value })} />
                <input className="input" placeholder="Prénom du conjoint" value={nc.partner_first_name} onChange={(e) => setNc({ ...nc, partner_first_name: e.target.value })} />
                <input className="input" placeholder="Nom du conjoint" value={nc.partner_last_name} onChange={(e) => setNc({ ...nc, partner_last_name: e.target.value })} />
                <input className="input" type="email" placeholder="Email" value={nc.email} onChange={(e) => setNc({ ...nc, email: e.target.value })} />
                <input className="input" placeholder="Téléphone" value={nc.phone} onChange={(e) => setNc({ ...nc, phone: e.target.value })} />
                <input className="input sm:col-span-2" placeholder="Origine (site, salon, bouche-à-oreille…)" value={nc.source} onChange={(e) => setNc({ ...nc, source: e.target.value })} />
              </div>
            )}
          </section>
          <Field label="Besoins exprimés"><textarea className="input min-h-[70px]" value={f.needs} onChange={set('needs')} /></Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2"><Field label="Prochaine action"><input className="input" placeholder="Rappeler pour fixer la visite" value={f.next_action} onChange={set('next_action')} /></Field></div>
            <Field label="Pour le"><input className="input" type="date" value={f.next_action_at} onChange={set('next_action_at')} /></Field>
          </div>
          {f.stage === 'perdu' && <Field label="Raison de la perte"><input className="input" value={f.lost_reason} onChange={set('lost_reason')} /></Field>}
          {leadId && (
            <section className="border-t border-beige-200 pt-3">
              <h3 className="mb-2 text-lg font-semibold">Historique des échanges</h3>
              <div className="mb-2 flex gap-2">
                <select className="input w-36" value={note.kind} onChange={(e) => setNote({ ...note, kind: e.target.value })}>
                  {['appel', 'email', 'visite', 'rendez_vous', 'note'].map((x) => <option key={x} value={x}>{x.replace('_', ' ')}</option>)}
                </select>
                <input className="input" placeholder="Résumé de l'échange" value={note.subject} onChange={(e) => setNote({ ...note, subject: e.target.value })} />
                <Button variant="secondary" onClick={() => void addInteraction()} disabled={!note.subject.trim()}>Ajouter</Button>
              </div>
              <ul className="space-y-1 text-sm">
                {inter.map((i) => <li key={i.id}><span className="text-nuit/50">{fmtDate(i.occurred_at)} · {i.kind}</span> — {i.subject}</li>)}
                {inter.length === 0 && <li className="text-nuit/50">Aucun échange enregistré.</li>}
              </ul>
            </section>
          )}
        </fieldset>
      )}
      {leadId && drafting && <AiDraftReply open onClose={() => setDrafting(null)} leadId={leadId} contactId={f.contact_id || null} email={drafting.email}
        onLogged={() => void supabase.from('interactions').select('*').eq('lead_id', leadId).order('occurred_at', { ascending: false }).then(({ data }) => setInter(data ?? []))} />}
    </Modal>
  )
}

/* ------------------------------- Contacts ------------------------------- */

function Contacts() {
  const { can, establishment } = useAuth()
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [edit, setEdit] = useState<{ open: boolean; c?: Tables<'contacts'> }>({ open: false })
  const list = useData(async () => {
    let query = supabase.from('contacts').select('*, companies(name)').is('anonymized_at', null).order('last_name').limit(300)
    if (cat) query = query.eq('category', cat as Enums<'contact_category'>)
    const t = q.trim().replace(/[%,()]/g, ' ')
    if (t) query = query.or(`last_name.ilike.%${t}%,first_name.ilike.%${t}%,email.ilike.%${t}%,phone.ilike.%${t}%,partner_last_name.ilike.%${t}%`)
    return must(await query)
  }, [q, cat], ['contacts'])

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {can('crm.write') && <Button onClick={() => setEdit({ open: true })}><Plus size={16} /> Nouveau contact</Button>}
        <select className="input w-auto" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">Toutes catégories</option>{Object.entries(CONTACT_CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <div className="relative min-w-[240px] flex-1">
          <Search size={15} className="absolute left-3 top-2.5 text-nuit/40" />
          <input className="input pl-9" placeholder="Nom, email, téléphone" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <ErrorBox message={list.error} />
      {list.loading && !list.data ? <Loading /> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-beige-200 bg-ivoire text-left text-xs uppercase tracking-wide text-nuit/55">
              <tr><th className="px-3 py-2">Nom</th><th className="px-3 py-2">Catégorie</th><th className="px-3 py-2">Société</th><th className="px-3 py-2">Email</th><th className="px-3 py-2">Téléphone</th><th className="px-3 py-2">Origine</th></tr>
            </thead>
            <tbody className="divide-y divide-beige-200">
              {list.data?.map((c) => (
                <tr key={c.id} className="cursor-pointer hover:bg-casse" onClick={() => setEdit({ open: true, c })}>
                  <td className="px-3 py-2 font-medium">{contactName(c)}</td>
                  <td className="px-3 py-2">{CONTACT_CATEGORY[c.category]}</td>
                  <td className="px-3 py-2">{c.companies?.name ?? '—'}</td>
                  <td className="px-3 py-2">{c.email ?? '—'}</td>
                  <td className="px-3 py-2">{c.phone ?? '—'}</td>
                  <td className="px-3 py-2">{c.source ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data?.length === 0 && <Empty>Aucun contact.</Empty>}
        </div>
      )}
      {establishment && <ContactEditor open={edit.open} contact={edit.c} establishmentId={establishment.id} canWrite={can('crm.write')}
        onClose={() => setEdit({ open: false })} onSaved={() => { setEdit({ open: false }); void list.reload() }} />}
    </>
  )
}

function ContactEditor({ open, contact, establishmentId, canWrite, onClose, onSaved }:
  { open: boolean; contact?: Tables<'contacts'>; establishmentId: string; canWrite: boolean; onClose: () => void; onSaved: () => void }) {
  const companies = useData(async () => must(await supabase.from('companies').select('id, name').order('name')), [open])
  const init = () => ({
    category: (contact?.category ?? 'prospect_mariage') as Enums<'contact_category'>, first_name: contact?.first_name ?? '', last_name: contact?.last_name ?? '',
    partner_first_name: contact?.partner_first_name ?? '', partner_last_name: contact?.partner_last_name ?? '', job_title: contact?.job_title ?? '',
    email: contact?.email ?? '', phone: contact?.phone ?? '', address_line: contact?.address_line ?? '', postal_code: contact?.postal_code ?? '',
    city: contact?.city ?? '', source: contact?.source ?? '', company_id: contact?.company_id ?? '', new_company: '', marketing_consent: contact?.marketing_consent ?? false, processing_restricted: !!contact?.processing_restricted,
  })
  const [f, setF] = useState(init)
  const [k, setK] = useState('')
  const key = `${open}-${contact?.id ?? 'new'}`
  if (key !== k) { setK(key); if (open) setF(init()) }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (n: keyof ReturnType<typeof init>) => (e: { target: { value: string } }) => setF({ ...f, [n]: e.target.value })

  async function save() {
    if (!f.last_name.trim()) { setError('Le nom est obligatoire.'); return }
    setBusy(true); setError(null)
    let companyId = f.company_id || null
    if (!companyId && f.new_company.trim()) {
      const c = await supabase.from('companies').insert({ establishment_id: establishmentId, name: f.new_company.trim(), kind: f.category === 'agence' ? 'agence' : 'entreprise' }).select('id').single()
      if (c.error) { setBusy(false); setError(humanError(c.error)); return }
      companyId = c.data.id
    }
    const row = {
      category: f.category, first_name: f.first_name || null, last_name: f.last_name.trim(), partner_first_name: f.partner_first_name || null,
      partner_last_name: f.partner_last_name || null, job_title: f.job_title || null, email: f.email || null, phone: f.phone || null,
      address_line: f.address_line || null, postal_code: f.postal_code || null, city: f.city || null, source: f.source || null,
      company_id: companyId, marketing_consent: f.marketing_consent, processing_restricted: f.processing_restricted,
    }
    const res = contact ? await supabase.from('contacts').update(row).eq('id', contact.id) : await supabase.from('contacts').insert({ ...row, establishment_id: establishmentId })
    setBusy(false)
    if (res.error) setError(humanError(res.error)); else onSaved()
  }

  return (
    <Modal open={open} onClose={onClose} wide title={contact ? contactName(contact) : 'Nouveau contact'}
      footer={<>{contact && <GdprActions kind="contact" id={contact.id} name={contactName(contact)} anonymized={!!contact.anonymized_at} onError={setError} onDone={onSaved} />}
        {canWrite ? <><Button variant="secondary" onClick={onClose}>Annuler</Button><Button busy={busy} onClick={() => void save()}>Enregistrer</Button></> : <Button variant="secondary" onClick={onClose}>Fermer</Button>}</>}>
      <fieldset disabled={!canWrite} className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-3"><ErrorBox message={error ?? companies.error} /></div>
        <Field label="Catégorie">
          <select className="input" value={f.category} onChange={set('category')}>{Object.entries(CONTACT_CATEGORY).map(([k2, v]) => <option key={k2} value={k2}>{v}</option>)}</select>
        </Field>
        <Field label="Prénom"><input className="input" value={f.first_name} onChange={set('first_name')} /></Field>
        <Field label="Nom *"><input className="input" value={f.last_name} onChange={set('last_name')} /></Field>
        <Field label="Prénom du conjoint (mariage)"><input className="input" value={f.partner_first_name} onChange={set('partner_first_name')} /></Field>
        <Field label="Nom du conjoint"><input className="input" value={f.partner_last_name} onChange={set('partner_last_name')} /></Field>
        <Field label="Fonction"><input className="input" value={f.job_title} onChange={set('job_title')} /></Field>
        <Field label="Email"><input className="input" type="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="Téléphone"><input className="input" value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Origine du contact"><input className="input" value={f.source} onChange={set('source')} /></Field>
        <Field label="Société">
          <select className="input" value={f.company_id} onChange={set('company_id')}>
            <option value="">— Aucune / nouvelle —</option>{companies.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        {!f.company_id && <Field label="Nouvelle société"><input className="input" value={f.new_company} onChange={set('new_company')} /></Field>}
        <div className="sm:col-span-3 grid gap-3 sm:grid-cols-3">
          <Field label="Adresse"><input className="input" value={f.address_line} onChange={set('address_line')} /></Field>
          <Field label="Code postal"><input className="input" value={f.postal_code} onChange={set('postal_code')} /></Field>
          <Field label="Ville"><input className="input" value={f.city} onChange={set('city')} /></Field>
        </div>
        <label className="flex items-center gap-2 text-sm sm:col-span-3">
          <input type="checkbox" checked={f.marketing_consent} onChange={(e) => setF({ ...f, marketing_consent: e.target.checked })} /> Accepte de recevoir des communications commerciales
        </label>
        <label className="flex items-center gap-2 text-sm sm:col-span-3">
          <input type="checkbox" checked={f.processing_restricted} onChange={(e) => setF({ ...f, processing_restricted: e.target.checked, marketing_consent: e.target.checked ? false : f.marketing_consent })} /> Traitement limité à la demande de la personne (RGPD)
        </label>
      </fieldset>
    </Modal>
  )
}

/* ----------------------------- Prestataires ----------------------------- */

function Suppliers() {
  const { can, establishment } = useAuth()
  const canWrite = can('events.write') || can('finance.write')
  const list = useData(async () => must(await supabase.from('suppliers').select('*').order('name')), [], ['suppliers'])
  const [edit, setEdit] = useState<{ open: boolean; s?: Tables<'suppliers'> }>({ open: false })
  const init = () => ({ name: edit.s?.name ?? '', kind: edit.s?.kind ?? 'traiteur', contact_name: edit.s?.contact_name ?? '', email: edit.s?.email ?? '', phone: edit.s?.phone ?? '',
    siret: edit.s?.siret ?? '', city: edit.s?.city ?? '', rates_notes: edit.s?.rates_notes ?? '', notes: edit.s?.notes ?? '', active: edit.s?.active ?? true })
  const [f, setF] = useState(init)
  const [k, setK] = useState('')
  const key = `${edit.open}-${edit.s?.id ?? 'new'}`
  if (key !== k) { setK(key); if (edit.open) setF(init()) }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (n: keyof ReturnType<typeof init>) => (e: { target: { value: string } }) => setF({ ...f, [n]: e.target.value })

  async function save() {
    if (!establishment || !f.name.trim()) { setError('Le nom est obligatoire.'); return }
    setBusy(true); setError(null)
    const row = { ...f, name: f.name.trim(), contact_name: f.contact_name || null, email: f.email || null, phone: f.phone || null, siret: f.siret || null, city: f.city || null, rates_notes: f.rates_notes || null, notes: f.notes || null }
    const res = edit.s ? await supabase.from('suppliers').update(row).eq('id', edit.s.id) : await supabase.from('suppliers').insert({ ...row, establishment_id: establishment.id })
    setBusy(false)
    if (res.error) setError(humanError(res.error)); else { setEdit({ open: false }); void list.reload() }
  }

  return (
    <>
      {canWrite && <div className="mb-3"><Button onClick={() => setEdit({ open: true })}><Plus size={16} /> Nouveau prestataire</Button></div>}
      <ErrorBox message={list.error} />
      {list.loading && !list.data ? <Loading /> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-beige-200 bg-ivoire text-left text-xs uppercase tracking-wide text-nuit/55">
              <tr><th className="px-3 py-2">Nom</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Contact</th><th className="px-3 py-2">Téléphone</th><th className="px-3 py-2">Tarifs</th></tr>
            </thead>
            <tbody className="divide-y divide-beige-200">
              {list.data?.map((s) => (
                <tr key={s.id} className="cursor-pointer hover:bg-casse" onClick={() => setEdit({ open: true, s })}>
                  <td className="px-3 py-2 font-medium">{s.name}{!s.active && <span className="ml-2 text-xs text-nuit/40">(inactif)</span>}</td>
                  <td className="px-3 py-2">{SUPPLIER_KIND[s.kind] ?? s.kind}</td>
                  <td className="px-3 py-2">{[s.contact_name, s.email].filter(Boolean).join(' · ') || '—'}</td>
                  <td className="px-3 py-2">{s.phone ?? '—'}</td>
                  <td className="px-3 py-2 text-nuit/70">{s.rates_notes ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data?.length === 0 && <Empty>Aucun prestataire enregistré.</Empty>}
        </div>
      )}
      <Modal open={edit.open} onClose={() => setEdit({ open: false })} title={edit.s ? edit.s.name : 'Nouveau prestataire'}
        footer={canWrite ? <><Button variant="secondary" onClick={() => setEdit({ open: false })}>Annuler</Button><Button busy={busy} onClick={() => void save()}>Enregistrer</Button></> : undefined}>
        <fieldset disabled={!canWrite} className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><ErrorBox message={error} /></div>
          <Field label="Nom *"><input className="input" value={f.name} onChange={set('name')} /></Field>
          <Field label="Type"><select className="input" value={f.kind} onChange={set('kind')}>{Object.entries(SUPPLIER_KIND).map(([k2, v]) => <option key={k2} value={k2}>{v}</option>)}</select></Field>
          <Field label="Interlocuteur"><input className="input" value={f.contact_name} onChange={set('contact_name')} /></Field>
          <Field label="Téléphone"><input className="input" value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Email"><input className="input" type="email" value={f.email} onChange={set('email')} /></Field>
          <Field label="SIRET"><input className="input" value={f.siret} onChange={set('siret')} /></Field>
          <Field label="Ville"><input className="input" value={f.city} onChange={set('city')} /></Field>
          <div className="sm:col-span-2"><Field label="Tarifs pratiqués"><textarea className="input" value={f.rates_notes} onChange={set('rates_notes')} /></Field></div>
          <div className="sm:col-span-2"><Field label="Notes"><textarea className="input" value={f.notes} onChange={set('notes')} /></Field></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Actif</label>
        </fieldset>
      </Modal>
    </>
  )
}
