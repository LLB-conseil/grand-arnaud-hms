import { useState } from 'react'
import { supabase, type Tables } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { addDays, fmtDate, fmtEur, todayISO } from '../lib/format'
import { Badge, Button, Card, Empty, ErrorBox, Field, Loading, Modal } from './ui'

type Competitor = Tables<'competitors'>
type Rate = Tables<'competitor_rates'> & { competitors: { name: string } | null }
type Bench = Tables<'revenue_benchmark_daily'>

const SEGMENT: Record<string, string> = {
  les_deux: 'Hébergement et événements', hebergement: 'Hébergement', evenementiel: 'Événementiel', reference: 'Repère haut de gamme (hors médiane)',
}
const KIND: Record<string, string> = {
  nuit: 'Prix d\'une nuit (chambre double)', journee_etude: 'Journée d\'étude (par personne)', seminaire_residentiel: 'Séminaire résidentiel (par personne)', mariage: 'Mariage (forfait)',
}

/** Prochains vendredis et samedis : les dates à relever en priorité */
function keyDates(n = 8): string[] {
  const out: string[] = []
  let d = todayISO()
  while (out.length < n * 2) {
    const dow = new Date(d + 'T12:00:00').getDay()
    if (dow === 5 || dow === 6) out.push(d)
    d = addDays(d, 1)
  }
  return out
}

