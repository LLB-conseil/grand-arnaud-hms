import { Fragment, useMemo, useState } from 'react'
import { AlertTriangle, ChevronDown, ChevronRight, Download, Plus } from 'lucide-react'
import { supabase, type Enums, type Tables, type Views } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { fmtEur } from '../lib/format'
import { ACTIVITY_LABEL, MONTHS_SHORT, NATURE_LABEL, REVENUE_LINES, amountInput, downloadCsv, parseAmount } from '../lib/finance'
import { Button, Card, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Stat } from '../components/ui'
import Portfolio, { AXES } from '../components/Portfolio'
import BudgetBoard from '../components/BudgetBoard'
import MonthCharges from '../components/MonthCharges'

type Tab = 'synthese' | 'compte' | 'portefeuille' | 'marges' | 'charges' | 'budget'
type OA = Views<'v_operating_account'>
type Cat = Tables<'expense_categories'>
const thisYear = new Date().getFullYear()
/** À partir d'octobre, le pilotage s'ouvre sur l'année budgétaire suivante. */
const defaultYear = new Date().getMonth() >= 9 ? thisYear + 1 : thisYear
const YEARS = [thisYear + 1, thisYear, thisYear - 1, thisYear - 2]
const n = (v: unknown) => Number(v ?? 0)

export default function OperatingAccount() {
  const { can } = useAuth()
  const [tab, setTab] = useState<Tab>('synthese')
  const [year, setYear] = useState(defaultYear)
  const [month, setMonth] = useState(defaultYear > thisYear ? 1 : new Date().getMonth() + 1)
  const [saved, setSaved] = useState(0)
  const [cats, setCats] = useState(false)
  const tabs: [Tab, string][] = [['synthese', 'Budget et réalisé'], ['compte', 'Mois par mois'], ['charges', 'Charges'], ['budget', 'Budget détaillé'], ['portefeuille', 'Portefeuille'], ['marges', 'Marges']]
  return (
    <>
      <PageHeader title="Budget et exploitation" subtitle="Outil de pilotage (chiffre d'affaires facturé HT) – ne remplace pas la comptabilité de votre expert-comptable"
        actions={<select className="input w-auto" value={year} onChange={(e) => setYear(Number(e.target.value))}>{YEARS.map((y) => <option key={y}>{y}</option>)}</select>} />
      <div className="mb-5 flex w-fit flex-wrap rounded-md border border-beige-400 bg-white p-0.5">
        {tabs.map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`rounded px-3 py-1.5 text-sm ${tab === k ? 'bg-nuit text-ivoire' : 'hover:bg-casse'}`}>{l}</button>)}
      </div>
      {tab === 'synthese' && <BudgetBoard year={year} onCharges={(m) => { setMonth(m); setTab('charges') }} />}
      {tab === 'compte' && <Account year={year} />}
      {tab === 'portefeuille' && <Portfolio year={year} />}
      {tab === 'marges' && <ActivityMargins year={year} />}
      {tab === 'charges' && (
        <div className="space-y-5">
          <MonthCharges year={year} month={month} onMonth={setMonth} onSaved={() => setSaved((x) => x + 1)} />
          <Entries key={saved} year={year} />
          {can('finance.write') && (cats ? <Categories /> : <button type="button" className="text-sm text-nuit/60 underline" onClick={() => setCats(true)}>Régler les catégories de charges</button>)}
        </div>
      )}
      {tab === 'budget' && <Budget year={year} />}
    </>
  )
}

