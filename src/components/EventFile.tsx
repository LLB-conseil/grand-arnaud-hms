import { useEffect, useState } from 'react'
import { Printer, Trash2 } from 'lucide-react'
import { NATURE_LABEL } from '../lib/finance'
import { supabase, type Enums, type Tables, type Views } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { fmtDate, fmtEur, todayISO } from '../lib/format'
import {
  EVENT_STATUS, INVOICE_KIND, LAYOUTS, QUOTE_STATUS, SEMINAR_FORMAT, SPACE_USAGE, SUPPLIER_KIND,
  contactName, fmtDateTime, fromLocalInput, toLocalInput,
} from '../lib/events'
import { Badge, Button, Empty, ErrorBox, Field, Loading, Modal } from './ui'
import QuoteEditor from './QuoteEditor'

type Tab = 'general' | 'espaces' | 'prestations' | 'devis' | 'marge' | 'taches' | 'prestataires' | 'fiche'
type EStatus = Enums<'event_status'>

/** Extrait les deux bornes d'une plage tstzrange renvoyée par PostgREST. */
export function parseTsRange(r: unknown): [Date | null, Date | null] {
  const m = String(r).match(/"?([0-9]{4}-[0-9]{2}-[0-9]{2}[ T][0-9:.]+(?:[+-][0-9]{2}(?::?[0-9]{2})?|Z)?)"?,"?([0-9]{4}-[0-9]{2}-[0-9]{2}[ T][0-9:.]+(?:[+-][0-9]{2}(?::?[0-9]{2})?|Z)?)"?/)
  const norm = (s: string) => new Date(s.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'))
  return m ? [norm(m[1]), norm(m[2])] : [null, null]
}
export const tsRange = (a: string, b: string) => `[${new Date(a).toISOString()},${new Date(b).toISOString()})`

export default function EventFile({ eventId, onClose, onChanged }: { eventId: string | null; onClose: () => void; onChanged: () => void }) {
  const { can } = useAuth()
  const [tab, setTab] = useState<Tab>('general')
  const [quoteId, setQuoteId] = useState<string | null>(null)
  useEffect(() => { setTab('general') }, [eventId])

  const ev = useData(async () => {
    if (!eventId) return null
    return must(await supabase.from('events').select('*, event_types(name, activity), contacts(*), companies(name)').eq('id', eventId).single())
  }, [eventId], ['events'])
  const e = ev.data
  const refresh = () => { void ev.reload(); onChanged() }

  const tabs: [Tab, string][] = [
    ['general', 'Dossier'], ['espaces', 'Espaces'], ['prestations', 'Prestations'], ['devis', 'Devis et paiements'], ['marge', 'Rentabilité'],
    ['taches', 'Planning et checklist'], ['prestataires', 'Prestataires'], ['fiche', 'Fiche de fonction'],
  ]
  return (
    <>
      <Modal open={!!eventId} onClose={onClose} wide title={e ? `${e.reference} · ${e.title}` : 'Dossier'}>
        {!e ? (ev.error ? <ErrorBox message={ev.error} /> : <Loading />) : (
          <>
            <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
              <Badge className={EVENT_STATUS[e.status].cls}>{EVENT_STATUS[e.status].label}</Badge>
              <span className="text-nuit/70">{e.event_types?.name} · {contactName(e.contacts)}{e.companies?.name ? ` · ${e.companies.name}` : ''}</span>
              <span className="text-nuit/70">· {fmtDateTime(e.start_at)}</span>
            </div>
            <div className="-mx-1 mb-4 flex gap-1 overflow-x-auto border-b border-beige-200 pb-1">
              {tabs.map(([k, l]) => (
                <button key={k} onClick={() => setTab(k)} className={`whitespace-nowrap rounded-t px-3 py-1.5 text-sm ${tab === k ? 'bg-nuit text-ivoire' : 'hover:bg-beige-200'}`}>{l}</button>
              ))}
            </div>
            {tab === 'general' && <GeneralTab e={e} canWrite={can('events.write')} onSaved={refresh} />}
            {tab === 'espaces' && <SpacesTab e={e} canWrite={can('events.write')} />}
            {tab === 'prestations' && <ServicesTab e={e} canWrite={can('events.write')} />}
            {tab === 'devis' && <MoneyTab e={e} onOpenQuote={setQuoteId} onChanged={refresh} />}
            {tab === 'marge' && <MarginTab e={e} canWrite={can('events.write') || can('finance.write')} />}
            {tab === 'taches' && <TasksTab e={e} canWrite={can('events.write')} />}
            {tab === 'prestataires' && <SuppliersTab e={e} canWrite={can('events.write')} />}
            {tab === 'fiche' && <SheetTab e={e} />}
          </>
        )}
      </Modal>
      <QuoteEditor quoteId={quoteId} onClose={() => setQuoteId(null)} onChanged={refresh} onOpenQuote={setQuoteId} />
    </>
  )
}

type Ev = Tables<'events'> & { event_types: { name: string; activity: string } | null; contacts: Tables<'contacts'> | null; companies: { name: string } | null }

/* -------------------------------- Dossier -------------------------------- */
function GeneralTab({ e, canWrite, onSaved }: { e: Ev; canWrite: boolean; onSaved: () => void }) {
  const init = () => ({
    title: e.title, status: e.status as EStatus, start_at: toLocalInput(e.start_at), end_at: toLocalInput(e.end_at),
    setup_start_at: toLocalInput(e.setup_start_at), teardown_end_at: toLocalInput(e.teardown_end_at),
    guests_count: e.guests_count?.toString() ?? '', beds_needed: e.beds_needed?.toString() ?? '', seminar_format: e.seminar_format ?? '',
    days_count: e.days_count?.toString() ?? '', budget: e.budget?.toString() ?? '', option_expires_at: e.option_expires_at ?? '',
    day_of_info: e.day_of_info ?? '', internal_notes: e.internal_notes ?? '',
    restauration: String((e.details as Record<string, unknown> | null)?.restauration ?? ''), materiel: String((e.details as Record<string, unknown> | null)?.materiel ?? ''),
    activites: String((e.details as Record<string, unknown> | null)?.activites ?? ''),
  })
  const [f, setF] = useState(init)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const set = (k: keyof ReturnType<typeof init>) => (x: { target: { value: string } }) => setF({ ...f, [k]: x.target.value })
  const isSem = e.event_types?.activity === 'seminaire'

  async function save() {
    if (!f.title.trim() || !f.start_at || !f.end_at) { setMsg({ ok: false, t: 'Titre, début et fin sont obligatoires.' }); return }
    setBusy(true); setMsg(null)
    const { error } = await supabase.from('events').update({
      title: f.title.trim(), status: f.status, start_at: fromLocalInput(f.start_at)!, end_at: fromLocalInput(f.end_at)!,
      setup_start_at: fromLocalInput(f.setup_start_at), teardown_end_at: fromLocalInput(f.teardown_end_at),
      guests_count: f.guests_count ? Number(f.guests_count) : null, beds_needed: f.beds_needed ? Number(f.beds_needed) : null,
      seminar_format: isSem && f.seminar_format ? f.seminar_format : null, days_count: f.days_count ? Number(f.days_count) : null,
      budget: f.budget ? Number(f.budget.replace(',', '.')) : null, option_expires_at: f.status === 'option' ? f.option_expires_at || null : null,
      day_of_info: f.day_of_info || null, internal_notes: f.internal_notes || null,
      details: { ...((e.details as Record<string, unknown> | null) ?? {}), restauration: f.restauration || null, materiel: f.materiel || null, activites: f.activites || null },
    }).eq('id', e.id)
    setBusy(false)
    if (error) setMsg({ ok: false, t: humanError(error) }); else { setMsg({ ok: true, t: 'Dossier enregistré.' }); onSaved() }
  }

  return (
    <fieldset disabled={!canWrite} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-2"><Field label="Titre"><input className="input" value={f.title} onChange={set('title')} /></Field></div>
        <Field label="Statut" hint="Option ou confirmé : les espaces réservés sont bloqués">
          <select className="input" value={f.status} onChange={set('status')}>{(Object.keys(EVENT_STATUS) as EStatus[]).map((s) => <option key={s} value={s}>{EVENT_STATUS[s].label}</option>)}</select>
        </Field>
        {f.status === 'option' && <Field label="Option valable jusqu'au"><input className="input" type="date" value={f.option_expires_at} onChange={set('option_expires_at')} /></Field>}
        <Field label="Installation à partir de"><input className="input" type="datetime-local" value={f.setup_start_at} onChange={set('setup_start_at')} /></Field>
        <Field label="Début de l'événement *"><input className="input" type="datetime-local" value={f.start_at} onChange={set('start_at')} /></Field>
        <Field label="Fin de l'événement *"><input className="input" type="datetime-local" value={f.end_at} onChange={set('end_at')} /></Field>
        <Field label="Démontage terminé le"><input className="input" type="datetime-local" value={f.teardown_end_at} onChange={set('teardown_end_at')} /></Field>
        <Field label={isSem ? 'Participants' : 'Invités'}><input className="input" type="number" min={0} value={f.guests_count} onChange={set('guests_count')} /></Field>
        <Field label="Couchages nécessaires"><input className="input" type="number" min={0} value={f.beds_needed} onChange={set('beds_needed')} /></Field>
        {isSem && <Field label="Format"><select className="input" value={f.seminar_format} onChange={set('seminar_format')}><option value="">—</option>{Object.entries(SEMINAR_FORMAT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>}
        {isSem && <Field label="Nombre de journées"><input className="input" type="number" min={0} value={f.days_count} onChange={set('days_count')} /></Field>}
        <Field label="Budget client (€)"><input className="input" inputMode="decimal" value={f.budget} onChange={set('budget')} /></Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Restauration / pauses / boissons"><textarea className="input min-h-[70px]" value={f.restauration} onChange={set('restauration')} /></Field>
        <Field label="Matériel / configuration"><textarea className="input min-h-[70px]" value={f.materiel} onChange={set('materiel')} /></Field>
        <Field label="Activités"><textarea className="input min-h-[70px]" value={f.activites} onChange={set('activites')} /></Field>
        <div className="sm:col-span-2"><Field label="Consignes et infos utiles jour J (fiche de fonction)"><textarea className="input min-h-[70px]" value={f.day_of_info} onChange={set('day_of_info')} /></Field></div>
        <Field label="Notes internes"><textarea className="input min-h-[70px]" value={f.internal_notes} onChange={set('internal_notes')} /></Field>
      </div>
      {e.contacts && (
        <div className="rounded-md bg-white p-3 text-sm">
          <span className="label">Contact</span>
          {contactName(e.contacts)} · {[e.contacts.email, e.contacts.phone].filter(Boolean).join(' · ') || 'coordonnées non renseignées'}
        </div>
      )}
      {canWrite && <div className="flex items-center gap-3"><Button busy={busy} onClick={() => void save()}>Enregistrer le dossier</Button>
        {msg && <span className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.t}</span>}</div>}
    </fieldset>
  )
}

/* -------------------------------- Espaces -------------------------------- */
function SpacesTab({ e, canWrite }: { e: Ev; canWrite: boolean }) {
  const d = useData(async () => {
    const [b, s] = await Promise.all([
      supabase.from('event_space_bookings').select('*, event_spaces(name)').eq('event_id', e.id),
      supabase.from('event_spaces').select('id, name, capacities').eq('active', true).order('sort_order'),
    ])
    return { bookings: must(b), spaces: must(s) }
  }, [e.id], ['event_space_bookings'])
  const [f, setF] = useState({ space_id: '', usage: 'evenement', from: toLocalInput(e.setup_start_at ?? e.start_at), to: toLocalInput(e.teardown_end_at ?? e.end_at), layout: '', attendees: e.guests_count?.toString() ?? '' })
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function addBooking() {
    if (!f.space_id || !f.from || !f.to) { setErr('Choisissez un espace et un créneau.'); return }
    setBusy(true); setErr(null)
    const { error } = await supabase.from('event_space_bookings').insert({ event_id: e.id, space_id: f.space_id, usage: f.usage, slot: tsRange(f.from, f.to), layout: f.layout || null, attendees: f.attendees ? Number(f.attendees) : null })
    setBusy(false)
    if (error) setErr(humanError(error)); else void d.reload()
  }
  async function remove(id: string) {
    const { error } = await supabase.from('event_space_bookings').delete().eq('id', id)
    if (error) setErr(humanError(error)); else void d.reload()
  }

  return (
    <div className="space-y-4">
      <ErrorBox message={err ?? d.error} />
      <p className="text-sm text-nuit/60">Un espace réservé est bloqué dans le planning des salles dès que le dossier passe en option ou confirmé. Incluez les temps d'installation et de démontage.</p>
      {d.loading && !d.data ? <Loading /> : (
        <ul className="divide-y divide-beige-200 rounded-md border border-beige-200 bg-white text-sm">
          {d.data?.bookings.map((b) => {
            const [a, z] = parseTsRange(b.slot)
            return (
              <li key={b.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <span><span className="font-medium">{b.event_spaces?.name}</span> · {SPACE_USAGE[b.usage] ?? b.usage}{b.layout ? ` · ${b.layout}` : ''}{b.attendees ? ` · ${b.attendees} pers.` : ''}
                  <span className="block text-xs text-nuit/60">{a && fmtDateTime(a.toISOString())} → {z && fmtDateTime(z.toISOString())} {b.firm ? '· bloqué' : '· non bloqué (demande)'}</span></span>
                {canWrite && <button aria-label="Retirer" className="rounded p-1 text-rose-700 hover:bg-rose-50" onClick={() => void remove(b.id)}><Trash2 size={14} /></button>}
              </li>
            )
          })}
          {d.data?.bookings.length === 0 && <li><Empty>Aucun espace réservé.</Empty></li>}
        </ul>
      )}
      {canWrite && (
        <div className="grid gap-2 rounded-md border border-dashed border-beige-400 p-3 sm:grid-cols-3">
          <select className="input" value={f.space_id} onChange={(x) => setF({ ...f, space_id: x.target.value })}>
            <option value="">Espace…</option>{d.data?.spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select className="input" value={f.usage} onChange={(x) => setF({ ...f, usage: x.target.value })}>{['evenement', 'installation', 'demontage', 'visite'].map((u) => <option key={u} value={u}>{SPACE_USAGE[u]}</option>)}</select>
          <select className="input" value={f.layout} onChange={(x) => setF({ ...f, layout: x.target.value })}><option value="">Configuration…</option>{LAYOUTS.map((l) => <option key={l}>{l}</option>)}</select>
          <Field label="Du"><input className="input" type="datetime-local" value={f.from} onChange={(x) => setF({ ...f, from: x.target.value })} /></Field>
          <Field label="Au"><input className="input" type="datetime-local" value={f.to} onChange={(x) => setF({ ...f, to: x.target.value })} /></Field>
          <Field label="Personnes"><input className="input" type="number" min={0} value={f.attendees} onChange={(x) => setF({ ...f, attendees: x.target.value })} /></Field>
          <Button className="sm:col-span-3" variant="secondary" busy={busy} onClick={() => void addBooking()}>Réserver l'espace</Button>
          {d.data?.spaces.length === 0 && <p className="text-xs text-amber-700 sm:col-span-3">Aucun espace paramétré : ajoutez vos salles dans Paramètres › Espaces.</p>}
        </div>
      )}
    </div>
  )
}

/* ------------------------------ Prestations ------------------------------ */
function ServicesTab({ e, canWrite }: { e: Ev; canWrite: boolean }) {
  const priceList = e.event_types?.activity === 'mariage' ? 'mariage' : e.event_types?.activity === 'seminaire' ? 'seminaire' : 'standard'
  const d = useData(async () => {
    const [s, c] = await Promise.all([
      supabase.from('event_services').select('*').eq('event_id', e.id).order('service_date', { nullsFirst: true }).order('sort_order'),
      supabase.from('catalog_items').select('id, name, unit, vat_rate, catalog_categories(name)').eq('active', true).order('name'),
    ])
    return { services: must(s), catalog: must(c) }
  }, [e.id])
  const [f, setF] = useState({ item: '', label: '', qty: e.guests_count?.toString() ?? '1', price: '', vat: '20', nature: '', date: e.start_at.slice(0, 10), time: '', notes: '' })
  const [err, setErr] = useState<string | null>(null)

  async function pick(id: string) {
    const it = d.data?.catalog.find((c) => c.id === id)
    if (!it) { setF({ ...f, item: '' }); return }
    const { data } = await supabase.rpc('catalog_price', { p_item: id, p_price_list_code: priceList, p_date: todayISO() })
    setF({ ...f, item: id, label: it.name, vat: String(it.vat_rate), price: data != null ? String(data) : '' })
  }
  async function addService() {
    if (!f.label.trim() || f.price === '') { setErr('Libellé et prix HT obligatoires.'); return }
    if (!f.item && !f.nature) { setErr('Choisissez le type de prestation : il range le montant dans la bonne activité du budget.'); return }
    setErr(null)
    const { error } = await supabase.from('event_services').insert({
      event_id: e.id, item_id: f.item || null, nature: f.item ? null : (f.nature as Enums<'revenue_nature'>), label: f.label.trim(), quantity: Number(f.qty.replace(',', '.')) || 0,
      unit_price_ht: Number(f.price.replace(',', '.')) || 0, vat_rate: Number(f.vat.replace(',', '.')) || 0,
      service_date: f.date || null, service_time: f.time || null, notes: f.notes || null, sort_order: (d.data?.services.length ?? 0) + 1,
    })
    if (error) setErr(humanError(error)); else { setF({ ...f, item: '', nature: '', label: '', price: '', notes: '' }); void d.reload() }
  }
  async function remove(id: string) {
    const { error } = await supabase.from('event_services').delete().eq('id', id)
    if (error) setErr(humanError(error)); else void d.reload()
  }
  const totalHt = (d.data?.services ?? []).reduce((t, s) => t + Number(s.quantity) * Number(s.unit_price_ht), 0)
  const totalTtc = (d.data?.services ?? []).reduce((t, s) => t + Number(s.quantity) * Number(s.unit_price_ht) * (1 + Number(s.vat_rate) / 100), 0)

  return (
    <div className="space-y-4">
      <ErrorBox message={err ?? d.error} />
      <p className="text-sm text-nuit/60">Les prestations commandées alimentent le devis (onglet Devis et paiements) et la fiche de fonction. Grille appliquée : <b>{priceList}</b>.</p>
      {d.loading && !d.data ? <Loading /> : (
        <div className="overflow-x-auto rounded-md border border-beige-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-ivoire text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="px-2 py-2">Date</th><th className="px-2 py-2">Prestation</th><th className="px-2 py-2 text-right">Qté</th><th className="px-2 py-2 text-right">PU HT</th><th className="px-2 py-2 text-right">TVA</th><th className="px-2 py-2 text-right">Total HT</th><th /></tr></thead>
            <tbody className="divide-y divide-beige-200">
              {d.data?.services.map((s) => (
                <tr key={s.id}>
                  <td className="px-2 py-1.5">{s.service_date ? fmtDate(s.service_date) : '—'}{s.service_time ? ` ${s.service_time.slice(0, 5)}` : ''}</td>
                  <td className="px-2 py-1.5">{s.label}{s.notes && <span className="block text-xs text-nuit/55">{s.notes}</span>}</td>
                  <td className="px-2 py-1.5 text-right">{Number(s.quantity)}</td>
                  <td className="px-2 py-1.5 text-right">{fmtEur(s.unit_price_ht)}</td>
                  <td className="px-2 py-1.5 text-right">{Number(s.vat_rate)} %</td>
                  <td className="px-2 py-1.5 text-right">{fmtEur(Number(s.quantity) * Number(s.unit_price_ht))}</td>
                  <td className="px-1">{canWrite && <button aria-label="Supprimer" className="rounded p-1 text-rose-700 hover:bg-rose-50" onClick={() => void remove(s.id)}><Trash2 size={14} /></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {d.data?.services.length === 0 ? <Empty>Aucune prestation.</Empty> : (
            <div className="border-t border-beige-200 px-3 py-2 text-right text-sm">Total : <b>{fmtEur(totalHt)} HT</b> · {fmtEur(totalTtc)} TTC</div>
          )}
        </div>
      )}
      {canWrite && (
        <div className="grid gap-2 rounded-md border border-dashed border-beige-400 p-3 sm:grid-cols-6">
          <select className="input sm:col-span-2" value={f.item} onChange={(x) => void pick(x.target.value)}>
            <option value="">— Catalogue ou ligne libre —</option>
            {d.data?.catalog.map((c) => <option key={c.id} value={c.id}>{c.catalog_categories?.name} · {c.name}</option>)}
          </select>
          <input className="input sm:col-span-2" placeholder="Libellé *" value={f.label} onChange={(x) => setF({ ...f, label: x.target.value })} />
          <input className="input" placeholder="Qté" value={f.qty} onChange={(x) => setF({ ...f, qty: x.target.value })} />
          <input className="input" placeholder="PU HT *" value={f.price} onChange={(x) => setF({ ...f, price: x.target.value })} />
          <input className="input" placeholder="TVA %" value={f.vat} onChange={(x) => setF({ ...f, vat: x.target.value })} />
          <input className="input" type="date" value={f.date} onChange={(x) => setF({ ...f, date: x.target.value })} />
          <input className="input" type="time" value={f.time} onChange={(x) => setF({ ...f, time: x.target.value })} />
          {!f.item && <select className="input" aria-label="Type de prestation" value={f.nature} onChange={(x) => setF({ ...f, nature: x.target.value })}><option value="">Type *</option>{Object.entries(NATURE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
          <input className={`input ${f.item ? 'sm:col-span-2' : ''}`} placeholder="Précisions (menu, allergies…)" value={f.notes} onChange={(x) => setF({ ...f, notes: x.target.value })} />
          <Button variant="secondary" onClick={() => void addService()}>Ajouter</Button>
          {f.item && f.price === '' && <p className="text-xs text-amber-700 sm:col-span-6">Pas de prix au catalogue pour la grille « {priceList} » : saisissez-le.</p>}
        </div>
      )}
    </div>
  )
}

/* -------------------------- Devis et paiements -------------------------- */
function MoneyTab({ e, onOpenQuote, onChanged }: { e: Ev; onOpenQuote: (id: string) => void; onChanged: () => void }) {
  const { can, establishment } = useAuth()
  const d = useData(async () => {
    const [q, bal, sch, inv, pay, pm, tpl] = await Promise.all([
      supabase.from('quotes').select('id, number, version, status, total_ht, total_ttc, sent_at, accepted_at, created_at').eq('event_id', e.id).order('version', { ascending: false }),
      can('billing.read') || can('quotes.read') ? supabase.from('v_event_balance').select('*').eq('event_id', e.id).maybeSingle() : Promise.resolve({ data: null, error: null }),
      supabase.from('payment_schedules').select('*').eq('event_id', e.id).order('due_date'),
      can('billing.read') ? supabase.from('invoices').select('id, kind, status, number, issue_date, total_ttc').eq('event_id', e.id).order('created_at') : Promise.resolve({ data: [], error: null }),
      can('billing.read') ? supabase.from('payments').select('*, payment_methods(name)').eq('event_id', e.id).order('received_on') : Promise.resolve({ data: [], error: null }),
      supabase.from('payment_methods').select('id, name').eq('active', true).order('name'),
      can('quotes.write') ? supabase.from('quote_templates').select('id, name, activity, quote_template_items(per_person)').eq('active', true).order('sort_order') : Promise.resolve({ data: [], error: null }),
    ])
    return {
      templates: must(tpl),
      quotes: must(q), balance: (bal.data ?? null) as Views<'v_event_balance'> | null, schedules: must(sch),
      invoices: (inv.data ?? []) as Pick<Tables<'invoices'>, 'id' | 'kind' | 'status' | 'number' | 'issue_date' | 'total_ttc'>[],
      payments: (pay.data ?? []) as (Tables<'payments'> & { payment_methods: { name: string } | null })[], methods: pm.data ?? [],
    }
  }, [e.id], ['events'])
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [pay, setPay] = useState({ method: '', amount: '', schedule: '', reference: '' })

  async function run<T>(p: PromiseLike<{ data: T; error: unknown }>, after?: (x: T) => void) {
    setBusy(true); setErr(null)
    const { data, error } = await p
    setBusy(false)
    if (error) { setErr(humanError(error)); return }
    after?.(data); void d.reload(); onChanged()
  }
  const [tplOpen, setTplOpen] = useState(false)
  const [tplId, setTplId] = useState('')
  const [guests, setGuests] = useState(e.guests_count?.toString() ?? '')
  const paidFor = (sid: string) => (d.data?.payments ?? []).filter((p) => p.schedule_id === sid).reduce((t, p) => t + Number(p.amount), 0)
  const x = d.data
  const hasAccepted = x?.quotes.some((q) => q.status === 'accepte')

  return (
    <div className="space-y-5">
      <ErrorBox message={err ?? d.error} />
      {d.loading && !x ? <Loading /> : x && (
        <>
          {x.balance && (
            <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              <div className="rounded-md bg-white p-2"><div className="label">Montant signé TTC</div>{fmtEur(x.balance.signed_ttc)}</div>
              <div className="rounded-md bg-white p-2"><div className="label">Facturé TTC</div>{fmtEur(x.balance.invoiced_ttc)}</div>
              <div className="rounded-md bg-white p-2"><div className="label">Encaissé</div>{fmtEur(x.balance.paid)}</div>
              <div className="rounded-md bg-white p-2"><div className="label">Reste à encaisser</div><span className="font-semibold">{fmtEur(x.balance.balance)}</span></div>
            </div>
          )}

          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-lg font-semibold">Devis</h3>
              {can('quotes.write') && !hasAccepted && <Button variant="secondary" busy={busy}
                onClick={() => void run(supabase.rpc('create_quote_from_event', { p_event: e.id }), (id) => onOpenQuote(id as string))}>Créer un devis depuis les prestations</Button>}
              {can('quotes.write') && !hasAccepted && x.templates.length > 0 && <Button variant="gold" aria-expanded={tplOpen} onClick={() => setTplOpen(!tplOpen)}>Créer depuis un modèle</Button>}
            </div>
            {tplOpen && !hasAccepted && (
              <div className="mb-3 grid items-end gap-3 rounded-md border border-beige-400 bg-white p-3 sm:grid-cols-4">
                <div className="sm:col-span-2"><Field label="Modèle"><select className="input" value={tplId} onChange={(z) => setTplId(z.target.value)}><option value="">Choisir…</option>{x.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field></div>
                <Field label="Participants"><input className="input" type="number" min={1} value={guests} onChange={(z) => setGuests(z.target.value)} /></Field>
                <Button busy={busy} disabled={!tplId || (!(Number(guests) > 0) && !!x.templates.find((t) => t.id === tplId)?.quote_template_items.some((i) => i.per_person))}
                  onClick={() => void run(supabase.rpc('create_quote_from_template', { p_event: e.id, p_template: tplId, p_guests: Number(guests) > 0 ? Number(guests) : undefined }), (id) => { setTplOpen(false); onOpenQuote(id as string) })}>Créer le devis</Button>
              </div>
            )}
            <ul className="divide-y divide-beige-200 rounded-md border border-beige-200 bg-white text-sm">
              {x.quotes.map((q) => (
                <li key={q.id}><button className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-casse" onClick={() => onOpenQuote(q.id)}>
                  <span>{q.number ?? 'Brouillon'} · v{q.version} · {fmtEur(q.total_ht)} HT / {fmtEur(q.total_ttc)} TTC</span>
                  <Badge className={QUOTE_STATUS[q.status].cls}>{QUOTE_STATUS[q.status].label}</Badge>
                </button></li>
              ))}
              {x.quotes.length === 0 && <li><Empty>Aucun devis. Ajoutez des prestations puis créez le devis.</Empty></li>}
            </ul>
          </section>

          <section>
            <h3 className="mb-2 text-lg font-semibold">Échéancier</h3>
            <ul className="divide-y divide-beige-200 rounded-md border border-beige-200 bg-white text-sm">
              {x.schedules.map((s) => {
                const paid = paidFor(s.id); const left = Number(s.amount_ttc) - paid
                return (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <span>{s.label} · {fmtEur(s.amount_ttc)} au {fmtDate(s.due_date)}
                      <span className={`ml-2 text-xs ${left <= 0 ? 'text-emerald-700' : s.due_date < todayISO() ? 'text-rose-700' : 'text-nuit/55'}`}>{left <= 0 ? 'réglé' : `reste ${fmtEur(left)}`}</span></span>
                    {can('billing.write') && !s.invoice_id && <Button variant="ghost" busy={busy} onClick={() => void run(supabase.rpc('create_deposit_invoice', { p_schedule: s.id }))}>Préparer la facture</Button>}
                  </li>
                )
              })}
              {x.schedules.length === 0 && <li><Empty>L'échéancier est créé automatiquement à l'acceptation du devis.</Empty></li>}
            </ul>
          </section>

          {can('billing.read') && (
            <section>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-lg font-semibold">Factures</h3>
                {can('billing.write') && hasAccepted && !x.invoices.some((i) => i.kind === 'finale') &&
                  <Button variant="secondary" busy={busy} onClick={() => void run(supabase.rpc('create_final_event_invoice', { p_event: e.id }))}>Préparer la facture finale</Button>}
              </div>
              <ul className="divide-y divide-beige-200 rounded-md border border-beige-200 bg-white text-sm">
                {x.invoices.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <span>{INVOICE_KIND[i.kind]} · {i.number ?? 'brouillon'} · {fmtEur(i.total_ttc)} TTC{i.issue_date ? ` · émise le ${fmtDate(i.issue_date)}` : ''}</span>
                    <span className="flex gap-1">
                      {i.status === 'brouillon' && can('billing.issue') && <Button variant="gold" busy={busy}
                        onClick={() => { if (confirm('Émettre la facture ? Elle recevra son numéro définitif et ne pourra plus être modifiée.')) void run(supabase.rpc('issue_invoice', { p_invoice: i.id })) }}>Émettre</Button>}
                      <a href={`/imprimer/facture/${i.id}`} target="_blank" rel="noreferrer"><Button variant="ghost"><Printer size={14} /></Button></a>
                    </span>
                  </li>
                ))}
                {x.invoices.length === 0 && <li><Empty>Aucune facture.</Empty></li>}
              </ul>
            </section>
          )}

          {can('billing.read') && (
            <section>
              <h3 className="mb-2 text-lg font-semibold">Règlements reçus</h3>
              <ul className="mb-2 divide-y divide-beige-200 text-sm">
                {x.payments.map((p) => <li key={p.id} className="flex justify-between py-1.5"><span>{fmtDate(p.received_on)} · {p.payment_methods?.name}{p.reference ? ` · ${p.reference}` : ''}</span><span>{fmtEur(p.amount)}</span></li>)}
                {x.payments.length === 0 && <li className="py-1.5 text-nuit/50">Aucun règlement.</li>}
              </ul>
              {can('billing.write') && establishment && (
                <div className="grid gap-2 sm:grid-cols-5">
                  <select className="input" value={pay.method} onChange={(z) => setPay({ ...pay, method: z.target.value })}><option value="">Mode…</option>{x.methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
                  <select className="input" value={pay.schedule} onChange={(z) => setPay({ ...pay, schedule: z.target.value })}><option value="">Échéance…</option>{x.schedules.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
                  <input className="input" placeholder="Montant (€)" inputMode="decimal" value={pay.amount} onChange={(z) => setPay({ ...pay, amount: z.target.value })} />
                  <input className="input" placeholder="Référence" value={pay.reference} onChange={(z) => setPay({ ...pay, reference: z.target.value })} />
                  <Button variant="secondary" busy={busy} disabled={!pay.method || !pay.amount}
                    onClick={() => void run(supabase.from('payments').insert({ establishment_id: establishment.id, method_id: pay.method, amount: Number(pay.amount.replace(',', '.')), event_id: e.id, schedule_id: pay.schedule || null, reference: pay.reference || null }), () => setPay({ method: '', amount: '', schedule: '', reference: '' }))}>
                    Enregistrer
                  </Button>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  )
}

/* ---------------------------- Tâches / planning ---------------------------- */
function TasksTab({ e, canWrite }: { e: Ev; canWrite: boolean }) {
  const d = useData(async () => must(await supabase.from('event_tasks').select('*').eq('event_id', e.id).order('due_at', { nullsFirst: false })), [e.id])
  const [f, setF] = useState({ label: '', kind: 'tache', due: '' })
  const [err, setErr] = useState<string | null>(null)
  async function run(p: PromiseLike<{ error: unknown }>) {
    const { error } = await p
    if (error) setErr(humanError(error)); else void d.reload()
  }
  const now = new Date().toISOString()
  return (
    <div className="space-y-3">
      <ErrorBox message={err ?? d.error} />
      <p className="text-sm text-nuit/60">La checklist type (visite, dégustation, installation, jour J, démontage, remise en état…) est générée automatiquement quand le devis est accepté.</p>
      {d.loading && !d.data ? <Loading /> : (
        <ul className="divide-y divide-beige-200 rounded-md border border-beige-200 bg-white text-sm">
          {d.data?.map((t) => (
            <li key={t.id} className="flex items-center gap-3 px-3 py-2">
              <input type="checkbox" className="h-4 w-4" disabled={!canWrite} checked={t.status === 'fait' || t.status === 'controle'}
                onChange={(x) => void run(supabase.from('event_tasks').update({ status: x.target.checked ? 'fait' : 'a_faire', done_at: x.target.checked ? new Date().toISOString() : null }).eq('id', t.id))} />
              <span className={`flex-1 ${t.status === 'fait' ? 'text-nuit/45 line-through' : ''}`}>{t.label}</span>
              <span className={`text-xs ${t.due_at && t.due_at < now && t.status === 'a_faire' ? 'font-medium text-rose-700' : 'text-nuit/55'}`}>{t.due_at ? fmtDate(t.due_at) : ''}{t.assigned_role ? ` · ${t.assigned_role}` : ''}</span>
            </li>
          ))}
          {d.data?.length === 0 && <li><Empty>Aucune tâche.</Empty></li>}
        </ul>
      )}
      {canWrite && (
        <div className="grid gap-2 sm:grid-cols-4">
          <input className="input sm:col-span-2" placeholder="Nouvelle tâche ou rendez-vous" value={f.label} onChange={(x) => setF({ ...f, label: x.target.value })} />
          <input className="input" type="date" value={f.due} onChange={(x) => setF({ ...f, due: x.target.value })} />
          <Button variant="secondary" disabled={!f.label.trim()} onClick={() => void run(supabase.from('event_tasks').insert({ event_id: e.id, label: f.label.trim(), kind: f.kind, due_at: f.due ? new Date(`${f.due}T09:00`).toISOString() : null })).then(() => setF({ ...f, label: '', due: '' }))}>Ajouter</Button>
        </div>
      )}
    </div>
  )
}

/* ------------------------------ Prestataires ------------------------------ */
function SuppliersTab({ e, canWrite }: { e: Ev; canWrite: boolean }) {
  const d = useData(async () => {
    const [l, s] = await Promise.all([
      supabase.from('event_suppliers').select('*, suppliers(name, kind, phone)').eq('event_id', e.id),
      supabase.from('suppliers').select('id, name, kind').eq('active', true).order('name'),
    ])
    return { links: must(l), suppliers: must(s) }
  }, [e.id])
  const [f, setF] = useState({ supplier: '', role: '', arrival: '', amount: '', billed_to: 'client' })
  const [err, setErr] = useState<string | null>(null)
  async function run(p: PromiseLike<{ error: unknown }>) {
    const { error } = await p
    if (error) setErr(humanError(error)); else void d.reload()
  }
  return (
    <div className="space-y-3">
      <ErrorBox message={err ?? d.error} />
      <ul className="divide-y divide-beige-200 rounded-md border border-beige-200 bg-white text-sm">
        {d.data?.links.map((l) => (
          <li key={l.id} className="flex items-center justify-between gap-2 px-3 py-2">
            <span><span className="font-medium">{l.suppliers?.name}</span> · {SUPPLIER_KIND[l.suppliers?.kind ?? ''] ?? ''}{l.role ? ` · ${l.role}` : ''}
              <span className="block text-xs text-nuit/55">{l.arrival_time ? `Arrivée ${fmtDateTime(l.arrival_time)}` : ''}{l.suppliers?.phone ? ` · ${l.suppliers.phone}` : ''}{l.amount_ht ? ` · ${fmtEur(l.amount_ht)} HT (${l.billed_to === 'chateau' ? 'payé par le Château' : 'payé par le client'})` : ''}</span></span>
            {canWrite && <button aria-label="Retirer" className="rounded p-1 text-rose-700 hover:bg-rose-50" onClick={() => void run(supabase.from('event_suppliers').delete().eq('id', l.id))}><Trash2 size={14} /></button>}
          </li>
        ))}
        {d.data?.links.length === 0 && <li><Empty>Aucun prestataire sur ce dossier.</Empty></li>}
      </ul>
      {canWrite && (
        <div className="grid gap-2 sm:grid-cols-5">
          <select className="input" value={f.supplier} onChange={(x) => setF({ ...f, supplier: x.target.value })}><option value="">Prestataire…</option>{d.data?.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <input className="input" placeholder="Rôle (ex. traiteur du dîner)" value={f.role} onChange={(x) => setF({ ...f, role: x.target.value })} />
          <input className="input" type="datetime-local" value={f.arrival} onChange={(x) => setF({ ...f, arrival: x.target.value })} />
          <input className="input" placeholder="Montant HT" value={f.amount} onChange={(x) => setF({ ...f, amount: x.target.value })} />
          <Button variant="secondary" disabled={!f.supplier} onClick={() => void run(supabase.from('event_suppliers').insert({ event_id: e.id, supplier_id: f.supplier, role: f.role || null, arrival_time: fromLocalInput(f.arrival), amount_ht: f.amount ? Number(f.amount.replace(',', '.')) : null, billed_to: f.billed_to })).then(() => setF({ supplier: '', role: '', arrival: '', amount: '', billed_to: 'client' }))}>Ajouter</Button>
          {d.data?.suppliers.length === 0 && <p className="text-xs text-amber-700 sm:col-span-5">Aucun prestataire enregistré : ajoutez-les dans CRM › Prestataires.</p>}
        </div>
      )}
    </div>
  )
}

/* ---------------------------- Fiche de fonction ---------------------------- */
function SheetTab({ e }: { e: Ev }) {
  const d = useData(async () => must(await supabase.from('event_function_sheets').select('id, version, generated_at, changes_summary').eq('event_id', e.id).order('version', { ascending: false })), [e.id])
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function generate() {
    setBusy(true); setErr(null)
    const { error } = await supabase.rpc('generate_function_sheet', { p_event: e.id })
    setBusy(false)
    if (error) setErr(humanError(error)); else void d.reload()
  }
  return (
    <div className="space-y-3">
      <ErrorBox message={err ?? d.error} />
      <p className="text-sm text-nuit/60">La fiche reprend le dossier, les espaces, les prestations, les prestataires, l'hébergement et la checklist. Chaque génération après une modification crée une nouvelle version ; elle est aussi produite automatiquement 14 jours avant l'événement.</p>
      <div className="flex gap-2">
        <Button busy={busy} onClick={() => void generate()}>Générer / mettre à jour la fiche</Button>
        <a href={`/imprimer/fiche/${e.id}`} target="_blank" rel="noreferrer"><Button variant="secondary"><Printer size={15} /> Imprimer la dernière version</Button></a>
      </div>
      <ul className="divide-y divide-beige-200 rounded-md border border-beige-200 bg-white text-sm">
        {d.data?.map((s) => <li key={s.id} className="px-3 py-2">Version {s.version} · {fmtDateTime(s.generated_at)}<span className="block text-xs text-nuit/55">{s.changes_summary}</span></li>)}
        {d.data?.length === 0 && <li><Empty>Aucune fiche générée.</Empty></li>}
      </ul>
    </div>
  )
}

const COST_KIND: Record<string, string> = { restauration: 'Restauration / traiteur', personnel: 'Personnel affecté', materiel: 'Matériel / location', prestataire: 'Prestataire', autre: 'Autre coût direct' }
type Margin = { ca_ht: number; ca_source: string; ca_prevu_ht: number; cout_matiere_catalogue: number; factures_fournisseurs: number; couts_saisis: Record<string, number>; couts_directs: number; marge: number; taux_marge: number | null; coefficient: number | null }

/** Rentabilité du dossier : CA HT − coûts directs. */
function MarginTab({ e, canWrite }: { e: Ev; canWrite: boolean }) {
  const d = useData(async () => {
    const [m, c] = await Promise.all([supabase.rpc('event_margin', { p_event: e.id }), supabase.from('event_costs').select('*').eq('event_id', e.id).order('created_at')])
    return { m: must(m) as unknown as Margin, costs: must(c) }
  }, [e.id])
  const [f, setF] = useState({ kind: 'restauration', label: '', amount: '' })
  const [err, setErr] = useState<string | null>(null)
  async function run(p: PromiseLike<{ error: unknown }>) {
    const { error } = await p
    if (error) setErr(humanError(error)); else void d.reload()
  }
  const m = d.data?.m
  return (
    <div className="space-y-4 text-sm">
      <ErrorBox message={err ?? d.error} />
      {!m ? <Loading /> : (
        <>
          <table className="w-full"><tbody className="divide-y divide-beige-200">
            <tr><td className="py-1.5">Chiffre d'affaires HT {m.ca_source === 'facture' ? '(facturé)' : '(prévu, prestations saisies)'}</td><td className="text-right font-medium">{fmtEur(m.ca_ht)}</td></tr>
            <tr><td className="py-1.5 pl-3">Coût matière (coûts du catalogue × quantités)</td><td className="text-right">− {fmtEur(m.cout_matiere_catalogue)}</td></tr>
            <tr><td className="py-1.5 pl-3">Factures fournisseurs rattachées au dossier</td><td className="text-right">− {fmtEur(m.factures_fournisseurs)}</td></tr>
            {Object.entries(m.couts_saisis).map(([k, v]) => <tr key={k}><td className="py-1.5 pl-3">{COST_KIND[k] ?? k}</td><td className="text-right">− {fmtEur(v)}</td></tr>)}
            <tr className="font-semibold"><td className="py-1.5">Marge sur coûts directs</td><td className={`text-right ${m.marge < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{fmtEur(m.marge)}</td></tr>
            <tr><td className="py-1.5">Taux de marge sur coûts directs (marge ÷ CA HT)</td><td className="text-right">{m.taux_marge == null ? '—' : `${Math.round(m.taux_marge * 1000) / 10} %`}</td></tr>
            <tr><td className="py-1.5">Coefficient (CA HT ÷ coûts directs)</td><td className="text-right">{m.coefficient ?? '—'}</td></tr>
          </tbody></table>
          <div>
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-nuit/55">Coûts directs saisis</div>
            {d.data!.costs.length === 0 ? <Empty>Aucun coût saisi.</Empty> : (
              <ul className="divide-y divide-beige-200">{d.data!.costs.map((c) => (
                <li key={c.id} className="flex items-center justify-between py-1.5"><span>{COST_KIND[c.kind]} · {c.label}</span>
                  <span className="flex items-center gap-2">{fmtEur(c.amount_ht)} HT{canWrite && <button aria-label="Supprimer" onClick={() => { if (confirm('Supprimer ce coût ?')) void run(supabase.from('event_costs').delete().eq('id', c.id)) }}><Trash2 size={14} /></button>}</span></li>))}
              </ul>
            )}
            {canWrite && (
              <div className="mt-2 grid gap-2 sm:grid-cols-4">
                <select className="input" value={f.kind} onChange={(x) => setF({ ...f, kind: x.target.value })}>{Object.entries(COST_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                <input className="input" placeholder="Libellé (ex. extra service)" value={f.label} onChange={(x) => setF({ ...f, label: x.target.value })} />
                <input className="input" inputMode="decimal" placeholder="Montant HT" value={f.amount} onChange={(x) => setF({ ...f, amount: x.target.value })} />
                <Button variant="secondary" disabled={!f.label.trim() || !(Number(f.amount.replace(',', '.')) >= 0) || !f.amount}
                  onClick={() => { void run(supabase.from('event_costs').insert({ event_id: e.id, kind: f.kind, label: f.label.trim(), amount_ht: Number(f.amount.replace(',', '.')) })); setF({ ...f, label: '', amount: '' }) }}>Ajouter</Button>
              </div>
            )}
          </div>
          <p className="text-xs text-nuit/55">Marge sur coûts directs = CA HT − coûts directs. Le taux de marge sur coûts directs rapporte la marge au CA HT (exemple : 1 300 € de marge pour 2 000 € de CA = 65 %). Les charges fixes de l'établissement ne sont pas réparties ici : elles apparaissent dans le compte d'exploitation.</p>
        </>
      )}
    </div>
  )
}
