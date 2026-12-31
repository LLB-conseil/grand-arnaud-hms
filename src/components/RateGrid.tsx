import { Fragment, useEffect, useMemo, useState } from 'react'
import { ArrowRight, Check, ChevronLeft, ChevronRight } from 'lucide-react'
import { supabase, type Tables } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { addDays, daysBetween, diffDays, fmtDate, fmtDayShort, fmtEur, isWeekend, parseISO, todayISO } from '../lib/format'
import { ISO_DAYS, isoDow } from '../lib/revenue'
import { RATES_CHANGED } from '../lib/channels'
import { Button, Card, ErrorBox, Field, Loading, Modal } from './ui'

type Rate = Tables<'room_rates'>
type Plan = Tables<'rate_plans'>
type Night = { stay_date: string; total: number; free: number }
type Todo = { stay_date: string; price: number; min_stay: number; closed: boolean; cta: boolean; ctd: boolean; site_price: number | null }
type Channel = { id: string; name: string; rate_plan_id: string | null; nights: { stay_date: string; units: number; on_site: number; off_sale: boolean }[]; todo: Todo[] }
type Board = { nights: Night[]; channels: Channel[] }
type Flag = 'closed' | 'closed_to_arrival' | 'closed_to_departure'
const key = (plan: string, day: string) => `${plan}|${day}`
const round2 = (v: number) => Math.round(v * 100) / 100
const parsePrice = (s: string) => Number(s.trim().replace(/\s/g, '').replace(',', '.'))
const wk = (day: string) => (isWeekend(day) ? 'bg-beige-200/50' : '')

/** Regroupe les nuits consécutives de mêmes prix et conditions, pour les recopier d'un coup sur le site. */
export function groupTodo(todo: Todo[]): (Todo & { to: string; nights: number })[] {
  const out: (Todo & { to: string; nights: number })[] = []
  for (const t of todo) {
    const p = out[out.length - 1]
    if (p && addDays(p.to, 1) === t.stay_date && Number(p.price) === Number(t.price) && p.min_stay === t.min_stay && p.closed === t.closed && p.cta === t.cta && p.ctd === t.ctd) { p.to = t.stay_date; p.nights++ } else out.push({ ...t, to: t.stay_date, nights: 1 })
  }
  return out
}

