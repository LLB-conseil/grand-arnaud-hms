import { useState } from 'react'
import { Plus } from 'lucide-react'
import { supabase, type Enums, type Tables } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { fmtDate } from '../lib/format'
import { EVENT_CATEGORY, IMPACT, ISO_DAYS, SEASON_LEVEL } from '../lib/revenue'
import { Badge, Button, Card, Empty, ErrorBox, Field, Loading, Modal } from './ui'

export default function RevenueSettings() {
  return (
    <div className="space-y-5">
      <PricingRules />
      <Seasons />
      <RoomPricing />
      <Targets />
      <LocalEvents />
      <RatePlans />
      <HistoryImport />
    </div>
  )
}

const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')))

/* ------------------------- Règles du moteur ------------------------- */
function PricingRules() {
  const { can, establishment } = useAuth()
  const write = can('revenue.write')
  const d = useData(async () => {
    const [rules, types, plans] = await Promise.all([
      supabase.from('pricing_rules').select('*'),
      supabase.from('room_types').select('id, name').order('sort_order'),
      supabase.from('rate_plans').select('id, name').eq('active', true).order('code'),
    ])
    return { rules: must(rules) as Tables<'pricing_rules'>[], types: must(types), plans: must(plans) }
  }, [])
  const [edit, setEdit] = useState<Tables<'pricing_rules'> | 'new' | null>(null)
  const r = edit && edit !== 'new' ? edit : null
  const ev = (r?.event_uplift_pct ?? { faible: 0, moyen: 5, fort: 12, tres_fort: 20 }) as Record<string, number>
  const init = () => ({
    room_type_id: r?.room_type_id ?? d.data?.types[0]?.id ?? '', plan: r?.reference_rate_plan_id ?? '',
    base: r ? String(r.base_price_ttc) : '', min: r ? String(r.min_price_ttc) : '', max: r ? String(r.max_price_ttc) : '',
    weekend_days: r?.weekend_days ?? [5, 6], weekend: String(r?.weekend_uplift_pct ?? 0),
    ev_faible: String(ev.faible ?? 0), ev_moyen: String(ev.moyen ?? 5), ev_fort: String(ev.fort ?? 12), ev_tres_fort: String(ev.tres_fort ?? 20),
    high_thr: String(Math.round(Number(r?.high_occ_threshold ?? 0.7) * 100)), high_up: String(r?.high_occ_uplift_pct ?? 10),
    vhigh_thr: String(Math.round(Number(r?.very_high_occ_threshold ?? 0.85) * 100)), vhigh_up: String(r?.very_high_occ_uplift_pct ?? 18),
    pickup_up: String(r?.pickup_uplift_pct ?? 5), pickup_rooms: String(r?.pickup_trigger_rooms ?? 2),
    low_days: String(r?.low_demand_lead_days ?? 14), low_occ: String(Math.round(Number(r?.low_demand_occ ?? 0.3) * 100)), low_disc: String(r?.low_demand_discount_pct ?? 8),
    rounding: String(r?.rounding_step ?? 5), min_change: String(r?.min_change_eur ?? 5), active: r?.active ?? true,
  })
  const [f, setF] = useState(init)
  const [k, setK] = useState('')
  const kk = edit === null ? '' : r?.id ?? 'new'
  if (kk !== k) { setK(kk); if (edit) setF(init()) }
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function save() {
    const base = num(f.base), min = num(f.min), max = num(f.max)
    if (!establishment || !f.room_type_id || !f.plan || base === null || min === null || max === null) { setErr('Type, plan de référence, prix de base, plancher et plafond sont obligatoires.'); return }
    if (!(min <= base && base <= max)) { setErr('Il faut plancher ≤ prix de base ≤ plafond.'); return }
    setBusy(true); setErr(null)
    const row = {
      room_type_id: f.room_type_id, reference_rate_plan_id: f.plan, base_price_ttc: base, min_price_ttc: min, max_price_ttc: max,
      weekend_days: f.weekend_days, weekend_uplift_pct: num(f.weekend) ?? 0,
      event_uplift_pct: { faible: num(f.ev_faible) ?? 0, moyen: num(f.ev_moyen) ?? 0, fort: num(f.ev_fort) ?? 0, tres_fort: num(f.ev_tres_fort) ?? 0 },
      high_occ_threshold: (num(f.high_thr) ?? 70) / 100, high_occ_uplift_pct: num(f.high_up) ?? 0,
      very_high_occ_threshold: (num(f.vhigh_thr) ?? 85) / 100, very_high_occ_uplift_pct: num(f.vhigh_up) ?? 0,
      pickup_uplift_pct: num(f.pickup_up) ?? 0, pickup_trigger_rooms: num(f.pickup_rooms) ?? 2,
      low_demand_lead_days: num(f.low_days) ?? 14, low_demand_occ: (num(f.low_occ) ?? 30) / 100, low_demand_discount_pct: num(f.low_disc) ?? 0,
      rounding_step: num(f.rounding) ?? 5, min_change_eur: num(f.min_change) ?? 5, active: f.active,
    }
    const res = r ? await supabase.from('pricing_rules').update(row).eq('id', r.id) : await supabase.from('pricing_rules').insert({ ...row, establishment_id: establishment.id })
    setBusy(false)
    if (res.error) setErr(humanError(res.error)); else { setEdit(null); void d.reload() }
  }

  const name = (list: { id: string; name: string }[] | undefined, id: string) => list?.find((x) => x.id === id)?.name ?? '—'
  return (
    <Card title="Règles de recommandation" actions={write && <Button variant="secondary" onClick={() => setEdit('new')}><Plus size={15} /> Ajouter une règle</Button>}>
      <p className="mb-3 text-sm text-nuit/60">Le moteur part du prix de base, applique la saison puis des ajustements (week-end, événements, occupation, rythme des réservations), arrondit et reste entre le plancher et le plafond. Chaque recommandation affiche son calcul et doit être acceptée par une personne. Aucune valeur n'est préremplie : c'est votre stratégie.</p>
      <ErrorBox message={d.error} />
      {d.loading && !d.data ? <Loading /> : d.data?.rules.length === 0 ? <Empty>Aucune règle : le moteur ne produit pas de recommandation tant que vous n'avez pas défini prix de base, plancher et plafond.</Empty> : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Type</th><th>Plan de référence</th><th className="text-right">Plancher</th><th className="text-right">Base</th><th className="text-right">Plafond</th><th>Active</th></tr></thead>
          <tbody className="divide-y divide-beige-200">
            {d.data?.rules.map((x) => (
              <tr key={x.id} className="cursor-pointer hover:bg-casse" onClick={() => setEdit(x)}>
                <td className="py-2">{name(d.data?.types, x.room_type_id)}</td><td>{name(d.data?.plans, x.reference_rate_plan_id)}</td>
                <td className="text-right">{Number(x.min_price_ttc)} €</td><td className="text-right font-medium">{Number(x.base_price_ttc)} €</td><td className="text-right">{Number(x.max_price_ttc)} €</td>
                <td>{x.active ? 'Oui' : 'Non'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} wide title={r ? 'Règle de recommandation' : 'Nouvelle règle'}
        footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Annuler</Button>{write && <Button busy={busy} onClick={() => void save()}>Enregistrer</Button>}</>}>
        <div className="space-y-4">
          <ErrorBox message={err} />
          <div className="grid gap-3 sm:grid-cols-5">
            <Field label="Type de chambre"><select className="input" value={f.room_type_id} onChange={(e) => setF({ ...f, room_type_id: e.target.value })}>{d.data?.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
            <Field label="Plan de référence"><select className="input" value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })}><option value="">—</option>{d.data?.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
            <Field label="Plancher TTC *"><input className="input" inputMode="decimal" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} /></Field>
            <Field label="Prix de base TTC *"><input className="input" inputMode="decimal" value={f.base} onChange={(e) => setF({ ...f, base: e.target.value })} /></Field>
            <Field label="Plafond TTC *"><input className="input" inputMode="decimal" value={f.max} onChange={(e) => setF({ ...f, max: e.target.value })} /></Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="sm:col-span-3"><span className="label">Nuits de week-end</span>
              <div className="flex flex-wrap gap-1.5">{ISO_DAYS.map(([n, l]) => <button key={n} type="button" onClick={() => setF({ ...f, weekend_days: f.weekend_days.includes(n) ? f.weekend_days.filter((x) => x !== n) : [...f.weekend_days, n] })} className={`rounded border px-2.5 py-1 text-sm ${f.weekend_days.includes(n) ? 'border-nuit bg-nuit text-ivoire' : 'border-beige-400'}`}>{l}</button>)}</div></div>
            <Field label="Hausse week-end (%)"><input className="input" inputMode="decimal" value={f.weekend} onChange={(e) => setF({ ...f, weekend: e.target.value })} /></Field>
          </div>
          <div><span className="label">Hausse selon l'impact des événements (%)</span>
            <div className="grid grid-cols-4 gap-3">
              {(['faible', 'moyen', 'fort', 'tres_fort'] as const).map((lv) => <Field key={lv} label={IMPACT[lv].label}><input className="input" inputMode="decimal" value={f[`ev_${lv}`]} onChange={(e) => setF({ ...f, [`ev_${lv}`]: e.target.value })} /></Field>)}
            </div></div>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Occupation forte dès (%)"><input className="input" inputMode="decimal" value={f.high_thr} onChange={(e) => setF({ ...f, high_thr: e.target.value })} /></Field>
            <Field label="… hausse (%)"><input className="input" inputMode="decimal" value={f.high_up} onChange={(e) => setF({ ...f, high_up: e.target.value })} /></Field>
            <Field label="Très forte dès (%)"><input className="input" inputMode="decimal" value={f.vhigh_thr} onChange={(e) => setF({ ...f, vhigh_thr: e.target.value })} /></Field>
            <Field label="… hausse (%)"><input className="input" inputMode="decimal" value={f.vhigh_up} onChange={(e) => setF({ ...f, vhigh_up: e.target.value })} /></Field>
            <Field label="Pickup : dès N chambres en 7 j"><input className="input" type="number" min={1} value={f.pickup_rooms} onChange={(e) => setF({ ...f, pickup_rooms: e.target.value })} /></Field>
            <Field label="… hausse (%)"><input className="input" inputMode="decimal" value={f.pickup_up} onChange={(e) => setF({ ...f, pickup_up: e.target.value })} /></Field>
            <Field label="Demande faible : à J-"><input className="input" type="number" min={0} value={f.low_days} onChange={(e) => setF({ ...f, low_days: e.target.value })} /></Field>
            <Field label="… si occupation < (%)"><input className="input" inputMode="decimal" value={f.low_occ} onChange={(e) => setF({ ...f, low_occ: e.target.value })} /></Field>
            <Field label="… baisse (%)"><input className="input" inputMode="decimal" value={f.low_disc} onChange={(e) => setF({ ...f, low_disc: e.target.value })} /></Field>
            <Field label="Arrondi (€)"><input className="input" inputMode="decimal" value={f.rounding} onChange={(e) => setF({ ...f, rounding: e.target.value })} /></Field>
            <Field label="Écart minimum (€)" hint="En dessous, pas de recommandation"><input className="input" inputMode="decimal" value={f.min_change} onChange={(e) => setF({ ...f, min_change: e.target.value })} /></Field>
            <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Règle active</label>
          </div>
          <p className="text-xs text-nuit/55">Les valeurs proposées par défaut (5 %, 70 %…) sont de simples points de départ du formulaire : ajustez-les à votre stratégie avant d'enregistrer.</p>
        </div>
      </Modal>
    </Card>
  )
}

/* ------------------------------ Saisons ------------------------------ */
function Seasons() {
  const { can, establishment } = useAuth()
  const write = can('revenue.write')
  const d = useData(async () => must(await supabase.from('seasons').select('*').order('start_date')) as Tables<'seasons'>[], [])
  const [f, setF] = useState({ name: '', level: 'haute', start: '', end: '', factor: '1' })
  const [err, setErr] = useState<string | null>(null)
  async function add() {
    const factor = num(f.factor)
    if (!establishment || !f.name.trim() || !f.start || !f.end || !factor || factor <= 0) { setErr('Nom, dates et coefficient (> 0) obligatoires.'); return }
    const { error } = await supabase.from('seasons').insert({ establishment_id: establishment.id, name: f.name.trim(), level: f.level, start_date: f.start, end_date: f.end, price_factor: factor })
    if (error) setErr(humanError(error)); else { setErr(null); setF({ name: '', level: 'haute', start: '', end: '', factor: '1' }); void d.reload() }
  }
  async function patch(id: string, p: Partial<Tables<'seasons'>>) {
    const { error } = await supabase.from('seasons').update(p).eq('id', id)
    if (error) setErr(humanError(error)); else void d.reload()
  }
  async function del(id: string) {
    if (!confirm('Supprimer cette saison ?')) return
    const { error } = await supabase.from('seasons').delete().eq('id', id)
    if (error) setErr(humanError(error)); else void d.reload()
  }
  return (
    <Card title="Saisons">
      <p className="mb-3 text-sm text-nuit/60">Prix de la suite de référence = prix de base × coefficient de la saison, +12 % les nuits de vendredi et samedi, + la hausse des dates spéciales. Le minimum et le maximum de la saison bornent aussi les recommandations. Les saisons ne peuvent pas se chevaucher.</p>
      <ErrorBox message={err ?? d.error} />
      {d.loading && !d.data ? <Loading /> : (
        <table className="mb-3 w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Saison</th><th>Niveau</th><th>Du</th><th>Au</th><th className="text-right">Coefficient</th><th className="text-right">Min €</th><th className="text-right">Max €</th><th /></tr></thead>
          <tbody className="divide-y divide-beige-200">
            {d.data?.map((s) => <tr key={s.id} title={s.notes ?? ''}><td className="py-1.5 font-medium">{s.name}{s.notes && <span className="block text-xs font-normal text-nuit/55">{s.notes}</span>}</td><td>{SEASON_LEVEL[s.level]}</td><td>{fmtDate(s.start_date)}</td><td>{fmtDate(s.end_date)}</td>
              {(['price_factor', 'min_price_ttc', 'max_price_ttc'] as const).map((k) => (
                <td key={k} className="text-right">{write ? <input className="input w-20 py-1 text-right" inputMode="decimal" defaultValue={s[k] == null ? '' : String(s[k]).replace('.', ',')}
                  onBlur={(e) => { const v = num(e.target.value); if (v !== (s[k] == null ? null : Number(s[k])) && (k !== 'price_factor' || (v ?? 0) > 0)) void patch(s.id, { [k]: v }) }} />
                  : (s[k] == null ? '—' : String(s[k]).replace('.', ','))}</td>
              ))}
              <td className="text-right">{write && <button className="text-xs text-nuit/50 hover:text-rose-700" onClick={() => void del(s.id)}>Supprimer</button>}</td></tr>)}
            {d.data?.length === 0 && <tr><td colSpan={6} className="py-4 text-center text-nuit/50">Aucune saison.</td></tr>}
          </tbody>
        </table>
      )}
      {write && <div className="grid gap-2 sm:grid-cols-6">
        <input className="input sm:col-span-2" placeholder="Nom (ex. Haute saison 2027)" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <select className="input" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}>{Object.entries(SEASON_LEVEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <input className="input" type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />
        <input className="input" type="date" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />
        <div className="flex gap-2"><input className="input w-20" inputMode="decimal" title="Coefficient" value={f.factor} onChange={(e) => setF({ ...f, factor: e.target.value })} /><Button variant="secondary" onClick={() => void add()}>Ajouter</Button></div>
      </div>}
    </Card>
  )
}

/* ------------------------- Événements de demande ------------------------- */
function LocalEvents() {
  const { can, establishment } = useAuth()
  const write = can('revenue.write')
  const d = useData(async () => must(await supabase.from('local_events').select('*').gte('end_date', new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)).order('start_date')) as Tables<'local_events'>[], [])
  const blank = { name: '', category: 'bordeaux', start: '', end: '', impact: 'moyen', demand: '', url: '', notes: '' }
  const [f, setF] = useState(blank)
  const [open, setOpen] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  async function add() {
    if (!establishment || !f.name.trim() || !f.start) { setErr('Nom et date de début obligatoires.'); return }
    const { error } = await supabase.from('local_events').insert({
      establishment_id: establishment.id, name: f.name.trim(), category: f.category, start_date: f.start, end_date: f.end || f.start,
      impact: f.impact as Enums<'impact_level'>, estimated_demand: f.demand || null, source_url: f.url || null, notes: f.notes || null,
    })
    if (error) setErr(humanError(error)); else { setErr(null); setF(blank); setOpen(false); void d.reload() }
  }
  async function del(id: string) {
    const { error } = await supabase.from('local_events').delete().eq('id', id)
    if (error) setErr(humanError(error)); else void d.reload()
  }
  return (
    <Card title="Événements qui influencent la demande" actions={write && <Button variant="secondary" onClick={() => setOpen(true)}><Plus size={15} /> Ajouter</Button>}>
      <p className="mb-3 text-sm text-nuit/60">Vinexpo, Bordeaux Fête le Vin, congrès, matchs, vacances, ponts… Saisis à la main avec leur source : rien n'est récupéré automatiquement.</p>
      <ErrorBox message={err ?? d.error} />
      {d.loading && !d.data ? <Loading /> : d.data?.length === 0 ? <Empty>Aucun événement à venir.</Empty> : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Événement</th><th>Type</th><th>Dates</th><th>Impact</th><th>Source</th><th /></tr></thead>
          <tbody className="divide-y divide-beige-200">
            {d.data?.map((e) => <tr key={e.id}><td className="py-1.5 font-medium">{e.name}{e.estimated_demand && <span className="block text-xs font-normal text-nuit/55">{e.estimated_demand}</span>}</td>
              <td>{EVENT_CATEGORY[e.category]}</td><td>{fmtDate(e.start_date)}{e.end_date !== e.start_date && ` → ${fmtDate(e.end_date)}`}</td>
              <td><Badge className={IMPACT[e.impact].cls}>{IMPACT[e.impact].label}</Badge></td>
              <td className="text-xs">{e.source_url ? <a className="underline" href={e.source_url} target="_blank" rel="noreferrer">{e.source}</a> : e.source}</td>
              <td className="text-right">{write && !e.event_id && <button className="text-xs text-nuit/50 hover:text-rose-700" onClick={() => void del(e.id)}>Supprimer</button>}</td></tr>)}
          </tbody>
        </table>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Nouvel événement"
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Annuler</Button><Button onClick={() => void add()}>Enregistrer</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><ErrorBox message={err} /></div>
          <div className="sm:col-span-2"><Field label="Nom *"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field></div>
          <Field label="Type"><select className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{Object.entries(EVENT_CATEGORY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field label="Impact attendu"><select className="input" value={f.impact} onChange={(e) => setF({ ...f, impact: e.target.value })}>{Object.entries(IMPACT).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
          <Field label="Du *"><input className="input" type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
          <Field label="Au (inclus)"><input className="input" type="date" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
          <Field label="Demande estimée"><input className="input" placeholder="ex. 40 000 visiteurs" value={f.demand} onChange={(e) => setF({ ...f, demand: e.target.value })} /></Field>
          <Field label="Lien source"><input className="input" type="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Field label="Notes"><input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>
        </div>
      </Modal>
    </Card>
  )
}

/* --------------------------- Plans tarifaires --------------------------- */
function RatePlans() {
  const { can } = useAuth()
  const write = can('revenue.write') || can('settings.admin')
  const d = useData(async () => must(await supabase.from('rate_plans').select('*').order('code')) as Tables<'rate_plans'>[], [])
  const [err, setErr] = useState<string | null>(null)
  async function patch(id: string, p: Partial<Tables<'rate_plans'>>) {
    const { error } = await supabase.from('rate_plans').update(p).eq('id', id)
    if (error) setErr(humanError(error)); else void d.reload()
  }
  return (
    <Card title="Plans tarifaires">
      <p className="mb-3 text-sm text-nuit/60">Un plan dérivé suit automatiquement son plan parent (ex. non remboursable = flexible − 10 %) lors des modifications par période.</p>
      <ErrorBox message={err ?? d.error} />
      {d.loading && !d.data ? <Loading /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Plan</th><th>Dérivé de</th><th>Écart (%)</th><th>Petit-déj. inclus</th><th>Acompte (%)</th><th>Annulation gratuite (jours avant)</th><th>Conditions d'annulation</th><th>Actif</th></tr></thead>
            <tbody className="divide-y divide-beige-200">
              {d.data?.map((p) => (
                <tr key={p.id}>
                  <td className="py-1.5 font-medium">{p.name}</td>
                  <td><select className="input w-36 py-1" disabled={!write} value={p.derived_from ?? ''} onChange={(e) => void patch(p.id, { derived_from: e.target.value || null, derived_pct: e.target.value ? (p.derived_pct ?? 0) : null })}>
                    <option value="">—</option>{d.data?.filter((x) => x.id !== p.id && !x.derived_from).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></td>
                  <td><input className="input w-20 py-1" disabled={!write || !p.derived_from} inputMode="decimal" defaultValue={p.derived_pct ?? ''} onBlur={(e) => { const v = num(e.target.value); if (v !== (p.derived_pct == null ? null : Number(p.derived_pct))) void patch(p.id, { derived_pct: v }) }} /></td>
                  <td><input type="checkbox" disabled={!write} checked={p.includes_breakfast} onChange={(e) => void patch(p.id, { includes_breakfast: e.target.checked })} /></td>
                  <td><input className="input w-20 py-1" disabled={!write} inputMode="decimal" defaultValue={p.deposit_pct} onBlur={(e) => { const v = num(e.target.value) ?? 0; if (v !== Number(p.deposit_pct)) void patch(p.id, { deposit_pct: v }) }} /></td>
                  <td><input className="input w-20 py-1" disabled={!write} type="number" min={0} defaultValue={p.cancellation_days ?? ''} onBlur={(e) => { const v = num(e.target.value); if (v !== p.cancellation_days) void patch(p.id, { cancellation_days: v }) }} /></td>
                  <td><input className="input py-1" disabled={!write} defaultValue={p.cancellation_policy ?? ''} onBlur={(e) => { if (e.target.value !== (p.cancellation_policy ?? '')) void patch(p.id, { cancellation_policy: e.target.value || null }) }} /></td>
                  <td><input type="checkbox" disabled={!write} checked={p.active} onChange={(e) => void patch(p.id, { active: e.target.checked })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

/* -------------------------- Historique N-1 -------------------------- */
function HistoryImport() {
  const { can, establishment } = useAuth()
  const [text, setText] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const count = useData(async () => (await supabase.from('historical_performance').select('stay_date', { count: 'exact', head: true })).count ?? 0, [])
  if (!can('revenue.write')) return null

  async function importCsv() {
    if (!establishment) return
    setErr(null); setMsg(null)
    const rows: { establishment_id: string; stay_date: string; rooms_available: number; rooms_sold: number; room_revenue_ht: number; source: string }[] = []
    const bad: number[] = []
    text.split(/\r?\n/).forEach((line, i) => {
      const t = line.trim()
      if (!t || /^date/i.test(t)) return
      const c = t.split(/[;\t]/).map((x) => x.trim())
      const m = c[0]?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
      const date = m ? `${m[3]}-${m[2]}-${m[1]}` : c[0]
      const avail = Number(c[1]), sold = Number(c[2]), rev = Number((c[3] ?? '').replace(/\s/g, '').replace(',', '.'))
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || !Number.isInteger(avail) || !Number.isInteger(sold) || !Number.isFinite(rev) || sold > avail || sold < 0) { bad.push(i + 1); return }
      rows.push({ establishment_id: establishment.id, stay_date: date, rooms_available: avail, rooms_sold: sold, room_revenue_ht: rev, source: 'import' })
    })
    if (bad.length) { setErr(`Lignes illisibles : ${bad.slice(0, 15).join(', ')}${bad.length > 15 ? '…' : ''}. Format attendu : date;chambres disponibles;chambres vendues;CA hébergement HT`); return }
    if (!rows.length) { setErr('Rien à importer.'); return }
    setBusy(true)
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await supabase.from('historical_performance').upsert(rows.slice(i, i + 500), { onConflict: 'establishment_id,stay_date' })
      if (error) { setBusy(false); setErr(humanError(error)); return }
    }
    setBusy(false); setText(''); setMsg(`${rows.length} jour(s) importé(s).`); void count.reload()
  }

  return (
    <Card title="Historique des années précédentes">
      <p className="mb-2 text-sm text-nuit/60">Pour comparer à N-1 tant que le logiciel n'a pas un an de données. Collez un tableau (Excel ou CSV), une ligne par nuit : <code>date;chambres disponibles;chambres vendues;CA hébergement HT</code> (date au format 31/12/2025 ou 2025-12-31). {count.data ? `${count.data} jour(s) déjà enregistrés.` : ''}</p>
      {msg && <div className="mb-2 rounded bg-emerald-50 p-2 text-sm text-emerald-900">{msg}</div>}
      <ErrorBox message={err} />
      <textarea className="input min-h-[110px] font-mono text-xs" placeholder={'01/01/2025;9;4;780\n02/01/2025;9;3;585'} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="mt-2 flex justify-end"><Button variant="secondary" busy={busy} disabled={!text.trim()} onClick={() => void importCsv()}>Importer</Button></div>
    </Card>
  )
}

/* ------------------------- Prix par chambre ------------------------- */
function RoomPricing() {
  const { can } = useAuth()
  const write = can('revenue.write')
  const d = useData(async () => must(await supabase.from('rooms').select('id, name, number, surface_m2, bathroom_type, price_category, price_coefficient').eq('active', true).order('sort_order')) as Pick<Tables<'rooms'>, 'id' | 'name' | 'number' | 'surface_m2' | 'bathroom_type' | 'price_category' | 'price_coefficient'>[], [])
  const [err, setErr] = useState<string | null>(null)
  async function patch(id: string, p: Partial<Tables<'rooms'>>) {
    const { error } = await supabase.from('rooms').update(p).eq('id', id)
    if (error) setErr(humanError(error)); else void d.reload()
  }
  return (
    <Card title="Prix par chambre">
      <p className="mb-3 text-sm text-nuit/60">Le prix de chaque chambre = prix de la suite de référence × son coefficient (1 = suite de référence). Exemple : à 200 €, une chambre à 0,55 est proposée 110 €. Mettez 1 partout pour un prix unique. Le coefficient sert à la suggestion de prix dans la réservation.</p>
      <ErrorBox message={err ?? d.error} />
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Chambre</th><th>Surface</th><th>Salle de bains</th><th>Catégorie</th><th className="text-right">Coefficient</th></tr></thead>
        <tbody className="divide-y divide-beige-200">
          {d.data?.map((r) => (
            <tr key={r.id}>
              <td className="py-1.5 font-medium">{r.name || r.number}</td>
              <td>{r.surface_m2 ? `${Number(r.surface_m2)} m²` : '—'}</td>
              <td>{r.bathroom_type === 'partagee' ? 'partagée' : r.bathroom_type ?? '—'}</td>
              <td>{write ? <input className="input py-1" defaultValue={r.price_category ?? ''} onBlur={(e) => { if (e.target.value !== (r.price_category ?? '')) void patch(r.id, { price_category: e.target.value || null }) }} /> : r.price_category}</td>
              <td className="text-right">{write ? <input className="input w-20 py-1 text-right" inputMode="decimal" defaultValue={String(r.price_coefficient).replace('.', ',')}
                onBlur={(e) => { const v = num(e.target.value); if (v && v !== Number(r.price_coefficient)) void patch(r.id, { price_coefficient: v }) }} /> : String(r.price_coefficient).replace('.', ',')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}

/* ------------------------- Objectifs mensuels ------------------------- */
function Targets() {
  const { can, establishment } = useAuth()
  const write = can('revenue.write')
  const [year, setYear] = useState(new Date().getFullYear() + (new Date().getMonth() >= 10 ? 1 : 0))
  const d = useData(async () => must(await supabase.from('revenue_targets').select('*').eq('year', year).order('month')) as Tables<'revenue_targets'>[], [year])
  const [err, setErr] = useState<string | null>(null)
  const total = (d.data ?? []).reduce((t, x) => t + Number(x.target_ht), 0)
  async function save(month: number, v: number | null) {
    if (!establishment || v == null || v < 0) return
    const { error } = await supabase.from('revenue_targets').upsert({ establishment_id: establishment.id, year, month, target_ht: v }, { onConflict: 'establishment_id,year,month' })
    if (error) setErr(humanError(error)); else void d.reload()
  }
  const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
  return (
    <Card title="Budget hébergement (CA chambres HT)" actions={<select className="input w-auto py-1" value={year} onChange={(e) => setYear(Number(e.target.value))}>{[year - 1, year, year + 1].map((y) => <option key={y} value={y}>{y}</option>)}</select>}>
      <p className="mb-3 text-sm text-nuit/60">Chiffre d'affaires chambres en € HT, toutes origines (individuel, mariages, séminaires), comme dans le budget. Total {year} : <strong>{total.toLocaleString('fr-FR')} € HT</strong>. Une alerte est envoyée chaque lundi à la direction si un mois des 3 prochains est en retard (moins de 70 % de l'objectif réservé à J-30, 45 % à J-60, 25 % à J-90).</p>
      <ErrorBox message={err ?? d.error} />
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-12">
        {MONTHS.map((m, i) => {
          const row = d.data?.find((x) => x.month === i + 1)
          return (
            <label key={`${year}-${i}`} className="text-xs">{m}
              {write ? <input className="input mt-0.5 py-1 text-right" inputMode="numeric" defaultValue={row ? String(Number(row.target_ht)) : ''} onBlur={(e) => { const v = num(e.target.value); if (v != null && v !== Number(row?.target_ht ?? -1)) void save(i + 1, v) }} />
                : <div className="mt-0.5 text-right">{row ? Number(row.target_ht).toLocaleString('fr-FR') : '—'}</div>}
            </label>
          )
        })}
      </div>
    </Card>
  )
}
