import { Fragment, useMemo, useState } from 'react'
import { AlertTriangle, ChevronDown, ChevronRight, Download } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { must, useData } from '../lib/useData'
import { fmtEur, fmtPct } from '../lib/format'
import { MONTHS_SHORT, downloadCsv } from '../lib/finance'
import { Button, Card, ErrorBox, Loading, Stat } from './ui'

interface Row { kind: 'revenu' | 'charge'; code: string; label: string; behavior: string | null; budget: number[]; reel: number[]; confirme: number[]; option: number[]; projection: number[]; prev: number[]; prev_estimate: number | null }
interface Room { available: number; sold: number; revenue: number; unpriced: number; budget_nights: number | null; budget_revenue: number | null }
export interface Board { year: number; current_month: string; previous_is_estimate: boolean; done: number[]; rows: Row[]; rooms: Room[] }
type Mode = 'mois' | 'cumul' | 'annee'
interface Sum { budget: number; reel: number; confirme: number; option: number; projection: number; prev: number }
const KEYS = ['budget', 'reel', 'confirme', 'option', 'projection', 'prev'] as const
const zero = (): Sum => ({ budget: 0, reel: 0, confirme: 0, option: 0, projection: 0, prev: 0 })
const BLUE = '#2F6DB5', GOLD = '#B07A1E'
const eur0 = (v: number) => `${Math.round(v).toLocaleString('fr-FR')}\u00a0€`