/** Tarifs et disponibilités : prix, ouvertures et restrictions par date, et ce qu'il reste à reporter sur chaque site. */
export default function RateGrid() {
  const { can } = useAuth()
  const write = can('revenue.write')
  const [start, setStart] = useState(todayISO())
  const [span, setSpan] = useState(14)
  const [typeId, setTypeId] = useState('')
  const [details, setDetails] = useState(true)
  const [allPlans, setAllPlans] = useState(false)
  const [bulk, setBulk] = useState<{ from: string; to: string } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const days = useMemo(() => daysBetween(start, span), [start, span])
  const end = addDays(start, span)

  const ref = useData(async () => {
    const [types, plans] = await Promise.all([
      supabase.from('room_types').select('id, name, code').eq('active', true).order('sort_order'),
      supabase.from('rate_plans').select('*').eq('active', true).order('code'),
    ])
    return { types: must(types), plans: must(plans) as Plan[] }
  }, [])
  const type = typeId || ref.data?.types[0]?.id || ''

  const d = useData(async () => {
    if (!type) return null
    const [rates, board, local] = await Promise.all([
      supabase.from('room_rates').select('*').eq('room_type_id', type).gte('stay_date', start).lt('stay_date', end),
      supabase.rpc('rate_board', { p_room_type: type, p_from: start, p_to: addDays(end, -1) }),
      supabase.from('local_events').select('name, start_date, end_date').lte('start_date', end).gte('end_date', start),
    ])
    return { rates: must(rates) as Rate[], board: must(board) as unknown as Board, local: must(local) }
  }, [type, start, end], ['room_allocations', 'channel_night_status'])

  const map = useMemo(() => new Map((d.data?.rates ?? []).map((r) => [key(r.rate_plan_id, r.stay_date), r])), [d.data])
  const nights = useMemo(() => new Map((d.data?.board.nights ?? []).map((n) => [n.stay_date, n])), [d.data])
  const channels = d.data?.board.channels ?? []
  // Seuls les tarifs utilisés (un prix sur la période, ou vendus sur un site) sont affichés par défaut
  const used = (ref.data?.plans ?? []).filter((p) => (d.data?.rates ?? []).some((r) => r.rate_plan_id === p.id) || channels.some((c) => c.rate_plan_id === p.id))
  const plans = allPlans || !used.length ? ref.data?.plans ?? [] : used

  const refresh = () => { void d.reload(); window.dispatchEvent(new Event(RATES_CHANGED)) }
  async function run(q: PromiseLike<{ error: unknown }>) {
    const { error } = await q
    if (error) setErr(humanError(error)); else { setErr(null); refresh() }
  }
  const cell = (planId: string, day: string) => ({ rate_plan_id: planId, room_type_id: type, stay_date: day })

  async function setPrice(planId: string, day: string, value: string) {
    const cur = map.get(key(planId, day))
    if (value.trim() === '') { if (cur) await run(supabase.from('room_rates').delete().match(cell(planId, day))); return }
    const v = parsePrice(value)
    if (!Number.isFinite(v) || v <= 0) { setErr('Prix invalide : indiquez un montant supérieur à 0, ou videz la case pour supprimer le prix.'); void d.reload(); return }
    if (cur && Number(cur.price_ttc) === v) return
    await run(supabase.from('room_rates').upsert({ ...cell(planId, day), price_ttc: v, source: 'manuel' }, { onConflict: 'rate_plan_id,room_type_id,stay_date' }))
  }
  const patch = (planId: string, day: string, v: Partial<Rate>) => run(supabase.from('room_rates').update(v).match(cell(planId, day)))

  const flagRow = (p: Plan, flag: Flag, label: string, on: string, off: string) => (
    <tr className="text-[11px]">
      <td className="sticky left-0 z-10 bg-white py-0.5 pl-3 text-nuit/60">{label}</td>
      {days.map((day) => {
        const r = map.get(key(p.id, day)); const active = !!r?.[flag]
        return <td key={day} className={`px-0.5 py-0.5 ${wk(day)}`}>{r && (
          <button type="button" disabled={!write || day < todayISO()} aria-pressed={active} aria-label={`${label}, ${p.name}, ${fmtDate(day)} : ${active ? on : off}`} onClick={() => void patch(p.id, day, { [flag]: !active })}
            className={`w-full rounded px-0.5 py-0.5 enabled:hover:ring-1 enabled:hover:ring-nuit/40 ${active ? 'bg-rose-100 font-semibold text-rose-900' : flag === 'closed' ? 'bg-emerald-50 text-emerald-900' : 'text-nuit/40'}`}>{active ? on : off}</button>)}</td>
      })}
    </tr>)

  return (
    <div className="space-y-5">
      <Card title="Tarifs et disponibilités" actions={<div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-md border border-beige-400 bg-white">
          <button className="p-2 hover:bg-casse" aria-label="Période précédente" onClick={() => setStart(addDays(start, -span))}><ChevronLeft size={16} /></button>
          <button className="px-2 text-sm hover:bg-casse" onClick={() => setStart(todayISO())}>Aujourd'hui</button>
          <button className="p-2 hover:bg-casse" aria-label="Période suivante" onClick={() => setStart(addDays(start, span))}><ChevronRight size={16} /></button>
        </div>
        <input className="input w-auto" type="date" aria-label="Date de début" value={start} onChange={(e) => e.target.value && setStart(e.target.value)} />
        <select className="input w-auto" aria-label="Nombre de jours affichés" value={span} onChange={(e) => setSpan(Number(e.target.value))}><option value={14}>14 jours</option><option value={31}>31 jours</option></select>
        {(ref.data?.types.length ?? 0) > 1 && <select className="input w-auto" aria-label="Type de chambre" value={type} onChange={(e) => setTypeId(e.target.value)}>{ref.data?.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>}
        {write && <Button onClick={() => setBulk({ from: start < todayISO() ? todayISO() : start, to: addDays(end, -1) })}>Modifier une période</Button>}
      </div>}>
        <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-nuit/70">
          <label className="flex items-center gap-2"><input type="checkbox" checked={details} onChange={(e) => setDetails(e.target.checked)} /> Afficher les restrictions</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={allPlans} onChange={(e) => setAllPlans(e.target.checked)} /> Afficher tous les tarifs</label>
          <span>Prix TTC par nuit. Videz une case pour supprimer le prix.</span>
        </div>
        <ErrorBox message={err ?? d.error ?? ref.error} />
        {(d.loading && !d.data) || (ref.loading && !ref.data) ? <Loading /> : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm" style={{ minWidth: 176 + span * 58 }}>
              <thead>
                <tr className="text-xs text-nuit/70">
                  <th className="sticky left-0 z-10 w-44 min-w-[11rem] bg-white py-2 text-left">Date</th>
                  {days.map((day, i) => {
                    const ev = (d.data?.local ?? []).filter((e) => e.start_date <= day && e.end_date >= day).map((e) => e.name).join(', ')
                    return <th key={day} title={ev || undefined} className={`px-0.5 py-1 font-medium ${day === todayISO() ? 'text-or-dark' : ''} ${wk(day)}`}>
                      <div>{fmtDayShort(day)}</div>
                      <div className="text-[10px] font-normal">{i === 0 || day.endsWith('-01') ? parseISO(day).toLocaleDateString('fr-FR', { month: 'short' }) : ' '}{ev && <span className="ml-1 text-or-dark" aria-label={ev}>●</span>}</div></th>
                  })}
                </tr>
                <tr className="border-t border-beige-300 text-xs">
                  <td className="sticky left-0 z-10 bg-white py-1.5 font-medium">Suites libres</td>
                  {days.map((day) => { const n = nights.get(day); return <td key={day} className={`text-center font-semibold ${n?.free === 0 ? 'bg-rose-100 text-rose-900' : wk(day)}`}>{n ? n.free > 0 ? n.free : 'Complet' : ''}</td> })}
                </tr>
              </thead>
              <tbody>
                {plans.map((p) => {
                  const parent = p.derived_from ? ref.data?.plans.find((x) => x.id === p.derived_from) : null
                  const sold = channels.filter((c) => c.rate_plan_id === p.id).map((c) => c.name)
                  return (
                    <Fragment key={p.id}>
                      <tr className="border-t-2 border-beige-300">
                        <td className="sticky left-0 z-10 bg-white py-1.5 pr-2"><div className="font-medium">{p.name}</div>
                          {(parent || sold.length > 0) && <div className="text-[11px] text-nuit/60">{[parent && `${parent.name} ${Number(p.derived_pct) >= 0 ? '+' : ''}${Number(p.derived_pct)} %`, sold.length > 0 && `Vendu sur ${sold.join(', ')}`].filter(Boolean).join(' · ')}</div>}</td>
                        {days.map((day) => {
                          const r = map.get(key(p.id, day))
                          return <td key={day} className={`px-0.5 py-1 ${wk(day)}`}>
                            <input key={`${p.id}${day}${r?.price_ttc ?? ''}${r?.updated_at ?? ''}`} disabled={!write || day < todayISO()} defaultValue={r ? String(Number(r.price_ttc)).replace('.', ',') : ''} inputMode="decimal" aria-label={`Prix ${p.name}, ${fmtDate(day)}`}
                              className={`w-full min-w-[48px] rounded border border-beige-300 px-1 py-1 text-center focus:border-or disabled:border-transparent disabled:text-nuit/50 ${r?.closed ? 'bg-rose-50 text-nuit/50 line-through' : 'bg-white'} ${r?.source === 'recommandation' ? 'font-semibold text-or-dark' : ''}`}
                              onBlur={(e) => void setPrice(p.id, day, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
                          </td>
                        })}
                      </tr>
                      {details && <>
                        {flagRow(p, 'closed', 'Vente', 'Fermé', 'Ouvert')}
                        <tr className="text-[11px]">
                          <td className="sticky left-0 z-10 bg-white py-0.5 pl-3 text-nuit/60">Séjour minimum</td>
                          {days.map((day) => {
                            const r = map.get(key(p.id, day))
                            return <td key={day} className={`px-0.5 py-0.5 ${wk(day)}`}>{r && (
                              <select disabled={!write || day < todayISO()} aria-label={`Séjour minimum ${p.name}, ${fmtDate(day)}`} value={r.min_stay ?? 1} onChange={(e) => void patch(p.id, day, { min_stay: Number(e.target.value) > 1 ? Number(e.target.value) : null })}
                                className={`w-full rounded border-0 bg-transparent px-0 py-0.5 text-center ${(r.min_stay ?? 1) > 1 ? 'bg-amber-100 font-semibold text-amber-900' : 'text-nuit/50'}`}>
                                {[...new Set([1, 2, 3, 4, 5, 6, 7, r.min_stay ?? 1])].map((n) => <option key={n} value={n}>{n} nuit{n > 1 ? 's' : ''}</option>)}
                              </select>)}</td>
                          })}
                        </tr>
                        {flagRow(p, 'closed_to_arrival', 'Arrivée', 'Non', 'Oui')}
                        {flagRow(p, 'closed_to_departure', 'Départ', 'Non', 'Oui')}
                      </>}
                    </Fragment>)
                })}
                {channels.map((c) => {
                  const byDay = new Map(c.nights.map((n) => [n.stay_date, n])); const todo = new Set(c.todo.map((t) => t.stay_date))
                  return (
                    <tr key={c.id} className="border-t border-beige-300 text-xs">
                      <td className="sticky left-0 z-10 bg-white py-1.5"><div className="font-medium">{c.name}</div><div className="text-[11px] text-nuit/60">suites à vendre</div></td>
                      {days.map((day) => {
                        const n = byDay.get(day); if (!n || day < todayISO()) return <td key={day} className={wk(day)} />
                        const late = !n.off_sale && n.units !== n.on_site; const price = todo.has(day)
                        const text = [n.off_sale ? 'Fermé volontairement sur ce site' : `${n.units} à vendre, ${n.on_site} sur le site`, price && 'prix à reporter'].filter(Boolean).join(' · ')
                        return <td key={day} title={text} className={`text-center ${n.off_sale ? 'text-nuit/40' : n.units === 0 ? 'bg-rose-100 text-rose-900' : wk(day)}`}>
                          <span className="inline-flex items-center gap-0.5">{n.off_sale ? 'Fermé' : n.units === 0 ? 'Complet' : n.units}{(late || price) && <ArrowRight size={12} className={late ? 'text-rose-700' : 'text-amber-600'} aria-label={text} />}</span></td>
                      })}
                    </tr>)
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-nuit/60">
          <ArrowRight size={12} className="inline text-rose-700" /> disponibilité à corriger sur le site (voir Canaux de vente) · <ArrowRight size={12} className="inline text-amber-600" /> prix ou restriction à reporter · <span className="text-or-dark">●</span> événement local · prix doré : recommandation acceptée.
        </p>
      </Card>

      {d.data && ref.data && <SiteUpdates channels={channels} plans={ref.data.plans} typeId={type} write={write} onError={setErr} onDone={refresh} />}
      {ref.data && bulk && <BulkEdit init={bulk} onClose={() => setBulk(null)} plans={ref.data.plans} shown={plans} typeId={type} onDone={() => { setBulk(null); refresh() }} />}
    </div>
  )
}

/* ------------------------------ À reporter sur les sites ------------------------------ */
function SiteUpdates({ channels, plans, typeId, write, onError, onDone }: { channels: Channel[]; plans: Plan[]; typeId: string; write: boolean; onError: (m: string | null) => void; onDone: () => void }) {
  const [busy, setBusy] = useState('')
  const [more, setMore] = useState<Record<string, boolean>>({})
  async function call(id: string, q: PromiseLike<{ error: unknown }>) {
    setBusy(id); const { error } = await q; setBusy('')
    onError(error ? humanError(error) : null); if (!error) onDone()
  }
  const confirmRange = (c: Channel, from: string, to: string) => void call(c.id + from + to, supabase.rpc('confirm_channel_rates', { p_channel: c.id, p_room_type: typeId, p_from: from, p_to: to }))
  return (
    <Card title="Prix à reporter sur les sites">
      <p className="mb-4 text-sm text-nuit/70">Le logiciel n'envoie rien tout seul. Recopiez ces prix sur l'extranet du site, puis cliquez sur « C'est fait ».</p>
      <div className="grid gap-6 lg:grid-cols-2">
        {channels.map((c) => {
          const ranges = groupTodo(c.todo); const shown = more[c.id] ? ranges : ranges.slice(0, 6)
          return (
            <section key={c.id} aria-label={c.name}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">{c.name}</h3>
                <label className="flex items-center gap-2 text-sm">Tarif vendu
                  <select className="input w-auto py-1" disabled={!write || busy !== ''} value={c.rate_plan_id ?? ''} onChange={(e) => void call(c.id, supabase.rpc('set_channel_rate_plan', { p_channel: c.id, p_plan: (e.target.value || null) as string }))}>
                    <option value="">Non suivi</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select></label>
              </div>
              {!c.rate_plan_id ? <p className="text-sm text-nuit/60">Choisissez le tarif vendu sur ce site pour suivre les prix.</p>
                : !ranges.length ? <p className="flex items-center gap-1.5 text-sm text-emerald-800"><Check size={16} /> Tous les prix saisis sont à jour.</p> : <>
                  <ul className="divide-y divide-beige-200 text-sm">
                    {shown.map((r) => (
                      <li key={r.stay_date} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <div><div className="font-medium">{r.nights === 1 ? `Nuit du ${fmtDate(r.stay_date)}` : `Nuits du ${fmtDate(r.stay_date)} au ${fmtDate(r.to)}`}</div>
                          <div className="text-nuit/70">{r.closed ? 'Fermer à la vente' : [fmtEur(r.price), r.min_stay > 1 && `${r.min_stay} nuits minimum`, r.cta && 'pas d\'arrivée', r.ctd && 'pas de départ'].filter(Boolean).join(' · ')}</div></div>
                        {write && <Button variant="secondary" busy={busy === c.id + r.stay_date + r.to} disabled={busy !== ''} onClick={() => confirmRange(c, r.stay_date, r.to)}>C'est fait</Button>}
                      </li>))}
                  </ul>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="text-nuit/60">{c.todo.length} nuit{c.todo.length > 1 ? 's' : ''} à reporter</span>
                    <span className="flex flex-wrap gap-4">{ranges.length > 6 && <button className="underline" onClick={() => setMore({ ...more, [c.id]: !more[c.id] })}>{more[c.id] ? 'Réduire' : `Voir les ${ranges.length} périodes`}</button>}
                    {write && ranges.length > 1 && <button className="underline" disabled={busy !== ''} onClick={() => { if (confirm(`Tous ces prix (${c.todo.length} nuits) sont bien en place sur ${c.name} ?`)) confirmRange(c, c.todo[0].stay_date, c.todo[c.todo.length - 1].stay_date) }}>Tout est fait</button>}</span>
                  </div></>}
            </section>)
        })}
        {!channels.length && <p className="text-sm text-nuit/60">Aucun site de vente n'est suivi. Réglez-le dans Paramètres.</p>}
      </div>
    </Card>
  )
}

/* ------------------------------ Modification en masse ------------------------------ */
async function fetchRates(typeId: string, planIds: string[], from: string, to: string) {
  const out: Rate[] = []
  for (let i = 0; ; i += 1000) {   // l'API limite chaque lecture à 1 000 lignes
    const r = await supabase.from('room_rates').select('*').eq('room_type_id', typeId).in('rate_plan_id', planIds).gte('stay_date', from).lte('stay_date', to).order('stay_date').order('rate_plan_id').range(i, i + 999)
    if (r.error) throw r.error
    out.push(...(r.data as Rate[]))
    if (r.data.length < 1000) return out
  }
}

type Tri = 'keep' | 'yes' | 'no'
function BulkEdit({ init, onClose, plans, shown, typeId, onDone }: { init: { from: string; to: string }; onClose: () => void; plans: Plan[]; shown: Plan[]; typeId: string; onDone: () => void }) {
  const [f, setF] = useState({ from: init.from, to: init.to, days: [1, 2, 3, 4, 5, 6, 7], plans: shown.length === 1 ? [shown[0].id] : [] as string[], mode: 'fixe', price: '', minStay: '', closed: 'keep' as Tri, cta: 'keep' as Tri, ctd: 'keep' as Tri, derive: true })
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v])
  const n = f.from && f.to ? diffDays(f.from, f.to) + 1 : 0
  const days = n > 0 && n <= 550 ? daysBetween(f.from, n).filter((day) => f.days.includes(isoDow(day))) : []
  const children = plans.filter((p) => p.derived_from && f.plans.includes(p.derived_from) && !f.plans.includes(p.id))
  useEffect(() => { setErr(null); setMsg(null) }, [f])

  async function apply() {
    if (n <= 0) { setErr('La date de fin doit suivre la date de début.'); return }
    if (n > 550) { setErr('Période trop longue (550 jours maximum).'); return }
    if (f.from < todayISO()) { setErr('Les dates passées ne se modifient pas.'); return }
    if (!days.length) { setErr('Aucune nuit ne correspond aux jours choisis.'); return }
    if (!f.plans.length) { setErr('Choisissez au moins un tarif.'); return }
    const amount = f.price.trim() === '' ? null : parsePrice(f.price)
    const minStay = f.minStay.trim() === '' ? null : Number(f.minStay)
    if (amount !== null && (!Number.isFinite(amount) || (f.mode === 'fixe' ? amount <= 0 : amount === 0))) { setErr('Montant invalide.'); return }
    if (minStay !== null && (!Number.isInteger(minStay) || minStay < 1)) { setErr('Séjour minimum : nombre entier à partir de 1.'); return }
    if (amount === null && minStay === null && [f.closed, f.cta, f.ctd].every((x) => x === 'keep')) { setErr('Indiquez un prix, un séjour minimum ou une restriction.'); return }
    const derived = f.derive && amount !== null ? children : []
    setBusy(true); setErr(null)
    try {
      const existing = new Map((await fetchRates(typeId, [...f.plans, ...derived.map((p) => p.id)], f.from, f.to)).map((r) => [key(r.rate_plan_id, r.stay_date), r]))
      const tri = (v: Tri, cur?: boolean) => (v === 'keep' ? cur ?? false : v === 'yes')
      const priceOf = (planId: string, day: string) => {
        const cur = existing.get(key(planId, day)); const old = cur ? Number(cur.price_ttc) : null
        if (amount === null) return old
        if (f.mode === 'fixe') return amount
        return old === null ? null : round2(f.mode === 'pct' ? old * (1 + amount / 100) : old + amount)
      }
      const rows: Partial<Rate>[] = []; let skipped = 0
      for (const id of [...f.plans, ...derived.map((p) => p.id)]) {
        const dp = derived.find((p) => p.id === id)
        for (const day of days) {
          const cur = existing.get(key(id, day))
          const base = priceOf(dp ? dp.derived_from! : id, day)
          const price = dp && base !== null ? round2(base * (1 + Number(dp.derived_pct ?? 0) / 100)) : base
          if (price === null) { skipped++; continue }   // pas de prix connu : ni variation ni restriction possible
          if (price <= 0) throw new Error(`Le ${fmtDate(day)}, le prix obtenu serait de ${fmtEur(price)}. Réduisez la baisse.`)
          rows.push({
            rate_plan_id: id, room_type_id: typeId, stay_date: day, price_ttc: price,
            source: cur && Number(cur.price_ttc) === price ? cur.source : 'manuel',
            min_stay: minStay === null ? cur?.min_stay ?? null : minStay > 1 ? minStay : null,
            closed: tri(f.closed, cur?.closed), closed_to_arrival: tri(f.cta, cur?.closed_to_arrival), closed_to_departure: tri(f.ctd, cur?.closed_to_departure),
          })
        }
      }
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await supabase.from('room_rates').upsert(rows.slice(i, i + 500) as Tables<'room_rates'>[], { onConflict: 'rate_plan_id,room_type_id,stay_date' })
        if (error) throw error
      }
      if (skipped) setMsg(`${rows.length} nuit(s) modifiée(s). ${skipped} nuit(s) ignorée(s) car aucun prix n'y est encore saisi.`)
      else onDone()
    } catch (e) { setErr(e instanceof Error && !('code' in e) ? e.message : humanError(e)) } finally { setBusy(false) }
  }

  const tri = (label: string, k: 'closed' | 'cta' | 'ctd', yes: string, no: string) => (
    <Field label={label}><select className="input" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value as Tri })}><option value="keep">Inchangé</option><option value="no">{no}</option><option value="yes">{yes}</option></select></Field>)
  const chip = (on: boolean) => `rounded border px-2.5 py-1 text-sm ${on ? 'border-nuit bg-nuit text-ivoire' : 'border-beige-400'}`

  return (
    <Modal open onClose={msg ? onDone : onClose} wide title="Modifier une période"
      footer={msg ? <Button onClick={onDone}>Fermer</Button> : <><Button variant="secondary" onClick={onClose}>Annuler</Button><Button busy={busy} onClick={() => void apply()}>{days.length ? `Appliquer à ${days.length} nuit${days.length > 1 ? 's' : ''}` : 'Appliquer'}</Button></>}>
      {msg && <p className="mb-3 rounded bg-amber-50 p-2 text-sm text-amber-900">{msg}</p>}
      <ErrorBox message={err} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Première nuit"><input className="input" type="date" min={todayISO()} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="Dernière nuit"><input className="input" type="date" min={f.from} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        <div className="sm:col-span-2"><span className="label">Jours concernés</span>
          <div className="flex flex-wrap items-center gap-1.5">{ISO_DAYS.map(([v, l]) => <button key={v} type="button" aria-pressed={f.days.includes(v)} onClick={() => setF({ ...f, days: toggle(f.days, v) })} className={chip(f.days.includes(v))}>{l}</button>)}
            <button type="button" className="ml-1 text-xs underline" onClick={() => setF({ ...f, days: [1, 2, 3, 4, 5, 6, 7] })}>tous</button>
            <button type="button" className="text-xs underline" onClick={() => setF({ ...f, days: [5, 6] })}>vendredi et samedi</button>
            <button type="button" className="text-xs underline" onClick={() => setF({ ...f, days: [1, 2, 3, 4, 7] })}>dimanche à jeudi</button></div>
        </div>
        <div className="sm:col-span-2"><span className="label">Tarifs</span>
          <div className="flex flex-wrap gap-1.5">{plans.map((p) => <button key={p.id} type="button" aria-pressed={f.plans.includes(p.id)} onClick={() => setF({ ...f, plans: toggle(f.plans, p.id) })} className={chip(f.plans.includes(p.id))}>{p.name}</button>)}</div>
        </div>
        <Field label="Prix"><div className="flex gap-2">
          <select className="input" aria-label="Type de modification du prix" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}><option value="fixe">Nouveau prix (€ TTC)</option><option value="pct">Variation en %</option><option value="eur">Variation en €</option></select>
          <input className="input w-28" aria-label="Montant" inputMode="text" placeholder={f.mode === 'fixe' ? 'inchangé' : '-10 ou 15'} value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></div></Field>
        <Field label="Séjour minimum (nuits)"><input className="input" type="number" min={1} placeholder="inchangé" value={f.minStay} onChange={(e) => setF({ ...f, minStay: e.target.value })} /></Field>
        {tri('Vente', 'closed', 'Fermer', 'Ouvrir')}
        {tri('Arrivée ce jour-là', 'cta', 'Interdire', 'Autoriser')}
        {tri('Départ ce jour-là', 'ctd', 'Interdire', 'Autoriser')}
        {children.length > 0 && <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={f.derive} onChange={(e) => setF({ ...f, derive: e.target.checked })} /> Recalculer aussi : {children.map((p) => p.name).join(', ')}</label>}
      </div>
    </Modal>
  )
}