/* ------------------------------- Compte -------------------------------- */
function Account({ year }: { year: number }) {
  const [open, setOpen] = useState<Set<string>>(new Set())
  const d = useData(async () => {
    const from = `${year - 1}-01-01`, to = `${year}-12-01`
    const [oa, exp, bud, cats, cash, over] = await Promise.all([
      supabase.from('v_operating_account').select('*').gte('month', from).lte('month', to).order('month'),
      supabase.from('v_expenses_monthly').select('*').gte('month', `${year}-01-01`).lte('month', to),
      supabase.from('v_budget_monthly').select('*').eq('year', year).eq('version', 'budget'),
      supabase.from('expense_categories').select('*').order('sort_order'),
      supabase.from('v_cash_in').select('*').gte('month', `${year}-01-01`).lte('month', to),
      supabase.from('v_budget_overruns').select('*').gte('month', `${year}-01-01`).lte('month', to),
    ])
    return { oa: must(oa) as OA[], exp: must(exp), bud: must(bud), cats: must(cats) as Cat[], cash: must(cash), over: must(over) }
  }, [year], ['supplier_invoices', 'invoices', 'financial_entries'])

  const model = useMemo(() => {
    if (!d.data) return null
    const { oa, exp, bud, cats, cash } = d.data
    const month = (iso: string | null) => Number(iso?.slice(5, 7)) - 1
    const cur = oa.filter((r) => r.month?.startsWith(String(year)))
    const prev = oa.filter((r) => r.month?.startsWith(String(year - 1)))
    const col = (rows: OA[], k: keyof OA) => { const a = Array(12).fill(0); rows.forEach((r) => { a[month(r.month)] += n(r[k]) }); return a as number[] }
    const budLine = (kind: string, codes: string[]) => { const a = Array(12).fill(0); bud.filter((b) => b.line_kind === kind && codes.includes(b.line_code ?? '')).forEach((b) => { a[month(b.month)] += n(b.amount_ht) }); return a as number[] }
    const hasBudget = bud.length > 0
    const varCodes = cats.filter((c) => c.behavior === 'variable').map((c) => c.code)
    const fixCodes = cats.filter((c) => c.behavior === 'fixe').map((c) => c.code)
    const revCodes = REVENUE_LINES.map((r) => r[0])
    type Row = { key: string; label: string; real: number[]; prev: number[]; budget: number[] | null; strong?: boolean; sign?: 1 | -1; children?: Row[] }
    const catRows = (behavior: string): Row[] => cats.filter((c) => c.behavior === behavior).map((c) => {
      const a = Array(12).fill(0); exp.filter((e) => e.category_id === c.id).forEach((e) => { a[month(e.month)] += n(e.amount_ht) })
      return { key: c.code, label: c.name, real: a, prev: Array(12).fill(0), budget: hasBudget ? budLine('charge', [c.code]) : null, sign: -1 as const }
    }).filter((r) => r.real.some(Boolean) || r.budget?.some(Boolean))
    const sub = (a: number[], b: number[]) => a.map((x, i) => x - b[i])
    const ca = col(cur, 'total_ca_ht'), cv = col(cur, 'charges_variables'), cf = col(cur, 'charges_fixes')
    const bCa = budLine('revenu', revCodes), bCv = budLine('charge', varCodes), bCf = budLine('charge', fixCodes)
    const rows: Row[] = [
      ...REVENUE_LINES.map(([k, l]) => ({ key: k, label: l, real: col(cur, k as keyof OA), prev: col(prev, k as keyof OA), budget: hasBudget ? budLine('revenu', [k]) : null })),
      { key: 'total_ca', label: "Chiffre d'affaires HT", real: ca, prev: col(prev, 'total_ca_ht'), budget: hasBudget ? bCa : null, strong: true },
      { key: 'cv', label: 'Charges variables', real: cv, prev: col(prev, 'charges_variables'), budget: hasBudget ? bCv : null, sign: -1, children: catRows('variable') },
      { key: 'mcv', label: 'Marge sur coûts variables', real: sub(ca, cv), prev: col(prev, 'marge_sur_couts_variables'), budget: hasBudget ? sub(bCa, bCv) : null, strong: true },
      { key: 'cf', label: 'Charges fixes', real: cf, prev: col(prev, 'charges_fixes'), budget: hasBudget ? bCf : null, sign: -1, children: catRows('fixe') },
      { key: 'res', label: 'Résultat opérationnel', real: col(cur, 'resultat_operationnel'), prev: col(prev, 'resultat_operationnel'), budget: hasBudget ? sub(sub(bCa, bCv), bCf) : null, strong: true },
    ]
    const cashRow = Array(12).fill(0) as number[]; cash.forEach((c) => { cashRow[month(c.month)] += n(c.amount_ttc) })
    return { rows, hasBudget, cashRow }
  }, [d.data, year])

  if (d.loading && !d.data) return <Loading />
  if (!model) return <ErrorBox message={d.error} />
  const sum = (a: number[]) => a.reduce((s, x) => s + x, 0)
  const res = model.rows.find((r) => r.key === 'res')!, ca = model.rows.find((r) => r.key === 'total_ca')!, mcv = model.rows.find((r) => r.key === 'mcv')!
  const overruns = (d.data?.over ?? []).filter((o) => (o.budget != null && n(o.ecart) > 0) || (o.seuil != null && n(o.realise) > n(o.seuil)))

  function exportCsv() {
    const lines: (string | number)[][] = [['Ligne', ...MONTHS_SHORT, `Total ${year}`, model!.hasBudget ? `Budget ${year}` : '', `Total ${year - 1}`]]
    for (const r of model!.rows) {
      lines.push([r.label, ...r.real, sum(r.real), r.budget ? sum(r.budget) : '', sum(r.prev)])
      for (const c of r.children ?? []) lines.push([`  ${c.label}`, ...c.real, sum(c.real), c.budget ? sum(c.budget) : '', ''])
    }
    lines.push(['Encaissements TTC', ...model!.cashRow, sum(model!.cashRow), '', ''])
    downloadCsv(`compte-exploitation-${year}.csv`, lines)
  }

  const cell = (v: number) => (v === 0 ? <span className="text-nuit/30">–</span> : fmtEur(v))
  return (
    <>
      <ErrorBox message={d.error} />
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Stat label={`CA HT ${year}`} value={fmtEur(sum(ca.real))} sub={sum(ca.prev) ? `${year - 1} : ${fmtEur(sum(ca.prev))}` : undefined} />
        <Stat label="Marge sur coûts variables" value={fmtEur(sum(mcv.real))} sub={sum(ca.real) ? `${Math.round((sum(mcv.real) / sum(ca.real)) * 100)} % du CA` : undefined} />
        <Stat label="Résultat opérationnel" value={fmtEur(sum(res.real))} tone={sum(res.real) < 0 ? 'alert' : 'good'} sub={res.budget ? `Budget : ${fmtEur(sum(res.budget))}` : 'Aucun budget saisi'} />
        <Stat label="Encaissé TTC" value={fmtEur(sum(model.cashRow))} sub="Paiements clients reçus" />
      </div>
      {overruns.length > 0 && (
        <div className="mb-4 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <div className="mb-1 flex items-center gap-1.5 font-medium"><AlertTriangle size={15} /> Dépassements</div>
          {overruns.map((o) => <div key={`${o.code}${o.month}`}>{MONTHS_SHORT[Number(o.month?.slice(5, 7)) - 1]} · {o.name} : {fmtEur(o.realise)}{o.budget != null ? ` pour un budget de ${fmtEur(o.budget)}` : ''}{o.seuil != null && n(o.realise) > n(o.seuil) ? ` (seuil d'alerte ${fmtEur(o.seuil)})` : ''}</div>)}
        </div>
      )}
      <div className="mb-2 flex justify-end"><Button variant="secondary" onClick={exportCsv}><Download size={15} /> Export CSV</Button></div>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[1100px] text-sm">
          <thead className="bg-ivoire text-right text-xs uppercase tracking-wide text-nuit/55">
            <tr><th className="sticky left-0 bg-ivoire px-3 py-2 text-left">{year}</th>{MONTHS_SHORT.map((m) => <th key={m} className="px-2">{m}</th>)}<th className="px-3">Total</th>
              {model.hasBudget && <><th className="px-3">Budget</th><th className="px-3">Écart</th></>}<th className="px-3">{year - 1}</th></tr>
          </thead>
          <tbody className="divide-y divide-beige-200 text-right">
            {model.rows.map((r) => {
              const t = sum(r.real), b = r.budget ? sum(r.budget) : null
              const gap = b === null ? null : (r.sign === -1 ? b - t : t - b)
              const isOpen = open.has(r.key)
              return (
                <Fragment key={r.key}>
                  <tr className={r.strong ? 'bg-casse font-semibold' : ''}>
                    <td className="sticky left-0 bg-inherit px-3 py-2 text-left">
                      {r.children?.length ? <button className="flex items-center gap-1" onClick={() => setOpen((s) => { const x = new Set(s); if (x.has(r.key)) x.delete(r.key); else x.add(r.key); return x })}>
                        {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{r.label}</button> : r.label}
                    </td>
                    {r.real.map((v, i) => <td key={i} className="px-2">{cell(v)}</td>)}
                    <td className="px-3 font-semibold">{fmtEur(t)}</td>
                    {model.hasBudget && <><td className="px-3">{b === null ? '—' : fmtEur(b)}</td>
                      <td className={`px-3 ${gap === null ? '' : gap < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{gap === null ? '—' : <>{fmtEur(gap)}{b ? <span className="ml-1 text-xs">({gap >= 0 ? '+' : ''}{Math.round((gap / Math.abs(b)) * 100)} %)</span> : null}</>}</td></>}
                    <td className="px-3 text-nuit/60">{fmtEur(sum(r.prev))}</td>
                  </tr>
                  {isOpen && r.children?.map((c) => (
                    <tr key={c.key} className="text-nuit/75">
                      <td className="sticky left-0 bg-white py-1.5 pl-9 pr-3 text-left">{c.label}</td>
                      {c.real.map((v, i) => <td key={i} className="px-2">{cell(v)}</td>)}
                      <td className="px-3">{fmtEur(sum(c.real))}</td>
                      {model.hasBudget && <><td className="px-3">{c.budget ? fmtEur(sum(c.budget)) : '—'}</td><td className="px-3">{c.budget ? fmtEur(sum(c.budget) - sum(c.real)) : '—'}</td></>}
                      <td />
                    </tr>
                  ))}
                </Fragment>
              )
            })}
            <tr className="text-nuit/60"><td className="sticky left-0 bg-white px-3 py-2 text-left">Encaissements clients TTC</td>{model.cashRow.map((v, i) => <td key={i} className="px-2">{cell(v)}</td>)}<td className="px-3">{fmtEur(sum(model.cashRow))}</td>{model.hasBudget && <><td /><td /></>}<td /></tr>
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-nuit/55">CA = factures et avoirs émis (les acomptes ne sont comptés qu'une fois, sur la facture finale). Charges = factures fournisseurs validées + écritures manuelles. Les encaissements (trésorerie) sont présentés à part.</p>
    </>
  )
}

/* ------------------------------ Écritures ------------------------------- */
function Entries({ year }: { year: number }) {
  const { can, establishment } = useAuth()
  const d = useData(async () => {
    const [e, c] = await Promise.all([
      supabase.from('financial_entries').select('*, expense_categories(name)').gte('month', `${year}-01-01`).lte('month', `${year}-12-01`).eq('monthly_grid', false).order('month', { ascending: false }).order('created_at', { ascending: false }),
      supabase.from('expense_categories').select('id, name').eq('active', true).order('sort_order'),
    ])
    return { entries: must(e) as (Tables<'financial_entries'> & { expense_categories: { name: string } | null })[], cats: must(c) }
  }, [year], ['financial_entries'])
  const blank = { month: `${year}-${String(new Date().getMonth() + 1).padStart(2, '0')}`, direction: 'charge', category_id: '', nature: 'autre', activity: '', label: '', amount: '', repeat: false }
  const [f, setF] = useState(blank)
  const [open, setOpen] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function save() {
    const amount = parseAmount(f.amount)
    if (!establishment || !f.label.trim() || amount === null || !f.month) { setErr('Mois, libellé et montant sont obligatoires.'); return }
    if (f.direction === 'charge' && !f.category_id) { setErr('Choisissez une catégorie de charge.'); return }
    const start = Number(f.month.slice(5, 7))
    const months = f.repeat ? Array.from({ length: 13 - start }, (_, i) => start + i) : [start]
    setBusy(true); setErr(null)
    const { error } = await supabase.from('financial_entries').insert(months.map((m) => ({
      establishment_id: establishment.id, month: `${f.month.slice(0, 4)}-${String(m).padStart(2, '0')}-01`, direction: f.direction,
      category_id: f.direction === 'charge' ? f.category_id : null, revenue_nature: f.direction === 'revenu' ? (f.nature as Enums<'revenue_nature'>) : null,
      activity: f.direction === 'revenu' && f.activity ? (f.activity as Enums<'revenue_activity'>) : null,
      amount_ht: amount, label: f.label.trim(), recurring: f.repeat,
    })))
    setBusy(false)
    if (error) setErr(humanError(error)); else { setOpen(false); setF(blank); void d.reload() }
  }
  async function del(id: string) {
    if (!confirm('Supprimer cette écriture ?')) return
    const { error } = await supabase.from('financial_entries').delete().eq('id', id)
    if (error) setErr(humanError(error)); else void d.reload()
  }

  return (
    <Card title="Autres écritures" actions={can('finance.write') && <Button variant="secondary" onClick={() => setOpen(true)}><Plus size={15} /> Nouvelle écriture</Button>}>
      <p className="mb-3 text-sm text-nuit/60">Pour une charge répétée chaque mois, ou un revenu non facturé ici. Les montants s'ajoutent à la saisie du mois : ne comptez pas deux fois la même charge.</p>
      <ErrorBox message={err ?? d.error} />
      {d.loading && !d.data ? <Loading /> : d.data?.entries.length === 0 ? <Empty>Aucune écriture pour {year}.</Empty> : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Mois</th><th>Libellé</th><th>Type</th><th>Catégorie / nature</th><th className="text-right">Montant HT</th><th /></tr></thead>
          <tbody className="divide-y divide-beige-200">
            {d.data?.entries.map((e) => (
              <tr key={e.id}>
                <td className="py-2">{MONTHS_SHORT[Number(e.month.slice(5, 7)) - 1]} {e.month.slice(0, 4)}</td>
                <td>{e.label}{e.recurring && <span className="ml-1 text-xs text-nuit/45">(mensuelle)</span>}</td>
                <td>{e.direction === 'charge' ? 'Charge' : 'Revenu'}</td>
                <td>{e.direction === 'charge' ? e.expense_categories?.name : `${e.revenue_nature ? NATURE_LABEL[e.revenue_nature] : ''}${e.activity ? ` · ${ACTIVITY_LABEL[e.activity]}` : ''}`}</td>
                <td className={`text-right ${e.direction === 'charge' ? 'text-rose-800' : 'text-emerald-800'}`}>{fmtEur(e.amount_ht)}</td>
                <td className="text-right">{can('finance.write') && <button className="text-xs text-nuit/50 hover:text-rose-700" onClick={() => void del(e.id)}>Supprimer</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Nouvelle écriture"
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Annuler</Button><Button busy={busy} onClick={() => void save()}>Enregistrer</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><ErrorBox message={err} /></div>
          <Field label="Type"><select className="input" value={f.direction} onChange={(e) => setF({ ...f, direction: e.target.value })}><option value="charge">Charge</option><option value="revenu">Revenu</option></select></Field>
          <Field label="Mois"><input className="input" type="month" value={f.month} onChange={(e) => setF({ ...f, month: e.target.value })} /></Field>
          {f.direction === 'charge'
            ? <div className="sm:col-span-2"><Field label="Catégorie *"><select className="input" value={f.category_id} onChange={(e) => setF({ ...f, category_id: e.target.value })}><option value="">—</option>{d.data?.cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field></div>
            : <>
              <Field label="Nature"><select className="input" value={f.nature} onChange={(e) => setF({ ...f, nature: e.target.value })}>{Object.entries(NATURE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
              <Field label="Activité"><select className="input" value={f.activity} onChange={(e) => setF({ ...f, activity: e.target.value })}><option value="">—</option>{Object.entries(ACTIVITY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            </>}
          <Field label="Libellé *"><input className="input" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></Field>
          <Field label="Montant HT *"><input className="input" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={f.repeat} onChange={(e) => setF({ ...f, repeat: e.target.checked })} /> Répéter chaque mois jusqu'à décembre</label>
        </div>
      </Modal>
    </Card>
  )
}

/* -------------------------------- Budget -------------------------------- */
function Budget({ year }: { year: number }) {
  const { can, establishment } = useAuth()
  const d = useData(async () => {
    const [b, c] = await Promise.all([
      supabase.from('budgets').select('*, budget_months(month, amount_ht)').eq('year', year).eq('version', 'budget').order('line_kind', { ascending: false }).order('label'),
      supabase.from('expense_categories').select('id, code, name').eq('active', true).order('sort_order'),
    ])
    return { lines: must(b) as (Tables<'budgets'> & { budget_months: { month: number; amount_ht: number }[] })[], cats: must(c) }
  }, [year], ['budgets'])
  const [f, setF] = useState({ kind: 'revenu', code: '', amount: '', prev: '', weights: '' })
  const [open, setOpen] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const options = f.kind === 'revenu' ? REVENUE_LINES : (d.data?.cats ?? []).map((c) => [c.code, c.name] as [string, string])
  const used = new Set((d.data?.lines ?? []).filter((l) => l.line_kind === f.kind).map((l) => l.line_code))

  async function save() {
    const amount = parseAmount(f.amount)
    if (!establishment || !f.code || amount === null) { setErr('Ligne et montant annuel obligatoires.'); return }
    let weights: number[] | null = null
    if (f.weights.trim()) {
      weights = f.weights.split(/[;\s]+/).filter(Boolean).map((x) => Number(x.replace(',', '.')))
      if (weights.length !== 12 || weights.some((x) => !Number.isFinite(x) || x < 0)) { setErr('Saisonnalité : 12 coefficients positifs (janvier à décembre).'); return }
    }
    setBusy(true); setErr(null)
    const ins = await supabase.from('budgets').insert({
      establishment_id: establishment.id, year, version: 'budget', line_kind: f.kind, line_code: f.code,
      label: options.find((o) => o[0] === f.code)?.[1] ?? f.code, annual_amount_ht: amount, reference_previous_year: parseAmount(f.prev),
    }).select('id').single()
    if (ins.error) { setBusy(false); setErr(humanError(ins.error)); return }
    const sp = await supabase.rpc('spread_budget', { p_budget: ins.data.id, p_weights: weights })
    setBusy(false)
    if (sp.error) setErr(humanError(sp.error)); else { setOpen(false); setF({ kind: f.kind, code: '', amount: '', prev: '', weights: f.weights }); void d.reload() }
  }
  async function setMonth(budgetId: string, month: number, value: string) {
    const v = parseAmount(value)
    if (v === null) return
    const { error } = await supabase.from('budget_months').update({ amount_ht: v }).eq('budget_id', budgetId).eq('month', month)
    if (error) { setErr(humanError(error)); return }
    const line = d.data?.lines.find((l) => l.id === budgetId)
    const total = (line?.budget_months ?? []).reduce((s, m) => s + (m.month === month ? v : n(m.amount_ht)), 0)
    await supabase.from('budgets').update({ annual_amount_ht: Math.round(total * 100) / 100 }).eq('id', budgetId)
    void d.reload()
  }
  async function del(id: string) {
    if (!confirm('Supprimer cette ligne de budget ?')) return
    const { error } = await supabase.from('budgets').delete().eq('id', id)
    if (error) setErr(humanError(error)); else void d.reload()
  }
  async function toggleValidated(l: Tables<'budgets'>) {
    const { error } = await supabase.from('budgets').update({ validated: !l.validated }).eq('id', l.id)
    if (error) setErr(humanError(error)); else void d.reload()
  }

  const lines = d.data?.lines ?? []
  const totals = (kind: string) => lines.filter((l) => l.line_kind === kind).reduce((s, l) => s + n(l.annual_amount_ht), 0)
  const write = can('finance.write')
  return (
    <div className="space-y-5">
    <Card title={`Budget ${year}`} actions={write && <Button variant="secondary" onClick={() => setOpen(true)}><Plus size={15} /> Ajouter une ligne</Button>}>
      <p className="mb-3 text-sm text-nuit/60">Montants HT. Chaque ligne est répartie sur 12 mois (à plat ou selon une saisonnalité) ; chaque mois reste modifiable. Revenus prévus : {fmtEur(totals('revenu'))} · Charges prévues : {fmtEur(totals('charge'))} · Résultat prévu : {fmtEur(totals('revenu') - totals('charge'))}</p>
      <ErrorBox message={err ?? d.error} />
      {d.loading && !d.data ? <Loading /> : lines.length === 0 ? <Empty>Aucun budget pour {year}.</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1150px] text-sm">
            <thead className="text-right text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2 text-left">Ligne</th>{MONTHS_SHORT.map((m) => <th key={m} className="px-1">{m}</th>)}<th className="px-2">Année</th><th className="px-2">N-1</th><th /></tr></thead>
            <tbody className="divide-y divide-beige-200">
              {lines.map((l) => (
                <tr key={l.id}>
                  <td className="py-1.5 pr-2"><span className={l.line_kind === 'revenu' ? 'text-emerald-800' : 'text-rose-800'}>{l.line_kind === 'revenu' ? '＋' : '－'}</span> {l.label}
                    <button disabled={!write} onClick={() => void toggleValidated(l)} className={`ml-2 rounded px-1.5 text-[11px] ${l.validated ? 'bg-emerald-100 text-emerald-900' : 'bg-beige-200 text-nuit/60'}`}>{l.validated ? 'validé' : 'brouillon'}</button></td>
                  {Array.from({ length: 12 }, (_, i) => {
                    const m = l.budget_months.find((x) => x.month === i + 1)
                    return <td key={i} className="px-0.5"><input key={`${l.id}-${i}-${m?.amount_ht}`} className="w-[72px] rounded border border-transparent bg-transparent px-1 py-0.5 text-right hover:border-beige-400 focus:border-or focus:bg-white" disabled={!write}
                      defaultValue={amountInput(m ? n(m.amount_ht) : null)} onBlur={(e) => { if (parseAmount(e.target.value) !== (m ? n(m.amount_ht) : null)) void setMonth(l.id, i + 1, e.target.value) }} /></td>
                  })}
                  <td className="px-2 text-right font-semibold">{fmtEur(l.annual_amount_ht)}</td>
                  <td className="px-2 text-right text-nuit/55">{l.reference_previous_year != null ? fmtEur(l.reference_previous_year) : '—'}</td>
                  <td className="pl-2 text-right">{write && <button className="text-xs text-nuit/50 hover:text-rose-700" onClick={() => void del(l.id)}>Suppr.</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Nouvelle ligne de budget"
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Annuler</Button><Button busy={busy} onClick={() => void save()}>Créer et répartir</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><ErrorBox message={err} /></div>
          <Field label="Type"><select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value, code: '' })}><option value="revenu">Chiffre d'affaires</option><option value="charge">Charge</option></select></Field>
          <Field label="Ligne"><select className="input" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })}><option value="">—</option>{options.filter((o) => !used.has(o[0])).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field label="Montant annuel HT *"><input className="input" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
          <Field label="Référence N-1 (facultatif)" hint="Chiffre de l'année précédente, s'il est connu"><input className="input" inputMode="decimal" value={f.prev} onChange={(e) => setF({ ...f, prev: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Field label="Saisonnalité (facultatif)" hint="12 coefficients de janvier à décembre, ex. 1 1 2 3 5 6 6 5 5 3 1 1. Vide = réparti à plat.">
            <input className="input" value={f.weights} onChange={(e) => setF({ ...f, weights: e.target.value })} /></Field></div>
        </div>
      </Modal>
    </Card>
    <BudgetWorkbook year={year} />
    </div>
  )
}

/* ------------------------------ Catégories ------------------------------ */
function Categories() {
  const { establishment } = useAuth()
  const d = useData(async () => must(await supabase.from('expense_categories').select('*').order('sort_order')) as Cat[], [])
  const [err, setErr] = useState<string | null>(null)
  const [f, setF] = useState({ code: '', name: '', behavior: 'variable' })

  async function patch(id: string, p: Partial<Cat>) {
    const { error } = await supabase.from('expense_categories').update(p).eq('id', id)
    if (error) setErr(humanError(error)); else void d.reload()
  }
  async function add() {
    if (!establishment || !f.code.trim() || !f.name.trim()) { setErr('Code et nom obligatoires.'); return }
    const { error } = await supabase.from('expense_categories').insert({ establishment_id: establishment.id, code: f.code.trim().toUpperCase(), name: f.name.trim(), behavior: f.behavior, sort_order: (d.data?.length ?? 0) + 1 })
    if (error) setErr(humanError(error)); else { setF({ code: '', name: '', behavior: 'variable' }); void d.reload() }
  }

  return (
    <Card title="Catégories de charges">
      <p className="mb-3 text-sm text-nuit/60">Fixe ou variable détermine la place dans le compte d'exploitation. Le seuil d'alerte mensuel (HT) déclenche un avertissement en cas de dépassement.</p>
      <ErrorBox message={err ?? d.error} />
      {d.loading && !d.data ? <Loading /> : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Code</th><th>Nom</th><th>Comportement</th><th>Activité (marges)</th><th>Maîtrisable</th><th>Seuil d'alerte / mois</th><th>Active</th></tr></thead>
          <tbody className="divide-y divide-beige-200">
            {d.data?.map((c) => (
              <tr key={c.id}>
                <td className="py-1.5 font-mono text-xs">{c.code}</td>
                <td><input className="input py-1" defaultValue={c.name} onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && void patch(c.id, { name: e.target.value.trim() })} /></td>
                <td><select className="input w-auto py-1" value={c.behavior} onChange={(e) => void patch(c.id, { behavior: e.target.value })}><option value="variable">Variable</option><option value="fixe">Fixe</option></select></td>
                <td><select className="input w-auto py-1" value={c.axis ?? ''} onChange={(e) => void patch(c.id, { axis: e.target.value || null })}><option value="">Frais généraux</option>{AXES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
                <td><input type="checkbox" checked={c.controllable} onChange={(e) => void patch(c.id, { controllable: e.target.checked })} /></td>
                <td><input className="input w-32 py-1" inputMode="decimal" placeholder="—" defaultValue={amountInput(c.alert_monthly_threshold)} onBlur={(e) => { const v = parseAmount(e.target.value); if (v !== (c.alert_monthly_threshold == null ? null : n(c.alert_monthly_threshold))) void patch(c.id, { alert_monthly_threshold: v }) }} /></td>
                <td><input type="checkbox" checked={c.active} onChange={(e) => void patch(c.id, { active: e.target.checked })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="mt-4 grid gap-2 border-t border-beige-200 pt-3 sm:grid-cols-4">
        <input className="input" placeholder="Code (ex. ASSUR)" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} />
        <input className="input" placeholder="Nom (ex. Assurances)" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <select className="input" value={f.behavior} onChange={(e) => setF({ ...f, behavior: e.target.value })}><option value="variable">Variable</option><option value="fixe">Fixe</option></select>
        <Button variant="secondary" onClick={() => void add()}>Ajouter la catégorie</Button>
      </div>
    </Card>
  )
}

/** Classeur budgétaire importé (budget, portefeuille, complément à conquérir, réalisé N-1), ligne à ligne. */
function BudgetWorkbook({ year }: { year: number }) {
  const [version, setVersion] = useState('budget')
  const d = useData(async () => must(await supabase.from('budget_details').select('section, line, unit, month, value, sort_order, source').eq('year', version === 'realise' ? year - 1 : year).eq('version', version).order('sort_order')) as { section: string; line: string; unit: string; month: number | null; value: number; sort_order: number; source: string }[], [year, version])
  const rows = useMemo(() => {
    const m = new Map<string, { section: string; line: string; unit: string; order: number; months: (number | null)[]; total: number | null }>()
    for (const r of d.data ?? []) {
      const k = r.line
      if (!m.has(k)) m.set(k, { section: r.section, line: r.line, unit: r.unit, order: r.sort_order, months: Array(12).fill(null), total: null })
      const x = m.get(k)!
      if (r.month == null) x.total = Number(r.value); else x.months[r.month - 1] = Number(r.value)
    }
    return [...m.values()].sort((a, b) => a.order - b.order)
  }, [d.data])
  const fmt = (v: number | null, unit: string) => v == null ? '' : unit === 'ratio' ? `${(v * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %` : unit === 'chambres_nuit' ? Math.round(v).toLocaleString('fr-FR') : unit === 'eur' ? v.toLocaleString('fr-FR', { maximumFractionDigits: 0 }) + ' €' : Math.round(v).toLocaleString('fr-FR')
  const VERSIONS: [string, string][] = [['budget', `Détail du budget ${year}`], ['cdr', 'Compte de résultat 2025-2026'], ['portefeuille', 'Portefeuille figé au 18/11/2026'], ['complement', 'Complément figé au 18/11/2026'], ['realise', `Réalisé ${year - 1} importé`]]
  const [shown, setShown] = useState(false)
  if (!d.loading && (d.data?.length ?? 0) === 0 && version === 'budget') return null
  if (!shown) return <button type="button" className="text-sm text-nuit/60 underline" onClick={() => setShown(true)}>Afficher les archives (classeurs Excel importés, données 2025-2026 non utilisées comme référence)</button>
  return (
    <Card title="Archives – classeurs Excel importés" actions={<div className="flex flex-wrap gap-1">{VERSIONS.map(([k, l]) => <button key={k} type="button" onClick={() => setVersion(k)} className={`rounded px-2 py-1 text-xs ${version === k ? 'bg-nuit text-ivoire' : 'border border-beige-300 hover:bg-casse'}`}>{l}</button>)}</div>}>
      <p className="mb-3 text-sm text-nuit/60">Archive en lecture seule : ces chiffres ne servent plus de référence. Le portefeuille et le complément à conquérir sont désormais calculés en temps réel (onglet Portefeuille). Reprise fidèle du fichier {d.data?.[0]?.source ?? ''}.{version === 'cdr' ? ' Le résultat opérationnel du compte d\'exploitation ci-dessous correspond au résultat avant amortissements et charges financières.' : ''} Montants en € HT, nuitées en chambres-nuit.</p>
      {version === 'cdr' && d.data && d.data.length > 0 ? <CdrTable data={d.data} /> : d.loading && !d.data ? <Loading /> : rows.length === 0 ? <Empty>Aucune donnée pour cette version.</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-sm">
            <thead className="text-right text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2 text-left">Poste</th>{MONTHS_SHORT.map((m) => <th key={m} className="px-1">{m}</th>)}<th className="px-2">Année</th></tr></thead>
            <tbody className="divide-y divide-beige-200">
              {rows.map((r, i) => (
                <Fragment key={r.line}>
                  {(i === 0 || rows[i - 1].section !== r.section) && <tr><td colSpan={14} className="pt-3 text-xs font-semibold uppercase tracking-wide text-or-dark">{r.section}</td></tr>}
                  <tr className={/^(total|ca total)/i.test(r.line) ? 'font-semibold' : ''}>
                    <td className="py-1 pr-2">{r.line}</td>
                    {r.months.map((v, k) => <td key={k} className="px-1 text-right">{fmt(v, r.unit)}</td>)}
                    <td className="px-2 text-right font-medium">{fmt(r.total, r.unit)}</td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

function CdrTable({ data }: { data: { section: string; line: string; value: number; sort_order: number }[] }) {
  const cols = ['Réalisé 2025', 'Budget 2026', 'Réel au 31/08/2026', 'Atterrissage 2026', 'Budget 2027']
  const lines = [...new Map(data.map((r) => [r.line, r.sort_order])).entries()].sort((a, b) => a[1] - b[1]).map(([l]) => l)
  const v = (l: string, c: string) => data.find((r) => r.line === l && r.section === c)?.value
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="text-right text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2 text-left">Compte de résultat</th>{cols.map((c) => <th key={c} className="px-2">{c}</th>)}</tr></thead>
        <tbody className="divide-y divide-beige-200">
          {lines.map((l) => {
            const strong = /^(Résultat|Produits d'exploitation|Charges d'exploitation)/.test(l)
            return (
              <tr key={l} className={strong ? 'font-semibold' : ''}>
                <td className={`py-1 pr-2 ${l.startsWith('*') ? 'pl-4 text-nuit/70' : ''}`}>{l}</td>
                {cols.map((c) => { const x = v(l, c); return <td key={c} className={`px-2 text-right ${x != null && Number(x) < 0 ? 'text-rose-700' : ''}`}>{x == null ? '' : Math.round(Number(x)).toLocaleString('fr-FR')}</td> })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/* ------------------------------- Marges -------------------------------- */
const PERIOD_MONTHS: [string, string, number[]][] = [['annee', 'Année', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]], ['t1', 'T1', [1, 2, 3]], ['t2', 'T2', [4, 5, 6]], ['t3', 'T3', [7, 8, 9]], ['t4', 'T4', [10, 11, 12]],
  ...MONTHS_SHORT.map((m, i): [string, string, number[]] => [`m${i + 1}`, m, [i + 1]])]

function ActivityMargins({ year }: { year: number }) {
  const d = useData(async () => (must(await supabase.rpc('activity_margins', { p_year: year })) ?? []) as { month: string; axis: string; ca_ht: number; couts_directs: number }[], [year])
  const [period, setPeriod] = useState('annee')
  const months = PERIOD_MONTHS.find((p) => p[0] === period)![2]
  const rows = useMemo(() => {
    const m = new Map<string, { ca: number; co: number }>()
    for (const r of d.data ?? []) {
      if (!months.includes(Number(r.month.slice(5, 7)))) continue
      const x = m.get(r.axis) ?? { ca: 0, co: 0 }; x.ca += n(r.ca_ht); x.co += n(r.couts_directs); m.set(r.axis, x)
    }
    return m
  }, [d.data, months])
  const tot = [...rows.values()].reduce((a, x) => ({ ca: a.ca + x.ca, co: a.co + x.co }), { ca: 0, co: 0 })
  const fg = rows.get('frais_generaux') ?? { ca: 0, co: 0 }
  const pc = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10} %` : '—')
  return (
    <Card title={`Marges par activité ${year}`} actions={<select className="input w-auto" value={period} onChange={(e) => setPeriod(e.target.value)}>{PERIOD_MONTHS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}>
      <ErrorBox message={d.error} />
      {d.loading && !d.data ? <Loading /> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="text-right text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2 text-left">Activité</th><th className="px-2">CA HT réalisé</th><th className="px-2">Coûts directs</th><th className="px-2">Marge sur coûts directs</th><th className="px-2">Taux de marge</th></tr></thead>
            <tbody className="divide-y divide-beige-200 text-right">
              {AXES.map(([k, l]) => { const x = rows.get(k) ?? { ca: 0, co: 0 }; return (
                <tr key={k}><td className="py-1.5 text-left">{l}</td><td className="px-2">{fmtEur(x.ca)}</td><td className="px-2">{fmtEur(x.co)}</td>
                  <td className={`px-2 ${x.ca - x.co < 0 ? 'text-rose-700' : ''}`}>{fmtEur(x.ca - x.co)}</td><td className="px-2">{pc(x.ca - x.co, x.ca)}</td></tr>) })}
              <tr className="font-semibold"><td className="py-1.5 text-left">Total marges sur coûts directs</td><td className="px-2">{fmtEur(tot.ca - fg.ca)}</td><td className="px-2">{fmtEur(tot.co - fg.co)}</td><td className="px-2">{fmtEur(tot.ca - fg.ca - (tot.co - fg.co))}</td><td className="px-2">{pc(tot.ca - fg.ca - (tot.co - fg.co), tot.ca - fg.ca)}</td></tr>
              <tr><td className="py-1.5 text-left">Frais généraux non affectés</td><td className="px-2" /><td className="px-2">{fmtEur(fg.co)}</td><td className="px-2">− {fmtEur(fg.co)}</td><td /></tr>
              <tr className="font-semibold"><td className="py-1.5 text-left">Résultat de gestion</td><td className="px-2">{fmtEur(tot.ca)}</td><td className="px-2">{fmtEur(tot.co)}</td><td className={`px-2 ${tot.ca - tot.co < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{fmtEur(tot.ca - tot.co)}</td><td className="px-2">{pc(tot.ca - tot.co, tot.ca)}</td></tr>
            </tbody>
          </table>
        </div>
      )}
      <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-nuit/60">
        <li>CA HT réalisé : factures émises nettes des avoirs (hors taxe de séjour).</li>
        <li>Coûts directs d'une activité : factures fournisseurs validées et écritures dont la catégorie est rattachée à cette activité (onglet Charges, « Régler les catégories »), factures fournisseurs rattachées à un dossier événementiel, coûts saisis dans l'onglet Rentabilité des dossiers, coût matière du catalogue des prestations confirmées.</li>
        <li>Marge sur coûts directs = CA HT − coûts directs ; taux de marge = marge ÷ CA HT. Le taux de marque commercial (marge ÷ prix de vente HT) est le même rapport ici ; le coefficient (CA ÷ coûts) figure dans chaque dossier.</li>
        <li>Frais généraux : catégories non rattachées à une activité (énergie, assurances, administration…). Résultat de gestion = total des marges − frais généraux. Évitez de saisir dans un dossier un coût déjà couvert par une facture fournisseur rattachée à ce même dossier.</li>
      </ul>
    </Card>
  )
}