export default function Competitors() {
  const { can, establishment } = useAuth()
  const write = can('revenue.write')
  const [err, setErr] = useState<string | null>(null)
  const [edit, setEdit] = useState<Partial<Competitor> | null>(null)
  const [entry, setEntry] = useState<{ kind: string; date: string; details: string; prices: Record<string, string> }>({ kind: 'nuit', date: keyDates(1)[0], details: '', prices: {} })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const d = useData(async () => {
    const [c, r, b] = await Promise.all([
      supabase.from('competitors').select('*').order('sort_order'),
      supabase.from('competitor_rates').select('*, competitors(name)').order('observed_on', { ascending: false }).order('created_at', { ascending: false }).limit(200),
      supabase.from('revenue_benchmark_daily').select('*').order('snapshot_date', { ascending: false }).order('stay_date').limit(121),
    ])
    const bench = (must(b) as Bench[])
    const last = bench[0]?.snapshot_date
    return { competitors: must(c) as Competitor[], rates: must(r) as Rate[], bench: bench.filter((x) => x.snapshot_date === last), last }
  }, [])

  async function saveCompetitor() {
    if (!edit?.name?.trim() || !establishment) { setErr('Le nom est obligatoire.'); return }
    setBusy(true); setErr(null)
    const row = { name: edit.name.trim(), town: edit.town || null, segment: edit.segment || 'les_deux', rooms: edit.rooms ?? null,
      capacity_seated: edit.capacity_seated ?? null, website_url: edit.website_url || null, booking_url: edit.booking_url || null,
      notes: edit.notes || null, active: edit.active ?? true }
    const res = edit.id ? await supabase.from('competitors').update(row).eq('id', edit.id)
      : await supabase.from('competitors').insert({ ...row, establishment_id: establishment.id, sort_order: (d.data?.competitors.length ?? 0) + 1 })
    setBusy(false)
    if (res.error) { setErr(humanError(res.error)); return }
    setEdit(null); void d.reload()
  }

  async function saveRates() {
    const rows = Object.entries(entry.prices).map(([id, v]) => ({ id, price: Number(v.replace(',', '.')) })).filter((x) => x.price > 0)
    if (rows.length === 0) { setErr('Saisissez au moins un prix.'); return }
    setBusy(true); setErr(null); setMsg(null)
    const { error } = await supabase.from('competitor_rates').insert(rows.map((x) => ({
      competitor_id: x.id, kind: entry.kind, stay_date: entry.kind === 'nuit' ? entry.date : null, price_ttc: x.price, details: entry.details || null, source: 'relevé manuel',
    })))
    if (!error) await supabase.rpc('refresh_benchmark')
    setBusy(false)
    if (error) { setErr(humanError(error)); return }
    setMsg(`${rows.length} prix enregistré(s). Positionnement recalculé.`)
    setEntry({ ...entry, prices: {}, details: '' }); void d.reload()
  }

  async function removeRate(id: string) {
    if (!confirm('Supprimer ce relevé ?')) return
    const { error } = await supabase.from('competitor_rates').delete().eq('id', id)
    if (error) setErr(humanError(error)); else void d.reload()
  }

  if (d.loading && !d.data) return <Loading />
  const comps = d.data?.competitors ?? []
  const forEntry = comps.filter((c) => c.active && (entry.kind === 'nuit' ? c.segment !== 'evenementiel' : c.segment !== 'hebergement'))
  const benchRows = (d.data?.bench ?? []).filter((b) => b.n > 0)

  return (
    <div className="space-y-5">
      <ErrorBox message={err ?? d.error} />
      <p className="text-sm text-nuit/65">Les prix des concurrents sont relevés à la main sur leur site ou sur Booking : leur collecte automatique est interdite par les plateformes. Chaque nuit, l'application compare vos prix à la médiane des relevés de moins de 45 jours et en tient compte dans les recommandations (écart toléré ± 10 %, ajustement limité à 8 %). Vous gardez la décision.</p>

      <Card title="Positionnement prix (nuit)" actions={d.data?.last ? <span className="text-xs text-nuit/55">calculé le {fmtDate(d.data.last)}</span> : undefined}>
        {benchRows.length === 0 ? <Empty>Aucun prix concurrent relevé pour les 4 prochains mois. Commencez par les prochains week-ends ci-dessous.</Empty> : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Nuit du</th><th>Votre prix</th><th>Médiane concurrents</th><th>Fourchette</th><th>Relevés</th><th>Écart</th></tr></thead>
            <tbody className="divide-y divide-beige-200">
              {benchRows.map((b) => {
                const gap = b.gap_pct == null ? null : Number(b.gap_pct)
                const cls = gap == null ? '' : gap < -10 ? 'text-amber-700' : gap > 10 ? 'text-rose-700' : 'text-emerald-700'
                return (
                  <tr key={b.stay_date}>
                    <td className="py-1.5">{fmtDate(b.stay_date)}</td>
                    <td>{b.my_price_ttc != null ? fmtEur(b.my_price_ttc) : <span className="text-nuit/45">grille à régler</span>}</td>
                    <td>{fmtEur(b.median_ttc)}</td>
                    <td className="text-nuit/60">{fmtEur(b.min_ttc)} – {fmtEur(b.max_ttc)}</td>
                    <td>{b.n}</td>
                    <td className={cls}>{gap == null ? '—' : `${gap > 0 ? '+' : ''}${gap} %`}{gap != null && gap < -10 && ' (moins cher)'}{gap != null && gap > 10 && ' (plus cher)'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </Card>

      {write && (
        <Card title="Relever des prix">
          <div className="space-y-3 text-sm">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Type de prix">
                <select className="input" value={entry.kind} onChange={(e) => setEntry({ ...entry, kind: e.target.value, prices: {} })}>
                  {Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </Field>
              {entry.kind === 'nuit' ? (
                <Field label="Nuit du">
                  <input className="input" type="date" value={entry.date} onChange={(e) => setEntry({ ...entry, date: e.target.value })} />
                </Field>
              ) : (
                <Field label="Précision (formule, nombre de personnes…)">
                  <input className="input" value={entry.details} onChange={(e) => setEntry({ ...entry, details: e.target.value })} />
                </Field>
              )}
            </div>
            {entry.kind === 'nuit' && (
              <div className="flex flex-wrap gap-1.5 text-xs">
                <span className="text-nuit/55">Prochains week-ends :</span>
                {keyDates().map((x) => <button key={x} type="button" onClick={() => setEntry({ ...entry, date: x })}
                  className={`rounded border px-2 py-0.5 ${x === entry.date ? 'border-nuit bg-nuit text-ivoire' : 'border-beige-400 hover:bg-casse'}`}>{new Date(x + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })}</button>)}
              </div>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              {forEntry.map((c) => (
                <label key={c.id} className="flex items-center justify-between gap-2 rounded border border-beige-200 bg-white px-3 py-2">
                  <span>{c.name}{c.booking_url && <a className="ml-2 text-xs text-or-dark underline" href={c.booking_url} target="_blank" rel="noreferrer">Booking</a>}{c.website_url && <a className="ml-2 text-xs text-or-dark underline" href={c.website_url} target="_blank" rel="noreferrer">site</a>}</span>
                  <span className="flex items-center gap-1"><input className="input w-24 py-1 text-right" inputMode="decimal" placeholder="€ TTC" value={entry.prices[c.id] ?? ''}
                    onChange={(e) => setEntry({ ...entry, prices: { ...entry.prices, [c.id]: e.target.value } })} /> €</span>
                </label>
              ))}
            </div>
            {msg && <p className="rounded bg-emerald-50 p-2 text-emerald-900">{msg}</p>}
            <Button busy={busy} onClick={() => void saveRates()}>Enregistrer les prix</Button>
          </div>
        </Card>
      )}

      <Card title="Concurrents suivis" actions={write ? <Button variant="secondary" onClick={() => setEdit({ segment: 'les_deux', active: true })}>Ajouter</Button> : undefined}>
        <ul className="divide-y divide-beige-200 text-sm">
          {comps.map((c) => (
            <li key={c.id} className={`py-2.5 ${c.active ? '' : 'opacity-50'}`}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="font-medium">{c.name}</span>{c.town && <span className="text-nuit/55"> · {c.town}</span>}
                  <Badge className="ml-2 bg-beige-200 text-nuit">{SEGMENT[c.segment] ?? c.segment}</Badge>
                  {!c.active && <Badge className="ml-1 bg-beige-200">non suivi</Badge>}
                  <div className="text-xs text-nuit/60">{c.rooms != null && `${c.rooms} chambres`}{c.rooms != null && c.capacity_seated != null && ' · '}{c.capacity_seated != null && `${c.capacity_seated} places assises`}</div>
                  {c.notes && <p className="mt-0.5 text-xs text-nuit/70">{c.notes}</p>}
                </div>
                <div className="flex shrink-0 gap-2 text-xs">
                  {c.website_url && <a className="text-or-dark underline" href={c.website_url} target="_blank" rel="noreferrer">source</a>}
                  {write && <button type="button" className="underline" onClick={() => setEdit(c)}>modifier</button>}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Derniers relevés">
        {(d.data?.rates.length ?? 0) === 0 ? <Empty>Aucun relevé pour l'instant.</Empty> : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Relevé le</th><th>Concurrent</th><th>Type</th><th>Pour</th><th>Prix</th><th /></tr></thead>
            <tbody className="divide-y divide-beige-200">
              {d.data!.rates.map((r) => (
                <tr key={r.id}>
                  <td className="py-1.5">{fmtDate(r.observed_on)}</td><td>{r.competitors?.name}</td><td className="text-xs">{KIND[r.kind] ?? r.kind}</td>
                  <td className="text-xs">{r.stay_date ? fmtDate(r.stay_date) : r.details ?? ''}</td><td>{fmtEur(r.price_ttc)}</td>
                  <td className="text-right">{write && <button type="button" className="text-xs text-rose-700 underline" onClick={() => void removeRate(r.id)}>supprimer</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Modal open={!!edit} title={edit?.id ? 'Modifier le concurrent' : 'Ajouter un concurrent'} onClose={() => setEdit(null)}
        footer={<Button busy={busy} onClick={() => void saveCompetitor()}>Enregistrer</Button>}>
        {edit && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nom *"><input className="input" value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Commune"><input className="input" value={edit.town ?? ''} onChange={(e) => setEdit({ ...edit, town: e.target.value })} /></Field>
            <Field label="Marché">
              <select className="input" value={edit.segment ?? 'les_deux'} onChange={(e) => setEdit({ ...edit, segment: e.target.value })}>
                {Object.entries(SEGMENT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Chambres"><input className="input" inputMode="numeric" value={edit.rooms ?? ''} onChange={(e) => setEdit({ ...edit, rooms: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
              <Field label="Places assises"><input className="input" inputMode="numeric" value={edit.capacity_seated ?? ''} onChange={(e) => setEdit({ ...edit, capacity_seated: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
            </div>
            <Field label="Site ou fiche"><input className="input" value={edit.website_url ?? ''} onChange={(e) => setEdit({ ...edit, website_url: e.target.value })} /></Field>
            <Field label="Page Booking (pour relever les prix)"><input className="input" value={edit.booking_url ?? ''} onChange={(e) => setEdit({ ...edit, booking_url: e.target.value })} /></Field>
            <div className="sm:col-span-2"><Field label="Notes"><textarea className="input" rows={3} value={edit.notes ?? ''} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.active ?? true} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Suivi actif</label>
          </div>
        )}
      </Modal>
    </div>
  )
}