/** Budget, réalisé, confirmé, projection et année précédente sur un même écran. */
export default function BudgetBoard({ year, onCharges }: { year: number; onCharges: (month: number) => void }) {
  const d = useData(async () => must(await supabase.rpc('budget_board', { p_year: year })) as unknown as Board, [year], ['reservations'])
  const [mode, setMode] = useState<Mode>('annee')
  const nowYear = Number(d.data?.current_month.slice(0, 4) ?? 0), nowMonth = Number(d.data?.current_month.slice(5, 7) ?? 1)
  const [picked, setPicked] = useState<number | null>(null)
  const month = picked ?? (nowYear === year ? nowMonth : nowYear > year ? 12 : 1)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [tip, setTip] = useState<number | null>(null)
  const months = useMemo(() => (mode === 'annee' ? [...Array(12).keys()] : mode === 'cumul' ? [...Array(month).keys()] : [month - 1]), [mode, month])

  const b = d.data
  const m = useMemo(() => {
    if (!b) return null
    const estimate = b.previous_is_estimate
    const total = (r: Row): Sum => {
      const s = zero()
      for (const k of KEYS) s[k] = months.reduce((t, i) => t + Number(r[k][i] ?? 0), 0)
      if (estimate) s.prev = Number(r.prev_estimate ?? 0)
      return s
    }
    const add = (rows: { s: Sum }[]) => rows.reduce((t, r) => { for (const k of KEYS) t[k] += r.s[k]; return t }, zero())
    const minus = (x: Sum, y: Sum) => { const s = zero(); for (const k of KEYS) s[k] = x[k] - y[k]; return s }
    const list = b.rows.map((r) => ({ ...r, s: total(r) }))
    const rev = list.filter((r) => r.kind === 'revenu'), vari = list.filter((r) => r.kind === 'charge' && r.behavior === 'variable'), fix = list.filter((r) => r.kind === 'charge' && r.behavior !== 'variable')
    const ca = add(rev), cv = add(vari), cf = add(fix), margin = minus(ca, cv), res = minus(margin, cf)
    const room = months.reduce((t, i) => { const x = b.rooms[i]; return { a: t.a + Number(x.available), s: t.s + Number(x.sold), r: t.r + Number(x.revenue), u: t.u + Number(x.unpriced), bn: t.bn + Number(x.budget_nights ?? 0), br: t.br + Number(x.budget_revenue ?? 0) } }, { a: 0, s: 0, r: 0, u: 0, bn: 0, br: 0 })
    const chart = MONTHS_SHORT.map((_, i) => { const g = (k: 'budget' | 'reel' | 'confirme' | 'option') => b.rows.filter((r) => r.kind === 'revenu').reduce((t, r) => t + Number(r[k][i]), 0); return { budget: g('budget'), reel: g('reel'), confirme: g('confirme'), option: g('option') } })
    return { rev, vari, fix, ca, cv, cf, margin, res, room, chart }
  }, [b, months])

  if (d.loading && !b) return <Loading />
  if (!b || !m) return <ErrorBox message={d.error} />
  const showPrev = !b.previous_is_estimate || mode === 'annee'
  const prevLabel = b.previous_is_estimate ? `${year - 1} estimé` : String(year - 1)
  const late = MONTHS_SHORT.map((_, i) => i + 1).filter((x) => (year < nowYear || (year === nowYear && x < nowMonth)) && !b.done.includes(x))
  const label = mode === 'annee' ? `année ${year}` : mode === 'cumul' ? `de janvier à ${MONTHS_SHORT[month - 1]} ${year}` : `${MONTHS_SHORT[month - 1]} ${year}`
  const secured = m.ca.reel + m.ca.confirme
  // Une activité en avance ne compense pas une activité en retard : le reste à vendre s'additionne ligne à ligne
  const left = (s: Sum) => Math.max(0, s.budget - s.reel - s.confirme), leftAll = m.rev.reduce((t, r) => t + left(r.s), 0)
  const max = Math.max(1, ...m.chart.map((c) => Math.max(c.budget, c.reel + c.confirme)))
  const step = [1, 2, 5, 10].map((x) => x * 10 ** Math.floor(Math.log10(max / 3))).find((x) => max / x <= 5) ?? max, top = Math.ceil(max / step) * step

  // Sans aucune charge saisie, un « résultat réalisé » serait égal au chiffre d'affaires : on ne l'affiche pas
  const noCost = m.cv.reel === 0 && m.cf.reel === 0

  type Line = { key: string; label: string; s: Sum; cost?: boolean; strong?: boolean; children?: { code: string; label: string; s: Sum }[] }
  const table: Line[] = [
    ...m.rev.map((r) => ({ key: r.code, label: r.label, s: r.s })),
    { key: 'ca', label: "Chiffre d'affaires HT", s: m.ca, strong: true },
    { key: 'cv', label: 'Charges variables', s: m.cv, cost: true, children: m.vari },
    { key: 'mcv', label: 'Marge sur charges variables', s: m.margin, strong: true },
    { key: 'cf', label: 'Charges fixes', s: m.cf, cost: true, children: m.fix },
    { key: 'res', label: "Résultat d'exploitation", s: m.res, strong: true },
  ]
  const isRev = (l: Line) => !l.cost && l.key !== 'mcv' && l.key !== 'res'
  const gapOf = (s: Sum, cost?: boolean) => (cost ? s.budget - s.projection : s.projection - s.budget)

  function exportCsv() {
    const r = (x: number) => Math.round(x * 100) / 100
    const line = (l: string, s: Sum, cost?: boolean, sold?: boolean) => [l, r(s.budget), r(s.reel), sold ? r(s.confirme) : '', sold ? r(s === m!.ca ? leftAll : left(s)) : '', r(s.projection), r(gapOf(s, cost)), showPrev ? r(s.prev) : '']
    downloadCsv(`budget-${year}-${mode === 'annee' ? 'annee' : `${mode}-${String(month).padStart(2, '0')}`}.csv`, [[`Budget et réalisé HT – ${label}`, 'Budget', 'Réalisé', 'Confirmé à facturer', 'Reste à vendre', 'Projection', 'Écart projection / budget', prevLabel],
      ...table.flatMap((l) => [line(l.label, l.s, l.cost, isRev(l)), ...(l.children ?? []).map((c) => line(`  ${c.label}`, c.s, true))])])
  }

  const row = (l: { key: string; label: string; s: Sum; cost?: boolean; strong?: boolean; children?: unknown[] }, child = false) => {
    const { s } = l, gap = gapOf(s, l.cost), sold = !child && isRev(l as Line)
    return (
      <tr key={l.key} className={l.strong ? 'bg-casse font-semibold' : child ? 'text-nuit/75' : ''}>
        <td className={`sticky left-0 ${l.strong ? 'bg-casse' : 'bg-white'} py-2 pr-3 text-left ${child ? 'pl-9' : 'pl-3'}`}>
          {l.children?.length ? <button type="button" aria-expanded={open.has(l.key)} className="flex items-center gap-1" onClick={() => setOpen((o) => { const x = new Set(o); if (!x.delete(l.key)) x.add(l.key); return x })}>{open.has(l.key) ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{l.label}</button> : l.label}
        </td>
        <td className="px-3">{eur0(s.budget)}</td>
        <td className="px-3">{noCost && (l.key === 'mcv' || l.key === 'res') ? <span title="Aucune charge saisie sur la période" className="text-nuit/40">—</span> : eur0(s.reel)}</td>
        <td className="px-3">{sold ? eur0(s.confirme) : ''}</td>
        <td className="px-3">{sold ? eur0(l.key === 'ca' ? leftAll : left(s)) : ''}</td>
        <td className="px-3">{eur0(s.projection)}</td>
        <td className={`px-3 ${Math.round(gap) < 0 ? 'text-rose-700' : Math.round(gap) > 0 ? 'text-emerald-700' : 'text-nuit/40'}`}>{gap > 0.5 ? '+' : ''}{eur0(gap)}</td>
        {showPrev && <td className="px-3 text-nuit/60">{eur0(s.prev)}</td>}
      </tr>
    )
  }

  return (
    <div className="space-y-5">
      <ErrorBox message={d.error} />
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Période" className="flex rounded-md border border-beige-400 bg-white p-0.5">
          {([['mois', 'Mois'], ['cumul', 'Cumul'], ['annee', 'Année']] as [Mode, string][]).map(([k, l]) => <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)} className={`rounded px-3 py-1.5 text-sm ${mode === k ? 'bg-nuit text-ivoire' : 'hover:bg-casse'}`}>{l}</button>)}
        </div>
        {mode !== 'annee' && <select className="input w-auto" aria-label="Mois" value={month} onChange={(e) => setPicked(Number(e.target.value))}>{MONTHS_SHORT.map((x, i) => <option key={x} value={i + 1}>{mode === 'cumul' ? `janv. à ${x}` : x}</option>)}</select>}
        <Button variant="secondary" className="ml-auto" onClick={exportCsv}><Download size={15} /> Excel</Button>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="CA réalisé et confirmé" value={eur0(secured)} sub={m.ca.budget ? `${Math.round((secured / m.ca.budget) * 100)} % du budget de ${eur0(m.ca.budget)}` : 'Aucun budget saisi'} />
        <Stat label="Reste à vendre" value={eur0(leftAll)} sub={`En option : ${eur0(m.ca.option)}`} />
        <Stat label="Résultat projeté" value={eur0(m.res.projection)} tone={m.res.projection < 0 ? 'alert' : 'good'} sub={`Budget : ${eur0(m.res.budget)}`} />
        <Stat label="Occupation" value={fmtPct(m.room.a ? m.room.s / m.room.a : 0)} sub={m.room.bn && m.room.a ? `Budget : ${fmtPct(m.room.bn / m.room.a)} (${Math.round(m.room.bn)} nuitées)` : `${m.room.s} nuitées`} />
      </div>

      {(late.length > 0 || m.room.u > 0) && (
        <div className="space-y-1 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {late.length > 0 && <div className="flex flex-wrap items-center gap-1.5"><AlertTriangle size={15} /> Charges à compléter : {late.map((x) => MONTHS_SHORT[x - 1]).join(', ')}. <button type="button" className="underline" onClick={() => onCharges(late[0])}>Saisir</button></div>}
          {m.room.u > 0 && <div className="flex items-center gap-1.5"><AlertTriangle size={15} className="shrink-0" /> {m.room.u} nuitée{m.room.u > 1 ? 's' : ''} confirmée{m.room.u > 1 ? 's' : ''} à 0 € : le chiffre d'affaires des chambres est peut-être incomplet.</div>}
        </div>
      )}

      <Card title={`Chiffre d'affaires ${year} par mois`}>
        <div className="mb-3 flex flex-wrap gap-4 text-xs text-nuit/70">
          <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm" style={{ background: BLUE }} /> Réalisé</span>
          <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm" style={{ background: GOLD }} /> Confirmé, à facturer</span>
          <span className="flex items-center gap-1.5"><i className="h-0.5 w-4 bg-nuit" /> Budget</span>
        </div>
        <div className="relative pl-12" onMouseLeave={() => setTip(null)}>
          <div className="relative h-48">
            {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((v) => (
              <div key={v} className="absolute inset-x-0 border-t border-beige-200" style={{ bottom: `${(v / top) * 100}%` }}><span className="absolute -left-12 -top-2 w-10 text-right text-[11px] tabular-nums text-nuit/55">{v >= 1000 ? `${(v / 1000).toLocaleString('fr-FR')} k€` : v}</span></div>
            ))}
            <div className="absolute inset-0 grid grid-cols-12">
              {m.chart.map((c, i) => {
                const on = months.includes(i)
                return (
                  <button key={i} type="button" aria-label={`${MONTHS_SHORT[i]} : réalisé ${eur0(c.reel)}, confirmé ${eur0(c.confirme)}, budget ${eur0(c.budget)}`} className={`relative rounded-t ${tip === i ? 'bg-nuit/5' : ''}`}
                    onMouseEnter={() => setTip(i)} onFocus={() => setTip(i)} onBlur={() => setTip(null)} onClick={() => { setPicked(i + 1); if (mode === 'annee') setMode('mois') }}>
                    <span className={`absolute inset-x-0 bottom-0 mx-auto flex h-full w-3/5 max-w-[24px] flex-col justify-end gap-[2px] ${on ? '' : 'opacity-35'}`}>
                      {c.confirme > 0 && <span className="block rounded-t" style={{ height: `${(c.confirme / top) * 100}%`, background: GOLD }} />}
                      {c.reel > 0 && <span className={`block ${c.confirme > 0 ? '' : 'rounded-t'}`} style={{ height: `${(c.reel / top) * 100}%`, background: BLUE }} />}
                    </span>
                    {c.budget > 0 && <span className="absolute inset-x-[12%] h-0.5 bg-nuit" style={{ bottom: `${(c.budget / top) * 100}%` }} />}
                  </button>
                )
              })}
            </div>
            {tip !== null && (
              <div role="status" className="pointer-events-none absolute top-0 z-10 w-48 rounded-md border border-beige-400 bg-white p-2 text-xs shadow-lg" style={tip < 6 ? { left: `${((tip + 1) / 12) * 100}%` } : { right: `${((12 - tip) / 12) * 100}%` }}>
                <div className="mb-1 font-semibold">{MONTHS_SHORT[tip]} {year}</div>
                {([['Budget', m.chart[tip].budget], ['Réalisé', m.chart[tip].reel], ['Confirmé', m.chart[tip].confirme], ['En option', m.chart[tip].option]] as [string, number][]).map(([l, v]) => <div key={l} className="flex justify-between"><span className="text-nuit/60">{l}</span><span className="tabular-nums">{eur0(v)}</span></div>)}
              </div>
            )}
          </div>
          <div className="mt-1 grid grid-cols-12 text-center text-[11px] text-nuit/60">{MONTHS_SHORT.map((x) => <span key={x}><span className="sm:hidden">{x[0].toUpperCase()}</span><span className="hidden sm:inline">{x}</span></span>)}</div>
        </div>
      </Card>

      <Card title={`Compte d'exploitation – ${label}`}>
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-[860px] whitespace-nowrap text-right text-sm tabular-nums">
            <thead className="bg-ivoire text-xs uppercase tracking-wide text-nuit/55"><tr><th className="sticky left-0 bg-ivoire px-3 py-2 text-left">HT</th><th className="px-3">Budget</th><th className="px-3">Réalisé</th><th className="px-3">Confirmé</th><th className="px-3">Reste à vendre</th><th className="px-3">Projection</th><th className="px-3">Écart budget</th>{showPrev && <th className="px-3">{prevLabel}</th>}</tr></thead>
            <tbody className="divide-y divide-beige-200">
              {table.map((l) => <Fragment key={l.key}>{row(l)}{open.has(l.key) && l.children?.map((c) => row({ key: `${l.key}-${c.code}`, label: c.label, s: c.s, cost: true }, true))}</Fragment>)}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-nuit/60">Projection : pour un mois passé, ce qui est réalisé et confirmé ; pour les autres mois, le budget, ou le confirmé s'il le dépasse. Les charges d'un mois restent au moins au budget tant que le mois n'est pas marqué complet. En vert, l'écart est favorable au résultat.{noCost ? " Le résultat réalisé s'affichera dès que des charges seront saisies." : ''}{!showPrev ? ` La comparaison avec ${year - 1} n'existe qu'à l'année (estimation).` : ''}</p>
        {m.room.r > 0 && <p className="mt-1 text-xs text-nuit/60">Chambres : {fmtEur(m.room.r)} HT, prix moyen {fmtEur(m.room.r / Math.max(1, m.room.s))}, revenu par chambre disponible {fmtEur(m.room.r / Math.max(1, m.room.a))}.</p>}
      </Card>
    </div>
  )
}
