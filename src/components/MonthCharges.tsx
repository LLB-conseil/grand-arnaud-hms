import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { fmtEur } from '../lib/format'
import { MONTHS_SHORT, amountInput, parseAmount } from '../lib/finance'
import { Button, Card, ErrorBox, Loading } from './ui'

const sum = (l: { amount_ht: number | null }[]) => l.reduce((t, x) => t + Number(x.amount_ht ?? 0), 0)

/** Saisie des charges réelles d'un mois, face au budget : une case par catégorie. */
export default function MonthCharges({ year, month, onMonth, onSaved }: { year: number; month: number; onMonth: (m: number) => void; onSaved: () => void }) {
  const { can, establishment } = useAuth()
  const write = can('finance.write')
  const iso = `${year}-${String(month).padStart(2, '0')}-01`
  const d = useData(async () => {
    const [c, b, e, g, x] = await Promise.all([
      supabase.from('expense_categories').select('id, code, name, behavior, active').order('sort_order'),
      supabase.from('v_budget_monthly').select('line_code, amount_ht').eq('month', iso).eq('version', 'budget').eq('line_kind', 'charge'),
      supabase.from('v_expenses_monthly').select('category_id, amount_ht').eq('month', iso),
      supabase.from('financial_entries').select('category_id, amount_ht').eq('month', iso).eq('monthly_grid', true),
      supabase.from('expense_months').select('month').eq('month', iso),
    ])
    return { cats: must(c), budget: must(b), all: must(e), grid: must(g), done: must(x).length > 0, iso }
  }, [iso])
  const [v, setV] = useState<Record<string, string>>({})
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  useEffect(() => {
    if (!d.data || d.data.iso !== iso) return
    setV(Object.fromEntries(d.data.grid.map((g) => [g.category_id!, amountInput(Number(g.amount_ht))]))); setDone(d.data.done)
  }, [d.data, iso])
  useEffect(() => { setMsg(null) }, [iso])

  const rows = useMemo(() => (d.data?.cats ?? []).map((c) => {
    const grid = sum((d.data?.grid ?? []).filter((g) => g.category_id === c.id)), all = sum((d.data?.all ?? []).filter((e) => e.category_id === c.id))
    return { ...c, budget: sum((d.data?.budget ?? []).filter((b) => b.line_code === c.code)), other: Math.round((all - grid) * 100) / 100, had: (d.data?.grid ?? []).some((g) => g.category_id === c.id) }
  }).filter((c) => c.active || c.budget || c.other || c.had), [d.data])
  const val = (id: string) => parseAmount(v[id] ?? '')
  const bad = rows.filter((r) => (v[r.id] ?? '').trim() !== '' && val(r.id) === null)
  const total = rows.reduce((t, r) => ({ b: t.b + r.budget, o: t.o + r.other, m: t.m + (val(r.id) ?? 0) }), { b: 0, o: 0, m: 0 })
  const dirty = d.data && (done !== d.data.done || rows.some((r) => { const g = d.data!.grid.find((x) => x.category_id === r.id); return val(r.id) !== (g ? Number(g.amount_ht) : null) }))

  async function save() {
    if (!establishment) return
    if (bad.length) { setMsg({ ok: false, text: `Montant illisible : ${bad.map((r) => r.name).join(', ')}.` }); return }
    const empty = rows.filter((r) => r.budget > 0 && !r.other && val(r.id) === null)
    if (done && empty.length && !confirm(`Le mois est marqué complet, mais ${empty.length} charge(s) prévue(s) au budget sont vides : ${empty.map((r) => r.name).join(', ')}. Elles compteront pour 0 €. Continuer ?`)) return
    setBusy(true); setMsg(null)
    const { error } = await supabase.rpc('save_month_charges', { p_est: establishment.id, p_month: iso, p_done: done, p_lines: rows.filter((r) => r.had || val(r.id) !== null).map((r) => ({ category_id: r.id, amount: val(r.id) })) })
    setBusy(false)
    if (error) { setMsg({ ok: false, text: humanError(error) }); return }
    setMsg({ ok: true, text: `Charges de ${MONTHS_SHORT[month - 1]} ${year} enregistrées.` }); await d.reload(); onSaved()
  }
  const go = (m: number) => { if (!dirty || confirm('Les montants saisis ne sont pas enregistrés. Changer de mois quand même ?')) onMonth(m) }

  return (
    <Card title="Charges du mois" actions={<select className="input w-auto" aria-label="Mois des charges" value={month} onChange={(e) => go(Number(e.target.value))}>{MONTHS_SHORT.map((m, i) => <option key={m} value={i + 1}>{m} {year}</option>)}</select>}>
      <p className="mb-3 text-sm text-nuit/60">Reportez les montants HT de votre comptable ou de vos factures. Une case vide reste à saisir ; tapez 0 s'il n'y a rien eu.</p>
      <ErrorBox message={d.error ?? (msg && !msg.ok ? msg.text : null)} />
      {d.loading && !d.data ? <Loading /> : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-right text-sm tabular-nums">
              <thead className="text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2 text-left">Catégorie</th><th className="px-2">Budget</th><th className="px-2">Déjà enregistré ailleurs</th><th className="px-2">Montant du mois HT</th><th className="px-2">Écart</th></tr></thead>
              {(['variable', 'fixe'] as const).map((k) => (
                <tbody key={k} className="divide-y divide-beige-200">
                  <tr><th colSpan={5} className="pt-3 text-left text-xs font-semibold uppercase tracking-wide text-or-dark">{k === 'variable' ? 'Charges variables' : 'Charges fixes'}</th></tr>
                  {rows.filter((r) => (r.behavior === 'variable') === (k === 'variable')).map((r) => {
                    const x = val(r.id), gap = r.budget - r.other - (x ?? 0), filled = x !== null || r.other > 0
                    return (
                      <tr key={r.id}>
                        <td className="py-1.5 text-left">{r.name}</td>
                        <td className="px-2 text-nuit/60">{r.budget ? fmtEur(r.budget) : '—'}</td>
                        <td className="px-2 text-nuit/60">{r.other ? fmtEur(r.other) : '—'}</td>
                        <td className="px-2"><input className="input ml-auto !w-32 text-right" inputMode="decimal" aria-label={r.name} disabled={!write} value={v[r.id] ?? ''} onChange={(e) => { setV({ ...v, [r.id]: e.target.value }); setMsg(null) }} /></td>
                        <td className={`px-2 ${!filled ? 'text-nuit/30' : gap < -0.005 ? 'text-rose-700' : 'text-emerald-700'}`}>{filled ? fmtEur(gap) : '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              ))}
              <tfoot><tr className="border-t-2 border-beige-400 font-semibold"><td className="py-2 text-left">Total</td><td className="px-2">{fmtEur(total.b)}</td><td className="px-2">{fmtEur(total.o)}</td><td className="px-2">{fmtEur(total.m)}</td><td className="px-2">{fmtEur(total.b - total.o - total.m)}</td></tr></tfoot>
            </table>
          </div>
          {write && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <label className="mr-auto flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={done} onChange={(e) => { setDone(e.target.checked); setMsg(null) }} /> Toutes les charges de {MONTHS_SHORT[month - 1]} sont saisies</label>
              {msg?.ok && <span role="status" className="text-sm text-emerald-700">{msg.text}</span>}
              <Button variant="ghost" onClick={() => { setV((o) => ({ ...o, ...Object.fromEntries(rows.filter((r) => r.behavior !== 'variable' && r.budget && !r.other && !(o[r.id] ?? '').trim()).map((r) => [r.id, amountInput(r.budget)])) })); setMsg(null) }}>Reprendre le budget des charges fixes</Button>
              <Button busy={busy} disabled={!dirty} onClick={() => void save()}>Enregistrer</Button>
            </div>
          )}
        </>
      )}
    </Card>
  )
}
