import { useState } from 'react'
import { supabase, type Enums, type Tables } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { resetAiCache } from '../lib/ai'
import { humanError } from '../lib/errors'
import { validSiret } from '../lib/companies'
import { must, useData } from '../lib/useData'
import QuoteTemplates from '../components/QuoteTemplates'
import { Badge, Button, Card, ErrorBox, Field, Loading, Modal, PageHeader } from '../components/ui'

type Room = Tables<'rooms'>
type Tab = 'chambres' | 'espaces' | 'catalogue' | 'modeles' | 'etablissement' | 'canaux' | 'automatisations' | 'utilisateurs'

export default function Settings() {
  const { can } = useAuth()
  const admin = can('settings.admin')
  const [tab, setTab] = useState<Tab>(admin ? 'chambres' : 'catalogue')
  return (
    <>
      <PageHeader title="Paramètres" subtitle="Configuration de l'établissement" />
      <div className="mb-5 flex w-fit flex-wrap rounded-md border border-beige-400 bg-white p-0.5">
        {([['chambres', 'Suites'], ['espaces', 'Espaces'], ['catalogue', 'Catalogue et tarifs'], ['modeles', 'Modèles de devis'], ['etablissement', 'Établissement et facturation'], ['canaux', 'Canaux et commissions'], ['automatisations', 'Automatisations et IA'], ['utilisateurs', 'Utilisateurs']] as [Tab, string][]).filter(([k]) => admin || k === 'catalogue' || k === 'modeles').map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded px-3 py-1.5 text-sm ${tab === k ? 'bg-nuit text-ivoire' : 'hover:bg-casse'}`}>{l}</button>
        ))}
      </div>
      {tab === 'chambres' && <RoomsSettings />}
      {tab === 'espaces' && <SpacesSettings />}
      {tab === 'catalogue' && <CatalogSettings />}
      {tab === 'modeles' && <QuoteTemplates />}
      {tab === 'automatisations' && <AutomationSettings />}
      {tab === 'utilisateurs' && <UsersSettings />}
      {tab === 'etablissement' && <EstablishmentSettings />}
      {tab === 'canaux' && <ChannelSettings />}
    </>
  )
}

function RoomsSettings() {
  const { establishment } = useAuth()
  const d = useData(async () => {
    const [rooms, types] = await Promise.all([
      supabase.from('rooms').select('*').order('sort_order'),
      supabase.from('room_types').select('*').order('sort_order'),
    ])
    return { rooms: must(rooms), types: must(types) }
  }, [])
  const [edit, setEdit] = useState<Room | 'new' | null>(null)

  return (
    <Card title="Suites" actions={<Button variant="secondary" onClick={() => setEdit('new')}>Ajouter une suite</Button>}>
      <ErrorBox message={d.error} />
      {d.loading && !d.data ? <Loading /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-nuit/55">
              <tr><th className="py-2">Ordre</th><th>Nom</th><th>Catégorie</th><th>Pers.</th><th>Surface</th><th>Vue</th><th>Salle de bain</th><th>En vente</th></tr>
            </thead>
            <tbody className="divide-y divide-beige-200">
              {d.data?.rooms.map((r) => (
                <tr key={r.id} className="cursor-pointer hover:bg-casse" onClick={() => setEdit(r)}>
                  <td className="py-2">{r.sort_order}</td>
                  <td className="font-medium">{r.name || r.number}{!r.active && <span className="ml-2 text-xs text-rose-700">(désactivée)</span>}</td>
                  <td>{d.data?.types.find((t) => t.id === r.room_type_id)?.name}</td>
                  <td>{r.max_capacity ?? '—'}</td>
                  <td>{r.surface_m2 ? `${Number(r.surface_m2)} m²` : '—'}</td>
                  <td>{r.view_label ?? '—'}</td>
                  <td>{r.bathroom_type === 'partagee' ? 'Partagée' : r.bathroom_type === 'privative' ? 'Privative' : '—'}</td>
                  <td>{r.sellable ? 'Oui' : 'Non'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {d.data && establishment && (
        <RoomEditor room={edit} types={d.data.types} rooms={d.data.rooms} establishmentId={establishment.id}
          onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void d.reload() }} />
      )}
    </Card>
  )
}

function RoomEditor({ room, types, rooms, establishmentId, onClose, onSaved }:
  { room: Room | 'new' | null; types: Tables<'room_types'>[]; rooms: Room[]; establishmentId: string; onClose: () => void; onSaved: () => void }) {
  const r = room && room !== 'new' ? room : null
  const init = () => ({
    name: r?.name ?? '', number: r?.number ?? '', room_type_id: r?.room_type_id ?? types[0]?.id ?? '',
    max_capacity: r?.max_capacity?.toString() ?? '2', surface_m2: r?.surface_m2?.toString() ?? '', floor: r?.floor ?? '',
    view_label: r?.view_label ?? '', bed_description: r?.bed_description ?? '', bathroom_type: r?.bathroom_type ?? 'privative',
    bathroom_notes: r?.bathroom_notes ?? '', features: (r?.features ?? []).join('\n'), website_url: r?.website_url ?? '',
    sort_order: r?.sort_order?.toString() ?? String(rooms.length + 1), sellable: r?.sellable ?? true, active: r?.active ?? true,
    shared_bathroom_with: r?.shared_bathroom_with ?? '',
  })
  const [f, setF] = useState(init)
  const [k, setK] = useState('')
  const key = room === null ? '' : r?.id ?? 'new'
  if (key !== k) { setK(key); if (room) setF(init()) }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (name: keyof ReturnType<typeof init>) => (e: { target: { value: string } }) => setF({ ...f, [name]: e.target.value })

  async function save() {
    if (!f.name.trim()) { setError('Le nom est obligatoire.'); return }
    setBusy(true); setError(null)
    const row = {
      name: f.name.trim(), number: (f.number || f.name).trim(), room_type_id: f.room_type_id,
      max_capacity: f.max_capacity ? Number(f.max_capacity) : null, surface_m2: f.surface_m2 ? Number(f.surface_m2.replace(',', '.')) : null,
      floor: f.floor || null, view_label: f.view_label || null, bed_description: f.bed_description || null,
      bathroom_type: f.bathroom_type || null, bathroom_notes: f.bathroom_notes || null,
      shared_bathroom_with: f.bathroom_type === 'partagee' && f.shared_bathroom_with ? f.shared_bathroom_with : null,
      features: f.features.split('\n').map((x) => x.trim()).filter(Boolean), website_url: f.website_url || null,
      sort_order: Number(f.sort_order) || 0, sellable: f.sellable, active: f.active,
    }
    const res = r
      ? await supabase.from('rooms').update(row).eq('id', r.id)
      : await supabase.from('rooms').insert({ ...row, establishment_id: establishmentId })
    setBusy(false)
    if (res.error) setError(humanError(res.error)); else onSaved()
  }

  return (
    <Modal open={!!room} onClose={onClose} wide title={r ? `Suite ${r.name ?? r.number}` : 'Nouvelle suite'}
      footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button busy={busy} onClick={() => void save()}>Enregistrer</Button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-3"><ErrorBox message={error} /></div>
        <Field label="Nom *"><input className="input" value={f.name} onChange={set('name')} /></Field>
        <Field label="Catégorie">
          <select className="input" value={f.room_type_id} onChange={set('room_type_id')}>
            {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>
        <Field label="Ordre d'affichage"><input className="input" type="number" value={f.sort_order} onChange={set('sort_order')} /></Field>
        <Field label="Capacité (pers.)"><input className="input" type="number" min={1} value={f.max_capacity} onChange={set('max_capacity')} /></Field>
        <Field label="Surface (m²)"><input className="input" inputMode="decimal" value={f.surface_m2} onChange={set('surface_m2')} /></Field>
        <Field label="Vue"><input className="input" value={f.view_label} onChange={set('view_label')} /></Field>
        <Field label="Literie"><input className="input" value={f.bed_description} onChange={set('bed_description')} /></Field>
        <Field label="Étage / accès"><input className="input" value={f.floor} onChange={set('floor')} /></Field>
        <Field label="Salle de bain">
          <select className="input" value={f.bathroom_type} onChange={set('bathroom_type')}>
            <option value="privative">Privative</option><option value="partagee">Partagée</option>
          </select>
        </Field>
        {f.bathroom_type === 'partagee' && (
          <Field label="Partagée avec">
            <select className="input" value={f.shared_bathroom_with} onChange={set('shared_bathroom_with')}>
              <option value="">— palier / commune —</option>
              {rooms.filter((x) => x.id !== r?.id).map((x) => <option key={x.id} value={x.id}>{x.name || x.number}</option>)}
            </select>
          </Field>
        )}
        <div className="sm:col-span-2"><Field label="Précisions salle de bain"><input className="input" value={f.bathroom_notes} onChange={set('bathroom_notes')} /></Field></div>
        <div className="sm:col-span-3"><Field label="Équipements (un par ligne)"><textarea className="input min-h-[110px]" value={f.features} onChange={set('features')} /></Field></div>
        <div className="sm:col-span-3"><Field label="Page du site"><input className="input" value={f.website_url} onChange={set('website_url')} /></Field></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.sellable} onChange={(e) => setF({ ...f, sellable: e.target.checked })} /> En vente</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
      </div>
    </Modal>
  )
}

function EstablishmentSettings() {
  const { establishment, refresh } = useAuth()
  const fields: [keyof Tables<'establishments'>, string][] = [
    ['name', 'Nom commercial'], ['legal_name', 'Raison sociale'], ['siret', 'SIRET'], ['vat_number', 'N° TVA intracommunautaire'],
    ['address_line', 'Adresse'], ['postal_code', 'Code postal'], ['city', 'Ville'], ['email', 'Email'], ['phone', 'Téléphone'], ['website', 'Site internet'],
  ]
  const [f, setF] = useState<Record<string, string>>(() =>
    Object.fromEntries([...fields.map(([k]) => [k, String(establishment?.[k] ?? '')]), ['invoice_legal_mentions', establishment?.invoice_legal_mentions ?? '']]))
  const [debits, setDebits] = useState(!!establishment?.vat_on_debits)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  async function save() {
    if (!establishment) return
    if (f.siret.trim() && !validSiret(f.siret)) { setMsg({ ok: false, text: "Ce SIRET n'est pas valide : vérifiez les 14 chiffres." }); return }
    setBusy(true); setMsg(null)
    const row = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim() || null]))
    const { error } = await supabase.from('establishments').update({ ...row, name: f.name.trim() || establishment.name, siret: f.siret.replace(/\D/g, '') || null, vat_number: f.vat_number.replace(/\s/g, '').toUpperCase() || null, vat_on_debits: debits }).eq('id', establishment.id)
    setBusy(false)
    if (error) setMsg({ ok: false, text: humanError(error) }); else { setMsg({ ok: true, text: 'Enregistré.' }); void refresh() }
  }

  return (
    <Card title="Établissement et mentions de facturation">
      <p className="mb-4 text-sm text-nuit/60">Ces informations sont figées sur chaque facture au moment de son émission (numérotation légale).</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map(([k, l]) => <Field key={k} label={l}><input className="input" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>)}
        <div className="sm:col-span-2">
          <Field label="Mentions légales imprimées sur les factures" hint="Forme juridique, capital, siège social, RCS. Les pénalités de retard et l'indemnité de 40 € s'ajoutent toutes seules pour les sociétés.">
            <textarea className="input min-h-[100px]" value={f.invoice_legal_mentions} onChange={(e) => setF({ ...f, invoice_legal_mentions: e.target.value })} />
          </Field>
        </div>
        <label className="flex items-start gap-2 text-sm sm:col-span-2"><input type="checkbox" className="mt-0.5" checked={debits} onChange={(e) => setDebits(e.target.checked)} /> <span>Le château a opté pour la TVA d'après les débits <span className="text-nuit/55">(à demander au comptable ; la mention devient alors obligatoire sur les factures)</span></span></label>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Button busy={busy} onClick={() => void save()}>Enregistrer</Button>
        {msg && <span className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.text}</span>}
      </div>
    </Card>
  )
}

function ChannelSettings() {
  const d = useData(async () => must(await supabase.from('reservation_channels').select('*').order('name')), [])
  const [err, setErr] = useState<string | null>(null)
  async function update(id: string, patch: Partial<Tables<'reservation_channels'>>) {
    setErr(null)
    const { error } = await supabase.from('reservation_channels').update(patch).eq('id', id)
    if (error) setErr(humanError(error)); else void d.reload()
  }
  return (
    <Card title="Canaux de réservation et commissions">
      <p className="mb-3 text-sm text-nuit/60">Les commissions servent à calculer le revenu net par canal. Saisissez vos taux contractuels réels.</p>
      <ErrorBox message={err ?? d.error} />
      {d.loading && !d.data ? <Loading /> : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Canal</th><th>Plateforme (OTA)</th><th>Commission %</th><th>Frais fixes / résa (€)</th></tr></thead>
          <tbody className="divide-y divide-beige-200">
            {d.data?.map((c) => (
              <tr key={c.id}>
                <td className="py-2 font-medium">{c.name}</td>
                <td><input type="checkbox" checked={c.is_ota} onChange={(e) => void update(c.id, { is_ota: e.target.checked })} /></td>
                <td><input className="input w-24" inputMode="decimal" defaultValue={c.commission_pct}
                  onBlur={(e) => Number(e.target.value.replace(',', '.')) !== Number(c.commission_pct) && void update(c.id, { commission_pct: Number(e.target.value.replace(',', '.')) || 0 })} /></td>
                <td><input className="input w-24" inputMode="decimal" defaultValue={c.fixed_fee}
                  onBlur={(e) => Number(e.target.value.replace(',', '.')) !== Number(c.fixed_fee) && void update(c.id, { fixed_fee: Number(e.target.value.replace(',', '.')) || 0 })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  )
}

/* -------------------------------- Espaces -------------------------------- */
const CAPACITY_KEYS: [string, string][] = [['theatre', 'Théâtre'], ['banquet', 'Banquet'], ['cocktail', 'Cocktail'], ['u', 'En U'], ['classe', 'Classe'], ['cabaret', 'Cabaret'], ['reunion', 'Réunion']]

function SpacesSettings() {
  const { establishment } = useAuth()
  const d = useData(async () => must(await supabase.from('event_spaces').select('*').order('sort_order')), [])
  const [edit, setEdit] = useState<Tables<'event_spaces'> | 'new' | null>(null)
  const sp = edit && edit !== 'new' ? edit : null
  const init = () => ({
    name: sp?.name ?? '', description: sp?.description ?? '', surface_m2: sp?.surface_m2?.toString() ?? '', indoor: sp?.indoor ?? true,
    equipment: (sp?.equipment ?? []).join('\n'), constraints: sp?.constraints ?? '', sort_order: sp?.sort_order?.toString() ?? String((d.data?.length ?? 0) + 1), active: sp?.active ?? true,
    caps: Object.fromEntries(CAPACITY_KEYS.map(([k]) => [k, String((sp?.capacities as Record<string, number> | null)?.[k] ?? '')])) as Record<string, string>,
  })
  const [f, setF] = useState(init)
  const [k, setK] = useState('')
  const key = edit === null ? '' : sp?.id ?? 'new'
  if (key !== k) { setK(key); if (edit) setF(init()) }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    if (!establishment || !f.name.trim()) { setError('Le nom est obligatoire.'); return }
    setBusy(true); setError(null)
    const caps = Object.fromEntries(Object.entries(f.caps).filter(([, v]) => v.trim()).map(([k2, v]) => [k2, Number(v)]))
    const row = { name: f.name.trim(), description: f.description || null, surface_m2: f.surface_m2 ? Number(f.surface_m2.replace(',', '.')) : null, indoor: f.indoor,
      equipment: f.equipment.split('\n').map((x) => x.trim()).filter(Boolean), constraints: f.constraints || null, sort_order: Number(f.sort_order) || 0, active: f.active, capacities: caps }
    const res = sp ? await supabase.from('event_spaces').update(row).eq('id', sp.id) : await supabase.from('event_spaces').insert({ ...row, establishment_id: establishment.id })
    setBusy(false)
    if (res.error) setError(humanError(res.error)); else { setEdit(null); void d.reload() }
  }

  return (
    <Card title="Salles et espaces" actions={<Button variant="secondary" onClick={() => setEdit('new')}>Ajouter un espace</Button>}>
      <p className="mb-3 text-sm text-nuit/60">Saisissez les espaces réels du Château (salles, parc, terrasse, chapelle…). Rien n'est prérempli.</p>
      <ErrorBox message={d.error} />
      {d.loading && !d.data ? <Loading /> : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Espace</th><th>Surface</th><th>Capacités</th><th>Intérieur</th><th>Actif</th></tr></thead>
          <tbody className="divide-y divide-beige-200">
            {d.data?.map((x) => (
              <tr key={x.id} className="cursor-pointer hover:bg-casse" onClick={() => setEdit(x)}>
                <td className="py-2 font-medium">{x.name}</td>
                <td>{x.surface_m2 ? `${Number(x.surface_m2)} m²` : '—'}</td>
                <td>{Object.entries((x.capacities as Record<string, number> | null) ?? {}).map(([k2, v]) => `${CAPACITY_KEYS.find((c) => c[0] === k2)?.[1] ?? k2} ${v}`).join(' · ') || '—'}</td>
                <td>{x.indoor === false ? 'Extérieur' : 'Oui'}</td>
                <td>{x.active ? 'Oui' : 'Non'}</td>
              </tr>
            ))}
            {d.data?.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-nuit/50">Aucun espace.</td></tr>}
          </tbody>
        </table>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} wide title={sp ? sp.name : 'Nouvel espace'}
        footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Annuler</Button><Button busy={busy} onClick={() => void save()}>Enregistrer</Button></>}>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-3"><ErrorBox message={error} /></div>
          <Field label="Nom *"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Surface (m²)"><input className="input" inputMode="decimal" value={f.surface_m2} onChange={(e) => setF({ ...f, surface_m2: e.target.value })} /></Field>
          <Field label="Ordre"><input className="input" type="number" value={f.sort_order} onChange={(e) => setF({ ...f, sort_order: e.target.value })} /></Field>
          <div className="sm:col-span-3"><span className="label">Capacité par configuration (personnes)</span>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-7">
              {CAPACITY_KEYS.map(([k2, l]) => <Field key={k2} label={l}><input className="input" type="number" min={0} value={f.caps[k2]} onChange={(e) => setF({ ...f, caps: { ...f.caps, [k2]: e.target.value } })} /></Field>)}
            </div>
          </div>
          <div className="sm:col-span-3"><Field label="Description"><textarea className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
          <Field label="Équipements (un par ligne)"><textarea className="input min-h-[90px]" value={f.equipment} onChange={(e) => setF({ ...f, equipment: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Field label="Contraintes (horaires, bruit, météo…)"><textarea className="input min-h-[90px]" value={f.constraints} onChange={(e) => setF({ ...f, constraints: e.target.value })} /></Field></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.indoor} onChange={(e) => setF({ ...f, indoor: e.target.checked })} /> Espace intérieur</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Actif</label>
        </div>
      </Modal>
    </Card>
  )
}

/* ------------------------------- Catalogue ------------------------------- */
const UNITS: [string, string][] = [['unite', 'Unité'], ['personne', 'Personne'], ['nuit', 'Nuit'], ['chambre_nuit', 'Chambre / nuit'], ['jour', 'Jour'], ['demi_journee', 'Demi-journée'], ['heure', 'Heure'], ['forfait', 'Forfait'], ['bouteille', 'Bouteille']]

function CatalogSettings() {
  const { establishment } = useAuth()
  const d = useData(async () => {
    const [cats, items, lists, prices] = await Promise.all([
      supabase.from('catalog_categories').select('*').order('sort_order'),
      supabase.from('catalog_items').select('*').order('name'),
      supabase.from('price_lists').select('*').order('priority'),
      supabase.from('catalog_prices').select('*').order('valid_from', { ascending: false }),
    ])
    return { cats: must(cats), items: must(items), lists: must(lists), prices: must(prices) }
  }, [])
  const [edit, setEdit] = useState<Tables<'catalog_items'> | 'new' | null>(null)
  const it = edit && edit !== 'new' ? edit : null
  const init = () => ({ category_id: it?.category_id ?? d.data?.cats[0]?.id ?? '', reference: it?.reference ?? '', name: it?.name ?? '', description: it?.description ?? '',
    unit: it?.unit ?? 'unite', vat_rate: it?.vat_rate?.toString() ?? '', internal_cost_ht: it?.internal_cost_ht?.toString() ?? '', active: it?.active ?? true })
  const [f, setF] = useState(init)
  const [k, setK] = useState('')
  const key = edit === null ? '' : it?.id ?? 'new'
  if (key !== k) { setK(key); if (edit) setF(init()) }
  const [np, setNp] = useState({ list: '', price: '', from: new Date().toISOString().slice(0, 10) })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const today = new Date().toISOString().slice(0, 10)
  const current = (itemId: string, listId: string) => d.data?.prices.find((p) => p.item_id === itemId && p.price_list_id === listId && p.valid_from <= today && (!p.valid_to || p.valid_to > today))

  async function save() {
    if (!establishment || !f.name.trim() || !f.reference.trim() || f.vat_rate === '') { setError('Référence, nom et taux de TVA sont obligatoires.'); return }
    setBusy(true); setError(null)
    const row = { category_id: f.category_id, reference: f.reference.trim(), name: f.name.trim(), description: f.description || null, unit: f.unit,
      vat_rate: Number(f.vat_rate.replace(',', '.')), internal_cost_ht: f.internal_cost_ht ? Number(f.internal_cost_ht.replace(',', '.')) : null, active: f.active }
    const res = it ? await supabase.from('catalog_items').update(row).eq('id', it.id).select('*').single() : await supabase.from('catalog_items').insert({ ...row, establishment_id: establishment.id }).select('*').single()
    setBusy(false)
    if (res.error) { setError(humanError(res.error)); return }
    setEdit(res.data); void d.reload()
  }

  // Nouveau prix : clôture l'ancien à la date d'effet (les devis déjà émis conservent leurs prix)
  async function addPrice() {
    if (!it || !np.list || np.price === '') { setError('Choisissez une grille et un prix HT.'); return }
    setBusy(true); setError(null)
    const old = d.data?.prices.find((p) => p.item_id === it.id && p.price_list_id === np.list && !p.valid_to && p.valid_from < np.from)
    if (old) {
      const u = await supabase.from('catalog_prices').update({ valid_to: np.from }).eq('id', old.id)
      if (u.error) { setBusy(false); setError(humanError(u.error)); return }
    }
    const { error: e2 } = await supabase.from('catalog_prices').insert({ item_id: it.id, price_list_id: np.list, price_ht: Number(np.price.replace(',', '.')), valid_from: np.from })
    setBusy(false)
    if (e2) setError(humanError(e2)); else { setNp({ ...np, price: '' }); void d.reload() }
  }

  const std = d.data?.lists.find((l) => l.code === 'standard')
  return (
    <Card title="Catalogue des prestations" actions={<Button variant="secondary" onClick={() => setEdit('new')}>Ajouter une prestation</Button>}>
      <p className="mb-3 text-sm text-nuit/60">Prix HT par grille (standard, mariage, séminaire, saison…). Modifier un prix n'affecte jamais un devis déjà envoyé : chaque ligne de devis conserve son prix.</p>
      <ErrorBox message={d.error} />
      {d.loading && !d.data ? <Loading /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Réf.</th><th>Prestation</th><th>Catégorie</th><th>Unité</th><th className="text-right">TVA</th><th className="text-right">Prix standard HT</th><th className="text-right">Coût HT</th><th className="text-right">Marge</th></tr></thead>
            <tbody className="divide-y divide-beige-200">
              {d.data?.items.map((x) => {
                const p = std ? current(x.id, std.id) : undefined
                const margin = p && x.internal_cost_ht != null ? Number(p.price_ht) - Number(x.internal_cost_ht) : null
                return (
                  <tr key={x.id} className="cursor-pointer hover:bg-casse" onClick={() => setEdit(x)}>
                    <td className="py-2 font-mono text-xs">{x.reference}</td>
                    <td className="font-medium">{x.name}{!x.active && <span className="ml-1 text-xs text-nuit/40">(inactif)</span>}</td>
                    <td>{d.data?.cats.find((c) => c.id === x.category_id)?.name}</td>
                    <td>{UNITS.find((u) => u[0] === x.unit)?.[1]}</td>
                    <td className="text-right">{Number(x.vat_rate)} %</td>
                    <td className="text-right">{p ? `${Number(p.price_ht).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} €` : '—'}</td>
                    <td className="text-right">{x.internal_cost_ht != null ? `${Number(x.internal_cost_ht).toLocaleString('fr-FR')} €` : '—'}</td>
                    <td className="text-right">{margin != null ? `${margin.toLocaleString('fr-FR')} €` : '—'}</td>
                  </tr>
                )
              })}
              {d.data?.items.length === 0 && <tr><td colSpan={8} className="py-6 text-center text-nuit/50">Catalogue vide : ajoutez vos prestations et leurs prix.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} wide title={it ? it.name : 'Nouvelle prestation'}
        footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Fermer</Button><Button busy={busy} onClick={() => void save()}>Enregistrer la prestation</Button></>}>
        <div className="space-y-4">
          <ErrorBox message={error} />
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Catégorie"><select className="input" value={f.category_id} onChange={(e) => setF({ ...f, category_id: e.target.value })}>{d.data?.cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="Référence *"><input className="input" placeholder="DIN-01" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
            <div className="sm:col-span-2"><Field label="Nom *"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field></div>
            <Field label="Unité de facturation"><select className="input" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })}>{UNITS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
            <Field label="Taux de TVA (%) *" hint="À valider avec votre expert-comptable"><input className="input" inputMode="decimal" value={f.vat_rate} onChange={(e) => setF({ ...f, vat_rate: e.target.value })} /></Field>
            <Field label="Coût d'achat / interne HT"><input className="input" inputMode="decimal" value={f.internal_cost_ht} onChange={(e) => setF({ ...f, internal_cost_ht: e.target.value })} /></Field>
            <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
            <div className="sm:col-span-4"><Field label="Description"><textarea className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
          </div>
          {it ? (
            <section className="border-t border-beige-200 pt-3">
              <h3 className="mb-2 text-lg font-semibold">Prix par grille</h3>
              <table className="mb-3 w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-1">Grille</th><th className="text-right">Prix HT</th><th className="text-right">Prix TTC</th><th>Depuis</th><th>Jusqu'au</th></tr></thead>
                <tbody className="divide-y divide-beige-200">
                  {d.data?.prices.filter((p) => p.item_id === it.id).map((p) => (
                    <tr key={p.id}><td className="py-1">{d.data?.lists.find((l) => l.id === p.price_list_id)?.name}</td>
                      <td className="text-right">{Number(p.price_ht).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} €</td>
                      <td className="text-right">{(Number(p.price_ht) * (1 + Number(it.vat_rate) / 100)).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €</td>
                      <td>{p.valid_from}</td><td>{p.valid_to ?? '—'}</td></tr>
                  ))}
                </tbody>
              </table>
              <div className="grid gap-2 sm:grid-cols-4">
                <select className="input" value={np.list} onChange={(e) => setNp({ ...np, list: e.target.value })}><option value="">Grille…</option>{d.data?.lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
                <input className="input" placeholder="Prix HT (€)" inputMode="decimal" value={np.price} onChange={(e) => setNp({ ...np, price: e.target.value })} />
                <input className="input" type="date" value={np.from} onChange={(e) => setNp({ ...np, from: e.target.value })} />
                <Button variant="secondary" busy={busy} onClick={() => void addPrice()}>Ajouter le prix</Button>
              </div>
            </section>
          ) : <p className="text-sm text-nuit/55">Enregistrez la prestation pour pouvoir saisir ses prix.</p>}
        </div>
      </Modal>
    </Card>
  )
}

/* ---------------------------- Automatisations ---------------------------- */
const AUTOMATIONS: Record<string, { what: string; who: string; param?: [string, string] }> = {
  devis_sans_reponse: { what: 'Alerte quand un devis envoyé reste sans réponse', who: 'Commercial', param: ['jours', 'après (jours)'] },
  relance_commerciale: { what: 'Rappel des relances prévues sur les demandes (date de prochaine action)', who: 'Commercial' },
  options_expiration: { what: 'Alerte avant l\'expiration des options (événements, réservations, groupes)', who: 'Commercial, réception' },
  rappel_paiements: { what: 'Échéances clients à encaisser et paiements en retard', who: 'Finance' },
  preparation_evenements: { what: 'Événements confirmés à préparer (fiche de fonction, tâches)', who: 'Direction', param: ['jours', 'à l\'avance (jours)'] },
  alerte_menage: { what: 'Suites non prêtes le jour d\'une arrivée', who: 'Ménage' },
  alerte_maintenance: { what: 'Tickets de maintenance urgents non traités', who: 'Technique' },
  anomalies_financieres: { what: 'Dépassements de budget, factures fournisseurs à échéance ou à valider', who: 'Finance' },
  revenue_management: { what: 'Photo du carnet de réservations et calcul des recommandations de prix', who: 'Direction', param: ['horizon_jours', 'horizon (jours)'] },
}

function AutomationSettings() {
  const { can } = useAuth()
  const d = useData(async () => {
    const [st, logs, ai] = await Promise.all([
      supabase.from('automation_settings').select('*').order('code'),
      supabase.from('automation_logs').select('*').order('started_at', { ascending: false }).limit(15),
      supabase.from('ai_interactions').select('question, answer_summary, model, created_at, profiles(full_name)').order('created_at', { ascending: false }).limit(20),
    ])
    return { settings: must(st), logs: must(logs), ai: (ai.data ?? []) as { question: string; answer_summary: string | null; model: string | null; created_at: string; profiles: { full_name: string } | null }[] }
  }, [])
  const [err, setErr] = useState<string | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function patch(code: string, p: { enabled?: boolean; params?: Record<string, unknown> }) {
    const { error } = await supabase.from('automation_settings').update(p).eq('code', code)
    if (error) setErr(humanError(error)); else { resetAiCache(); void d.reload() }
  }
  async function runNow() {
    setBusy(true); setErr(null); setResult(null)
    const { data, error } = await supabase.rpc('run_automations_now')
    setBusy(false)
    if (error) { setErr(humanError(error)); return }
    const r = (data ?? {}) as Record<string, number | string>
    setResult(r.erreur ? `Échec : ${r.erreur}` : Object.entries(r).map(([k, v]) => `${AUTOMATIONS[k]?.what.split(' ').slice(0, 4).join(' ') ?? k} : ${v}`).join(' · ') || 'Terminé : rien à signaler.')
    void d.reload()
  }

  const aiRow = d.data?.settings.find((x) => x.code === 'assistant_ia')
  return (
    <div className="space-y-5">
      <Card title="Assistant IA">
        <ErrorBox message={err ?? d.error} />
        {d.loading && !d.data ? <Loading /> : aiRow ? (
          <div className="space-y-3 text-sm">
            <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={aiRow.enabled} onChange={(e) => void patch('assistant_ia', { enabled: e.target.checked })} /> Activer l'assistant IA</label>
            <ul className="ml-5 list-disc text-nuit/75">
              <li>Lecture des factures fournisseurs (PDF, photo, XML) : les champs sont pré-remplis, la validation reste humaine.</li>
              <li>Brouillons de réponse aux demandes (CRM) : jamais envoyés automatiquement.</li>
              <li>Proposition de présentation pour les devis en brouillon.</li>
            </ul>
            <p className="text-xs text-nuit/60">Fonctionnement : le texte de la demande, vos espaces et votre catalogue sont transmis au service IA d'Anthropic (Claude), sans e-mail ni téléphone des clients. Il faut une clé API Anthropic enregistrée dans Supabase (Edge Functions › Secrets › <code>ANTHROPIC_API_KEY</code>) ; elle n'est jamais visible dans l'application. Chaque utilisation est notée dans le journal ci-dessous (conservé 90 jours). Pensez à mentionner ce traitement dans votre registre RGPD.</p>
          </div>
        ) : <p className="text-sm">Réglage introuvable.</p>}
      </Card>

      <Card title="Alertes automatiques" actions={<Button variant="secondary" busy={busy} onClick={() => void runNow()}>Lancer maintenant</Button>}>
        <p className="mb-3 text-sm text-nuit/60">Calculées chaque nuit vers 5 h 30. Elles ne font qu'alerter, créer des tâches ou des recommandations : aucune action irréversible, aucun e-mail envoyé aux clients. Les alertes apparaissent sous la cloche, pour les rôles concernés.</p>
        {result && <div className="mb-3 rounded bg-emerald-50 p-2 text-sm text-emerald-900">{result}</div>}
        {d.data && (
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Active</th><th>Alerte</th><th>Pour</th><th>Réglage</th></tr></thead>
            <tbody className="divide-y divide-beige-200">
              {d.data.settings.filter((x) => x.code !== 'assistant_ia' && x.code !== 'conservation_donnees' && x.code !== 'taxe_sejour').map((x) => {
                const info = AUTOMATIONS[x.code]
                const params = (x.params ?? {}) as Record<string, number>
                return (
                  <tr key={x.code}>
                    <td className="py-2"><input type="checkbox" checked={x.enabled} onChange={(e) => void patch(x.code, { enabled: e.target.checked })} /></td>
                    <td>{info?.what ?? x.label}</td>
                    <td className="text-nuit/60">{info?.who ?? ''}</td>
                    <td>{info?.param && <label className="flex items-center gap-1.5 text-xs">{info.param[1]}
                      <input className="input w-20 py-1" type="number" min={1} defaultValue={params[info.param[0]] ?? ''} onBlur={(e) => { const v = Number(e.target.value); if (v > 0 && v !== params[info.param![0]]) void patch(x.code, { params: { ...params, [info.param![0]]: v } }) }} /></label>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </Card>

      {(() => { const r = d.data?.settings.find((x) => x.code === 'taxe_sejour'); return r ? <TouristTaxCard row={r} onPatch={(p) => void patch('taxe_sejour', p)} /> : null })()}

      {can('gdpr.manage') && (() => { const r = d.data?.settings.find((x) => x.code === 'conservation_donnees'); return r ? <RetentionCard row={r} onPatch={(p) => void patch('conservation_donnees', p)} /> : null })()}

      <Card title="Journal">
        <div className="grid gap-5 lg:grid-cols-2">
          <div>
            <h3 className="mb-2 text-sm font-semibold">Exécutions de la routine</h3>
            {d.data?.logs.length === 0 ? <p className="text-sm text-nuit/50">Aucune exécution pour l'instant.</p> : (
              <ul className="divide-y divide-beige-200 text-sm">
                {d.data?.logs.map((l) => <li key={l.id} className="py-1.5"><span className={l.status === 'succes' ? 'text-emerald-700' : 'text-rose-700'}>{l.status === 'succes' ? '✓' : '✗'}</span> {new Date(l.started_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}
                  <span className="block text-xs text-nuit/55">{l.error_message ?? Object.entries((l.details ?? {}) as Record<string, number>).map(([k, v]) => `${k.replace(/_/g, ' ')} ${v}`).join(' · ')}</span></li>)}
              </ul>
            )}
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">Utilisations de l'IA</h3>
            {d.data?.ai.length === 0 ? <p className="text-sm text-nuit/50">Aucune utilisation.</p> : (
              <ul className="divide-y divide-beige-200 text-sm">
                {d.data?.ai.map((a, i) => <li key={i} className="py-1.5">{a.question}<span className="block text-xs text-nuit/55">{new Date(a.created_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} · {a.profiles?.full_name ?? ''}{a.answer_summary ? ` · ${a.answer_summary}` : ''}</span></li>)}
              </ul>
            )}
          </div>
        </div>
      </Card>
    </div>
  )
}

/* ------------------------------ Utilisateurs ------------------------------ */
const ROLE_INFO: [string, string, string][] = [
  ['admin', 'Administrateur', 'Tout, y compris les paramètres et les comptes'],
  ['direction', 'Direction', 'Pilotage, finances, revenue management, RGPD'],
  ['reception', 'Réception', 'Réservations, clients, planning, groupes'],
  ['commercial', 'Commercial', 'CRM, mariages, séminaires, devis'],
  ['housekeeping', 'Ménage', 'Tableau des suites à préparer'],
  ['technique', 'Technique', 'Maintenance'],
  ['finance', 'Finance', 'Factures, encaissements, compte d\'exploitation'],
]
type AuthInfo = { id: string; email: string; invited_at: string | null; confirmed_at: string | null; last_sign_in_at: string | null; banned_until: string | null }

async function adminUsers<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('admin-users', { body })
  if (error) {
    let msg = 'Le service de gestion des comptes ne répond pas.'
    try { const ctx = (error as { context?: Response }).context; if (ctx) { const j = await ctx.json(); if (j?.error) msg = j.error } } catch { /* non JSON */ }
    throw new Error(msg)
  }
  return data as T
}

function UsersSettings() {
  const { session } = useAuth()
  const me = session?.user.id
  const d = useData(async () => {
    const [p, r, m] = await Promise.all([
      supabase.from('profiles').select('id, full_name, email, active, created_at').order('full_name'),
      supabase.from('user_roles').select('user_id, role'),
      supabase.rpc('mfa_status'),
    ])
    const mfa = new Set(((m.data ?? []) as { user_id: string; enabled: boolean }[]).filter((x) => x.enabled).map((x) => x.user_id))
    let info: AuthInfo[] = []
    let infoError: string | null = null
    try { info = await adminUsers<AuthInfo[]>({ action: 'list' }) } catch (e) { infoError = (e as Error).message }
    return { profiles: must(p), roles: must(r) as { user_id: string; role: string }[], info, infoError, mfa }
  }, [])
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [inviting, setInviting] = useState(false)
  const [f, setF] = useState({ full_name: '', email: '', roles: [] as string[] })

  async function toggleRole(userId: string, role: string, has: boolean) {
    setErr(null); setBusy(`${userId}${role}`)
    const res = has
      ? await supabase.from('user_roles').delete().eq('user_id', userId).eq('role', role as Enums<'app_role'>)
      : await supabase.from('user_roles').insert({ user_id: userId, role: role as Enums<'app_role'>, granted_by: me })
    setBusy(null)
    if (res.error) setErr(humanError(res.error)); else void d.reload()
  }
  async function setActive(userId: string, active: boolean, name: string) {
    if (!active && !confirm(`Désactiver le compte de ${name} ? La personne ne pourra plus se connecter. Vous pourrez le réactiver à tout moment.`)) return
    setErr(null); setBusy(userId)
    try { await adminUsers({ action: 'set_active', user_id: userId, active }); setMsg(active ? `${name} peut de nouveau se connecter.` : `Le compte de ${name} est désactivé.`) } catch (e) { setErr((e as Error).message) }
    setBusy(null); void d.reload()
  }
  async function resend(email: string) {
    setErr(null); setBusy(email)
    try {
      const r = await adminUsers<{ sent: string }>({ action: 'resend', email })
      setMsg(r.sent === 'invite' ? `Invitation renvoyée à ${email}.` : `Lien de changement de mot de passe envoyé à ${email}.`)
    } catch (e) { setErr((e as Error).message) }
    setBusy(null)
  }
  async function invite() {
    setErr(null); setBusy('invite')
    try {
      await adminUsers({ action: 'invite', ...f })
      setMsg(`Invitation envoyée à ${f.email}. La personne reçoit un e-mail pour choisir son mot de passe.`)
      setInviting(false); setF({ full_name: '', email: '', roles: [] }); void d.reload()
    } catch (e) { setErr((e as Error).message) }
    setBusy(null)
  }

  const fmt = (s: string | null) => (s ? new Date(s).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—')
  return (
    <Card title="Utilisateurs et rôles" actions={<Button onClick={() => { setInviting(true); setErr(null) }}>Inviter une personne</Button>}>
      <p className="mb-3 text-sm text-nuit/60">Chaque personne ne voit que ce que ses rôles autorisent. Cliquez sur un rôle pour l'ajouter ou le retirer : le changement s'applique à sa prochaine page.</p>
      {msg && <div className="mb-3 rounded bg-emerald-50 p-2 text-sm text-emerald-900">{msg}</div>}
      <ErrorBox message={err ?? d.error} />
      {d.data?.infoError && <p className="mb-2 text-xs text-amber-800">Statut des invitations indisponible : {d.data.infoError}</p>}
      {d.loading && !d.data ? <Loading /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Personne</th><th>Rôles</th><th>Statut</th><th>Dernière connexion</th><th>Double auth.</th><th /></tr></thead>
            <tbody className="divide-y divide-beige-200">
              {d.data?.profiles.map((p) => {
                const mine = d.data!.roles.filter((r) => r.user_id === p.id).map((r) => r.role)
                const info = d.data!.info.find((i) => i.id === p.id)
                const pending = info && !info.confirmed_at
                const self = p.id === me
                return (
                  <tr key={p.id} className={p.active ? '' : 'opacity-60'}>
                    <td className="py-2 pr-2"><div className="font-medium">{p.full_name || '—'}{self && <span className="ml-1 text-xs text-nuit/50">(vous)</span>}</div><div className="text-xs text-nuit/55">{p.email}</div></td>
                    <td className="pr-2">
                      <div className="flex flex-wrap gap-1">
                        {ROLE_INFO.map(([code, label, help]) => {
                          const has = mine.includes(code)
                          const locked = self && code === 'admin'
                          return <button key={code} title={locked ? 'Vous ne pouvez pas retirer votre propre rôle administrateur' : help} disabled={locked || busy === `${p.id}${code}` || !p.active}
                            onClick={() => void toggleRole(p.id, code, has)}
                            className={`rounded-full border px-2 py-0.5 text-xs ${has ? 'border-nuit bg-nuit text-ivoire' : 'border-beige-400 text-nuit/60 hover:bg-casse'} disabled:cursor-not-allowed`}>{label}</button>
                        })}
                      </div>
                      {mine.length === 0 && p.active && <div className="mt-1 text-xs text-amber-800">Aucun rôle : la personne ne voit rien.</div>}
                    </td>
                    <td className="whitespace-nowrap">{!p.active ? <Badge className="bg-rose-100 text-rose-900">Désactivé</Badge> : pending ? <Badge className="bg-amber-100 text-amber-900">Invitation envoyée</Badge> : <Badge className="bg-emerald-100 text-emerald-900">Actif</Badge>}</td>
                    <td className="whitespace-nowrap text-xs text-nuit/60">{fmt(info?.last_sign_in_at ?? null)}</td>
                    <td className="text-xs">{d.data?.mfa.has(p.id) ? <span className="text-emerald-700">✓ activée</span> : <span className="text-nuit/45">non</span>}</td>
                    <td className="whitespace-nowrap text-right">
                      {p.active && p.email && <Button variant="ghost" busy={busy === p.email} onClick={() => void resend(p.email!)}>{pending ? 'Renvoyer l\'invitation' : 'Lien mot de passe'}</Button>}
                      {!self && <Button variant="ghost" className={p.active ? 'text-rose-700' : ''} busy={busy === p.id} onClick={() => void setActive(p.id, !p.active, p.full_name || p.email || '')}>{p.active ? 'Désactiver' : 'Réactiver'}</Button>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={inviting} onClose={() => setInviting(false)} title="Inviter une personne"
        footer={<><Button variant="secondary" onClick={() => setInviting(false)}>Annuler</Button><Button busy={busy === 'invite'} onClick={() => void invite()}>Envoyer l'invitation</Button></>}>
        <div className="space-y-3">
          <ErrorBox message={err} />
          <Field label="Nom et prénom *"><input className="input" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></Field>
          <Field label="E-mail *"><input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <div><span className="label">Rôles *</span>
            <div className="space-y-1">{ROLE_INFO.map(([code, label, help]) => (
              <label key={code} className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={f.roles.includes(code)} onChange={(e) => setF({ ...f, roles: e.target.checked ? [...f.roles, code] : f.roles.filter((x) => x !== code) })} />
                <span><b>{label}</b> <span className="text-nuit/60">– {help}</span></span></label>
            ))}</div>
          </div>
          <p className="text-xs text-nuit/55">La personne reçoit un e-mail de Supabase avec un lien pour choisir son mot de passe. Pensez à vérifier ses courriers indésirables.</p>
        </div>
      </Modal>
    </Card>
  )
}

// RGPD – durées de conservation : repérage des fiches inactives, anonymisation sur décision humaine
function RetentionCard({ row, onPatch }: { row: { enabled: boolean; params: unknown }; onPatch: (p: { enabled?: boolean; params?: Record<string, unknown> }) => void }) {
  const params = (row.params ?? {}) as Record<string, number>
  const list = useData(async () => must(await supabase.rpc('retention_candidates')) as { kind: string; id: string; name: string; last_activity: string }[], [row.params])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  async function run() {
    if (!confirm(`Anonymiser définitivement ${list.data?.length ?? 0} fiche(s) ? Les noms, coordonnées et notes seront effacés ; les factures restent conservées. Cette action est irréversible.`)) return
    setBusy(true); setMsg(null)
    const { data, error } = await supabase.rpc('anonymize_expired')
    setBusy(false)
    setMsg(error ? humanError(error) : `${data ?? 0} fiche(s) anonymisée(s).`)
    void list.reload()
  }
  const num = (k: string, label: string) => (
    <label className="flex items-center gap-1.5">{label}
      <input className="input w-16 py-1" type="number" min={1} max={10} defaultValue={params[k] ?? 3}
        onBlur={(e) => { const v = Number(e.target.value); if (v >= 1 && v !== params[k]) onPatch({ params: { ...params, [k]: v } }) }} /> ans</label>
  )
  return (
    <Card title="Conservation des données (RGPD)" actions={list.data && list.data.length > 0 ? <Button variant="danger" busy={busy} onClick={() => void run()}>Anonymiser ({list.data.length})</Button> : undefined}>
      <div className="space-y-3 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={row.enabled} onChange={(e) => onPatch({ enabled: e.target.checked })} /> Alerte chaque lundi quand des fiches dépassent la durée</label>
        <div className="flex flex-wrap gap-4">{num('clients_annees', 'Clients : après')}{num('prospects_annees', 'Contacts et prospects : après')}</div>
        <p className="text-xs text-nuit/60">Durée comptée depuis le dernier séjour ou le dernier échange. 3 ans est la durée usuelle recommandée par la CNIL ; à valider par le responsable. Rien n'est effacé sans clic sur « Anonymiser ». Les factures restent conservées 10 ans (obligation comptable).</p>
        <ErrorBox message={list.error} />
        {msg && <div className="rounded bg-emerald-50 p-2 text-emerald-900">{msg}</div>}
        {list.data && (list.data.length === 0 ? <p className="text-nuit/55">Aucune fiche ne dépasse la durée de conservation.</p> : (
          <ul className="max-h-60 divide-y divide-beige-200 overflow-auto">
            {list.data.map((c) => <li key={c.id} className="flex justify-between py-1.5"><span>{c.name || '(sans nom)'} <span className="text-xs text-nuit/55">· {c.kind}</span></span><span className="text-xs text-nuit/55">dernière activité {new Date(c.last_activity).toLocaleDateString('fr-FR')}</span></li>)}
          </ul>
        ))}
      </div>
    </Card>
  )
}

// Taxe de séjour : ajoutée automatiquement aux séjours (tarif fixe ou pourcentage plafonné pour un hébergement non classé)
function TouristTaxCard({ row, onPatch }: { row: { enabled: boolean; params: unknown }; onPatch: (p: { enabled?: boolean; params?: Record<string, unknown> }) => void }) {
  const params = (row.params ?? {}) as Record<string, number | string>
  const mode = params.mode === 'pourcentage' ? 'pourcentage' : 'fixe'
  const num = (k: string, label: string, unit: string) => (
    <label className="flex items-center gap-2">{label}
      <input className="input w-24 py-1" inputMode="decimal" defaultValue={String(params[k] ?? '').replace('.', ',')}
        onBlur={(e) => { const v = Number(e.target.value.replace(',', '.')); if (v >= 0 && v !== Number(params[k])) onPatch({ params: { ...params, [k]: v } }) }} /> {unit}</label>
  )
  return (
    <Card title="Taxe de séjour">
      <div className="space-y-3 text-sm">
        <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={row.enabled} onChange={(e) => onPatch({ enabled: e.target.checked })} /> Ajouter automatiquement la taxe de séjour aux séjours</label>
        <label className="flex items-center gap-2">Mode de calcul
          <select className="input w-auto py-1" value={mode} onChange={(e) => onPatch({ params: { ...params, mode: e.target.value } })}>
            <option value="pourcentage">Hébergement non classé : pourcentage du prix, plafonné</option>
            <option value="fixe">Tarif fixe par adulte et par nuit (classé, chambres d'hôtes)</option>
          </select></label>
        {mode === 'pourcentage' ? (
          <div className="flex flex-wrap gap-4">{num('taux', 'Taux', '% du prix HT par personne')}{num('plafond', 'Plafond', '€ par adulte et par nuit')}</div>
        ) : num('tarif', 'Tarif', '€ par adulte et par nuit')}
        <p className="text-xs text-nuit/60">Montants à saisir taxes départementale et régionale comprises (Carignan-de-Bordeaux, non classé : 5,76 % plafonné à 4,32 €). Les mineurs sont exonérés ; en mode pourcentage, le prix de la nuit est divisé par tous les occupants, enfants compris. La ligne apparaît dans la réservation (Extras et taxe de séjour) dès la confirmation, se met à jour si les dates, le prix ou le nombre de personnes changent, puis figure sur la facture sans TVA. À l'activation ou au changement de réglage, les séjours en cours et à venir sont recalculés.</p>
      </div>
    </Card>
  )
}
