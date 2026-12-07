import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Lock } from 'lucide-react'
import { supabase, type Tables } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { addDays, daysBetween, fmtDate, fmtDayShort, fmtEur, fmtMonth, isWeekend, todayISO } from '../lib/format'
import { ISO_DAYS, isoDow } from '../lib/revenue'
import { Button, Card, ErrorBox, Field, Loading, Modal } from './ui'

type Rate = Tables<'room_rates'>
const key = (plan: string, day: string) => `${plan}|${day}`

/** Grille tarifaire interne (prix TTC par nuit, par plan et par type de chambre).
 *  Elle n'est publiée sur aucune plateforme : les prix OTA se mettent à jour sur chaque extranet. */
export default function RateGrid() {
  const { can } = useAuth()
  const write = can('revenue.write')
  const [start, setStart] = useState(todayISO())
  const [typeId, setTypeId] = useState('')
  const [bulk, setBulk] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const days = useMemo(() => daysBetween(start, 21), [start])

  const d = useData(async () => {
    const [types, plans, rates, occ] = await Promise.all([
      supabase.from('room_types').select('id, name, code').order('sort_order'),
      supabase.from('rate_plans').select('*').eq('active', true).order('code'),
      supabase.from('room_rates').select('*').gte('stay_date', start).lt('stay_date', addDays(start, 21)),
      supabase.from('v_kpi_daily').select('stay_date, rooms_sold, rooms_available').gte('stay_date', start).lt('stay_date', addDays(start, 21)),
    ])
    return { types: must(types), plans: must(plans) as Tables<'rate_plans'>[], rates: must(rates) as Rate[], occ: must(occ) }
  }, [start], ['room_allocations'])

  const type = typeId || d.data?.types[0]?.id || ''
  const map = useMemo(() => new Map((d.data?.rates ?? []).filter((r) => r.room_type_id === type).map((r) => [key(r.rate_plan_id, r.stay_date), r])), [d.data, type])

  async function setPrice(planId: string, day: string, value: string) {
    const v = value.trim() === '' ? null : Number(value.replace(',', '.'))
    const cur = map.get(key(planId, day))
    if (v === null) {
      if (!cur) return
      const { error } = await supabase.from('room_rates').delete().eq('rate_plan_id', planId).eq('room_type_id', type).eq('stay_date', day)
      if (error) setErr(humanError(error)); else void d.reload()
      return
    }
    if (!Number.isFinite(v) || v < 0 || Number(cur?.price_ttc) === v) return
    const { error } = await supabase.from('room_rates').upsert({ rate_plan_id: planId, room_type_id: type, stay_date: day, price_ttc: v, source: 'manuel' }, { onConflict: 'rate_plan_id,room_type_id,stay_date' })
    if (error) setErr(humanError(error)); else void d.reload()
  }

  return (
    <Card title="Grille tarifaire (prix TTC par nuit)" actions={<>
      <div className="flex items-center rounded-md border border-beige-400 bg-white">
        <button className="p-2 hover:bg-casse" aria-label="Précédent" onClick={() => setStart(addDays(start, -14))}><ChevronLeft size={16} /></button>
        <button className="px-2 text-sm hover:bg-casse" onClick={() => setStart(todayISO())}>Aujourd'hui</button>
        <button className="p-2 hover:bg-casse" aria-label="Suivant" onClick={() => setStart(addDays(start, 14))}><ChevronRight size={16} /></button>
      </div>
      <input className="input w-auto" type="date" value={start} onChange={(e) => e.target.value && setStart(e.target.value)} />
      {(d.data?.types.length ?? 0) > 1 && <select className="input w-auto" value={type} onChange={(e) => setTypeId(e.target.value)}>{d.data?.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>}
      {write && <Button onClick={() => setBulk(true)}>Modifier une période</Button>}
    </>}>
      <p className="mb-3 text-sm text-nuit/60">{fmtMonth(start)} · Grille interne du logiciel : elle n'est envoyée à aucune plateforme. Pour Airbnb ou Booking, reportez vos prix sur leur extranet. Cliquez sur un prix pour le modifier ; videz la case pour le supprimer.</p>
      <ErrorBox message={err ?? d.error} />
      {d.loading && !d.data ? <Loading /> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1200px] text-sm">
            <thead>
              <tr className="text-xs text-nuit/60">
                <th className="sticky left-0 w-48 bg-white py-2 text-left">Plan</th>
                {days.map((day) => <th key={day} className={`px-0.5 font-medium ${day === todayISO() ? 'text-or-dark' : isWeekend(day) ? 'bg-beige-200/50' : ''}`}>{fmtDayShort(day)}</th>)}
              </tr>
              <tr className="text-[11px] text-nuit/50">
                <td className="sticky left-0 bg-white py-1">Chambres vendues</td>
                {days.map((day) => { const o = d.data?.occ.find((x) => x.stay_date === day); return <td key={day} className={`text-center ${isWeekend(day) ? 'bg-beige-200/50' : ''}`}>{o ? `${o.rooms_sold}/${o.rooms_available}` : ''}</td> })}
              </tr>
            </thead>
            <tbody className="divide-y divide-beige-200">
              {d.data?.plans.map((p) => {
                const parent = p.derived_from ? d.data?.plans.find((x) => x.id === p.derived_from) : null
                return (
                  <tr key={p.id}>
                    <td className="sticky left-0 bg-white py-1 pr-2"><div className="font-medium">{p.name}</div>
                      {parent && <div className="text-[11px] text-nuit/50">dérivé de {parent.name} {Number(p.derived_pct) >= 0 ? '+' : ''}{Number(p.derived_pct)} %</div>}</td>
                    {days.map((day) => {
                      const r = map.get(key(p.id, day))
                      const flags = r ? [r.closed && 'fermé', r.closed_to_arrival && 'pas d\'arrivée', r.closed_to_departure && 'pas de départ', r.min_stay && r.min_stay > 1 && `min ${r.min_stay} nuits`].filter(Boolean).join(' · ') : ''
                      return (
                        <td key={day} className={`px-0.5 py-1 ${isWeekend(day) ? 'bg-beige-200/50' : ''}`} title={`${fmtDate(day)}${flags ? ` – ${flags}` : ''}${r?.source === 'recommandation' ? ' – prix issu d\'une recommandation validée' : ''}`}>
                          <div className={`relative rounded ${r?.closed ? 'bg-rose-100' : ''}`}>
                            <input key={`${p.id}${day}${r?.price_ttc ?? ''}`} disabled={!write} defaultValue={r ? String(Number(r.price_ttc)) : ''} inputMode="decimal"
                              className={`w-full min-w-[46px] rounded border border-transparent bg-transparent px-1 py-1 text-center hover:border-beige-400 focus:border-or focus:bg-white ${r?.source === 'recommandation' ? 'font-semibold text-or-dark' : ''}`}
                              onBlur={(e) => void setPrice(p.id, day, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
                            {flags && <Lock size={9} className="absolute right-0.5 top-0.5 text-rose-700" />}
                          </div>
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-xs text-nuit/50">Prix en doré : issu d'une recommandation acceptée. Cadenas : restrictions (fermeture, arrivée ou départ fermés, séjour minimum).</p>
      {d.data && <BulkEdit open={bulk} onClose={() => setBulk(false)} plans={d.data.plans} typeId={type} onDone={() => { setBulk(false); void d.reload() }} />}
    </Card>
  )
}

function BulkEdit({ open, onClose, plans, typeId, onDone }: { open: boolean; onClose: () => void; plans: Tables<'rate_plans'>[]; typeId: string; onDone: () => void }) {
  const [f, setF] = useState({ from: todayISO(), to: addDays(todayISO(), 30), days: [1, 2, 3, 4, 5, 6, 7], plans: [] as string[], price: '', minStay: '', restr: 'keep', derive: true })
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v])

  async function apply() {
    if (!f.plans.length) { setErr('Choisissez au moins un plan tarifaire.'); return }
    if (f.to < f.from) { setErr('La date de fin doit suivre la date de début.'); return }
    const price = f.price.trim() === '' ? null : Number(f.price.replace(',', '.'))
    const minStay = f.minStay.trim() === '' ? null : Number(f.minStay)
    if (price !== null && (!Number.isFinite(price) || price < 0)) { setErr('Prix invalide.'); return }
    if (minStay !== null && (!Number.isInteger(minStay) || minStay < 1)) { setErr('Séjour minimum : nombre entier ≥ 1.'); return }
    if (price === null && minStay === null && f.restr === 'keep') { setErr('Indiquez un prix, un séjour minimum ou une restriction.'); return }
    const n = Math.round((new Date(f.to).getTime() - new Date(f.from).getTime()) / 86_400_000) + 1
    const days = daysBetween(f.from, n).filter((day) => f.days.includes(isoDow(day)))
    if (days.length > 400) { setErr('Période trop longue (400 jours maximum).'); return }
    setBusy(true); setErr(null)
    // prix existants (pour conserver ce qui n'est pas modifié)
    const ex = await supabase.from('room_rates').select('*').eq('room_type_id', typeId).gte('stay_date', f.from).lte('stay_date', f.to)
    if (ex.error) { setBusy(false); setErr(humanError(ex.error)); return }
    const existing = new Map((ex.data as Rate[]).map((r) => [key(r.rate_plan_id, r.stay_date), r]))
    const rows: Partial<Rate>[] = []
    const targets = [...f.plans]
    // plans dérivés des plans modifiés : recalculés si le prix change
    const derived = f.derive && price !== null ? plans.filter((p) => p.derived_from && f.plans.includes(p.derived_from) && !f.plans.includes(p.id)) : []
    let skipped = 0
    for (const planId of [...targets, ...derived.map((p) => p.id)]) {
      const dp = derived.find((p) => p.id === planId)
      for (const day of days) {
        const cur = existing.get(key(planId, day))
        const newPrice = dp ? Math.round(price! * (1 + Number(dp.derived_pct ?? 0) / 100) * 100) / 100 : price
        const finalPrice = newPrice ?? (cur ? Number(cur.price_ttc) : null)
        if (finalPrice === null) { skipped++; continue }   // pas de prix connu : on ne crée pas de restriction sans prix
        rows.push({
          rate_plan_id: planId, room_type_id: typeId, stay_date: day, price_ttc: finalPrice, source: 'manuel',
          min_stay: minStay ?? cur?.min_stay ?? null,
          closed: f.restr === 'open' ? false : f.restr === 'close' ? true : cur?.closed ?? false,
          closed_to_arrival: f.restr === 'open' ? false : f.restr === 'cta' ? true : cur?.closed_to_arrival ?? false,
          closed_to_departure: f.restr === 'open' ? false : f.restr === 'ctd' ? true : cur?.closed_to_departure ?? false,
        })
      }
    }
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await supabase.from('room_rates').upsert(rows.slice(i, i + 500), { onConflict: 'rate_plan_id,room_type_id,stay_date' })
      if (error) { setBusy(false); setErr(humanError(error)); return }
    }
    setBusy(false)
    if (skipped) alert(`${rows.length} nuit(s) mises à jour. ${skipped} nuit(s) ignorée(s) faute de prix : saisissez d'abord un prix.`)
    onDone()
  }

  return (
    <Modal open={open} onClose={onClose} wide title="Modifier une période"
      footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button busy={busy} onClick={() => void apply()}>Appliquer</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><ErrorBox message={err} /></div>
        <Field label="Du"><input className="input" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="Au (inclus)"><input className="input" type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        <div className="sm:col-span-2"><span className="label">Nuits concernées</span>
          <div className="flex flex-wrap gap-1.5">{ISO_DAYS.map(([n, l]) => <button key={n} type="button" onClick={() => setF({ ...f, days: toggle(f.days, n) })} className={`rounded border px-2.5 py-1 text-sm ${f.days.includes(n) ? 'border-nuit bg-nuit text-ivoire' : 'border-beige-400'}`}>{l}</button>)}
            <button type="button" className="text-xs underline" onClick={() => setF({ ...f, days: [5, 6] })}>ven. + sam.</button>
            <button type="button" className="text-xs underline" onClick={() => setF({ ...f, days: [1, 2, 3, 4, 7] })}>dim. à jeu.</button></div>
        </div>
        <div className="sm:col-span-2"><span className="label">Plans tarifaires</span>
          <div className="flex flex-wrap gap-1.5">{plans.map((p) => <button key={p.id} type="button" onClick={() => setF({ ...f, plans: toggle(f.plans, p.id) })} className={`rounded border px-2.5 py-1 text-sm ${f.plans.includes(p.id) ? 'border-nuit bg-nuit text-ivoire' : 'border-beige-400'}`}>{p.name}</button>)}</div>
        </div>
        <Field label="Prix TTC par nuit" hint="Vide = prix inchangé"><input className="input" inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
        <Field label="Séjour minimum (nuits)" hint="Vide = inchangé"><input className="input" type="number" min={1} value={f.minStay} onChange={(e) => setF({ ...f, minStay: e.target.value })} /></Field>
        <Field label="Restriction">
          <select className="input" value={f.restr} onChange={(e) => setF({ ...f, restr: e.target.value })}>
            <option value="keep">Inchangée</option><option value="open">Tout ouvrir</option><option value="close">Fermer à la vente</option>
            <option value="cta">Fermer aux arrivées</option><option value="ctd">Fermer aux départs</option>
          </select>
        </Field>
        <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={f.derive} onChange={(e) => setF({ ...f, derive: e.target.checked })} /> Recalculer les plans dérivés</label>
        {price_hint(f.price, plans, f.plans)}
      </div>
    </Modal>
  )
}

function price_hint(price: string, plans: Tables<'rate_plans'>[], selected: string[]) {
  const v = Number(price.replace(',', '.'))
  if (!price || !Number.isFinite(v)) return null
  const derived = plans.filter((p) => p.derived_from && selected.includes(p.derived_from) && !selected.includes(p.id))
  if (!derived.length) return null
  return <p className="text-xs text-nuit/60 sm:col-span-2">Plans dérivés recalculés : {derived.map((p) => `${p.name} ${fmtEur(Math.round(v * (1 + Number(p.derived_pct ?? 0) / 100) * 100) / 100)}`).join(' · ')}</p>
}
