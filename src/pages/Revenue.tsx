import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Check, ChevronLeft, ChevronRight, RefreshCw, X } from 'lucide-react'
import { supabase, type Tables, type Views } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { addDays, fmtDate, fmtDayLong, fmtEur, parseISO, todayISO } from '../lib/format'
import { DEMAND, FACTOR_LABEL, IMPACT, pct } from '../lib/revenue'
import { Badge, Button, Card, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Stat } from '../components/ui'
import RateGrid from '../components/RateGrid'
import RevenueSettings from '../components/RevenueSettings'
import Competitors from '../components/Competitors'
import RevenueDashboard from '../components/RevenueDashboard'
import RateCalendar from '../components/RateCalendar'

type Tab = 'tableau' | 'tarifs' | 'calendrier' | 'recos' | 'concurrents' | 'grille' | 'cal' | 'parametres'

export default function Revenue() {
  const { can } = useAuth()
  const [params] = useSearchParams()
  const asked = params.get('onglet')
  const [tab, setTab] = useState<Tab>(asked === 'grille' ? 'grille' : 'tableau')
  useEffect(() => { if (asked === 'grille') setTab('grille') }, [asked])
  const tabs: [Tab, string][] = [['tableau', 'Tableau de bord'], ['tarifs', 'Calendrier tarifaire'], ['calendrier', 'Occupation'], ['recos', 'Recommandations'], ['concurrents', 'Concurrents'], ['grille', 'Tarifs et disponibilités'], ['cal', 'Revues tarifaires'], ['parametres', 'Paramètres']]
  return (
    <>
      <PageHeader title="Revenue Management" subtitle="Aide à la décision : le logiciel propose, vous décidez. Aucun prix n'est envoyé aux plateformes." />
      <div className="mb-5 flex w-fit flex-wrap rounded-md border border-beige-400 bg-white p-0.5">
        {tabs.filter(([k]) => k !== 'parametres' || can('revenue.write')).map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`rounded px-3 py-1.5 text-sm ${tab === k ? 'bg-nuit text-ivoire' : 'hover:bg-casse'}`}>{l}</button>)}
      </div>
      {tab === 'tableau' && <RevenueDashboard />}
      {tab === 'tarifs' && <RateCalendar />}
      {tab === 'calendrier' && <Calendar onRecos={() => setTab('recos')} />}
      {tab === 'recos' && <Recommendations />}
      {tab === 'concurrents' && <Competitors />}
      {tab === 'grille' && <RateGrid />}
      {tab === 'cal' && <Reviews />}
      {tab === 'parametres' && <RevenueSettings />}
    </>
  )
}

/* ------------------------------ Calendrier ------------------------------ */
function Calendar({ onRecos }: { onRecos: () => void }) {
  const { establishment } = useAuth()
  const [month, setMonth] = useState(todayISO().slice(0, 7) + '-01')
  const [day, setDay] = useState<string | null>(null)
  const first = parseISO(month)
  const end = addDays(month, new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate())
  const d = useData(async () => {
    const [cal, kpi, rules, recos] = await Promise.all([
      supabase.from('v_revenue_calendar').select('*').gte('stay_date', month).lt('stay_date', end).order('stay_date'),
      establishment ? supabase.rpc('kpi_period', { p_establishment: establishment.id, p_from: month, p_to: addDays(end, -1) }) : Promise.resolve({ data: null, error: null }),
      supabase.from('pricing_rules').select('reference_rate_plan_id, room_type_id').eq('active', true).limit(1),
      supabase.from('pricing_recommendations').select('id', { count: 'exact', head: true }).eq('status', 'en_attente'),
    ])
    const rule = (rules.data ?? [])[0]
    const rates = rule ? must(await supabase.from('room_rates').select('stay_date, price_ttc, closed').eq('rate_plan_id', rule.reference_rate_plan_id).eq('room_type_id', rule.room_type_id).gte('stay_date', month).lt('stay_date', end)) : []
    return { cal: must(cal) as Views<'v_revenue_calendar'>[], kpi: kpi.data as Record<string, number> | null, rates, pending: recos.count ?? 0, hasRule: !!rule }
  }, [month, end, establishment?.id], ['room_allocations', 'reservations'])

  const lead = (first.getDay() || 7) - 1
  const cells = useMemo(() => {
    const out: (Views<'v_revenue_calendar'> | null)[] = Array(lead).fill(null)
    const n = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
    for (let i = 0; i < n; i++) { const iso = addDays(month, i); out.push(d.data?.cal.find((c) => c.stay_date === iso) ?? ({ stay_date: iso } as Views<'v_revenue_calendar'>)) }
    return out
  }, [d.data, month, lead, first])
  const color = (o?: number | null) => o == null ? 'bg-white' : o >= 0.85 ? 'bg-emerald-200' : o >= 0.6 ? 'bg-emerald-100' : o >= 0.3 ? 'bg-amber-50' : o > 0 ? 'bg-rose-50' : 'bg-white'
  const k = d.data?.kpi
  const sel = day ? d.data?.cal.find((c) => c.stay_date === day) : null

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center rounded-md border border-beige-400 bg-white">
          <button className="p-2 hover:bg-casse" aria-label="Mois précédent" onClick={() => setMonth(new Date(first.getFullYear(), first.getMonth() - 1, 2).toISOString().slice(0, 7) + '-01')}><ChevronLeft size={16} /></button>
          <span className="min-w-[140px] px-2 text-center text-sm font-medium capitalize">{first.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}</span>
          <button className="p-2 hover:bg-casse" aria-label="Mois suivant" onClick={() => setMonth(new Date(first.getFullYear(), first.getMonth() + 1, 2).toISOString().slice(0, 7) + '-01')}><ChevronRight size={16} /></button>
        </div>
        {(d.data?.pending ?? 0) > 0 && <Button variant="gold" onClick={onRecos}>{d.data?.pending} recommandation(s) à examiner</Button>}
      </div>
      <ErrorBox message={d.error} />
      {k && <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Stat label="Taux d'occupation" value={pct(k.taux_occupation)} sub={k.n1_taux_occupation != null ? `N-1 : ${pct(k.n1_taux_occupation)}` : `${k.chambres_vendues ?? 0} nuitées vendues`} />
        <Stat label="Prix moyen (ADR) HT" value={fmtEur(k.adr_ht)} />
        <Stat label="RevPAR HT" value={fmtEur(k.revpar_ht)} />
        <Stat label="CA hébergement HT" value={fmtEur(k.ca_hebergement_ht)} sub={k.n1_ca_hebergement_ht != null ? `N-1 : ${fmtEur(k.n1_ca_hebergement_ht)}` : 'Réservations du mois (réalisé + à venir)'} />
      </div>}
      {d.data && !d.data.hasRule && <p className="mb-3 rounded border border-beige-400 bg-ivoire p-3 text-sm">Pour obtenir des recommandations de prix, définissez d'abord une règle (prix de base, plancher, plafond) dans l'onglet <b>Paramètres</b>.</p>}
      {d.loading && !d.data ? <Loading /> : (
        <div className="card p-3">
          <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-nuit/55">{['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((x) => <div key={x} className="py-1">{x}</div>)}</div>
          <div className="grid grid-cols-7 gap-1">
            {cells.map((c, i) => {
              if (!c || !c.stay_date) return <div key={i} />
              const day0 = c.stay_date
              const rate = d.data?.rates.find((r) => r.stay_date === c.stay_date)
              const past = day0 < todayISO()
              return (
                <button key={day0} onClick={() => setDay(day0)} className={`min-h-[92px] rounded border border-beige-200 p-1.5 text-left text-xs transition hover:border-or ${color(c.occupancy)} ${past ? 'opacity-60' : ''} ${day0 === todayISO() ? 'ring-2 ring-or' : ''}`}>
                  <div className="flex items-start justify-between"><span className="text-sm font-semibold">{parseISO(day0).getDate()}</span>
                    {c.rooms_available != null && <span className="text-nuit/70">{c.rooms_sold}/{c.rooms_available}</span>}</div>
                  {rate && <div className={`mt-0.5 font-medium ${rate.closed ? 'text-rose-700 line-through' : ''}`}>{fmtEur(rate.price_ttc)}</div>}
                  {c.max_event_impact && <div className={`mt-0.5 truncate rounded px-1 ${IMPACT[c.max_event_impact].cls}`} title={c.events ?? ''}>{c.events}</div>}
                  {(c.pending_recos ?? 0) > 0 && <div className="mt-0.5 font-medium text-or-dark">→ {fmtEur(c.recommended_avg_ttc)}</div>}
                </button>
              )
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-3 text-xs text-nuit/60">
            <span className="flex items-center gap-1"><span className="h-3 w-4 rounded bg-rose-50 ring-1 ring-beige-200" />&lt; 30 %</span>
            <span className="flex items-center gap-1"><span className="h-3 w-4 rounded bg-amber-50 ring-1 ring-beige-200" />30–60 %</span>
            <span className="flex items-center gap-1"><span className="h-3 w-4 rounded bg-emerald-100" />60–85 %</span>
            <span className="flex items-center gap-1"><span className="h-3 w-4 rounded bg-emerald-200" />≥ 85 %</span>
            <span>Prix = plan de référence de la règle · <span className="text-or-dark">→ prix recommandé en attente</span></span>
          </div>
        </div>
      )}
      <Modal open={!!day} onClose={() => setDay(null)} title={day ? fmtDayLong(day) : ''}>
        {sel ? (
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-nuit/60">Saison</dt><dd>{sel.season ?? '—'}</dd>
            <dt className="text-nuit/60">Chambres vendues</dt><dd>{sel.rooms_sold} / {sel.rooms_available} ({pct(sel.occupancy)})</dd>
            <dt className="text-nuit/60">Prix moyen HT</dt><dd>{fmtEur(sel.adr_ht)}</dd>
            <dt className="text-nuit/60">CA hébergement HT</dt><dd>{fmtEur(sel.room_revenue_ht)}</dd>
            <dt className="text-nuit/60">Événements</dt><dd>{sel.events ?? '—'}</dd>
            <dt className="text-nuit/60">Demande</dt><dd>{sel.demand_level_reco ? DEMAND[sel.demand_level_reco].label : '—'}</dd>
            <dt className="text-nuit/60">Recommandations</dt><dd>{sel.pending_recos ? <button className="underline" onClick={() => { setDay(null); onRecos() }}>{sel.pending_recos} en attente</button> : 'Aucune'}</dd>
          </dl>
        ) : <p className="text-sm text-nuit/60">Aucune donnée pour ce jour.</p>}
      </Modal>
    </>
  )
}

/* ---------------------------- Recommandations ---------------------------- */
type Reco = Tables<'pricing_recommendations'> & { room_types: { name: string } | null; rate_plans: { name: string } | null }
function Recommendations() {
  const { can } = useAuth()
  const write = can('revenue.write')
  const [horizon, setHorizon] = useState(120)
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [detail, setDetail] = useState<Reco | null>(null)
  const [override, setOverride] = useState('')
  const [comment, setComment] = useState('')
  const d = useData(async () => {
    const [p, h] = await Promise.all([
      supabase.from('pricing_recommendations').select('*, room_types(name), rate_plans(name)').eq('status', 'en_attente').order('stay_date'),
      supabase.from('pricing_recommendations').select('*, room_types(name), rate_plans(name)').in('status', ['acceptee', 'refusee']).order('decided_at', { ascending: false }).limit(30),
    ])
    return { pending: must(p) as Reco[], history: must(h) as Reco[] }
  }, [])

  async function generate() {
    setBusy(true); setErr(null); setMsg(null)
    const { data, error } = await supabase.rpc('generate_pricing_recommendations', { p_from: todayISO(), p_to: addDays(todayISO(), horizon) })
    setBusy(false)
    if (error) setErr(humanError(error)); else { setMsg(`${data ?? 0} recommandation(s) calculée(s). Les recommandations précédentes non traitées ont été remplacées.`); setSel(new Set()); void d.reload() }
  }
  async function decide(ids: string[], accept: boolean, price?: number | null, note?: string) {
    setBusy(true); setErr(null)
    for (const id of ids) {
      const { error } = await supabase.rpc('decide_recommendation', { p_id: id, p_accept: accept, p_comment: note || null, p_override_price: price ?? null })
      if (error) { setErr(humanError(error)); break }
    }
    setBusy(false); setSel(new Set()); setDetail(null); void d.reload()
  }

  const pending = d.data?.pending ?? []
  const impact = pending.filter((r) => sel.has(r.id)).reduce((s, r) => s + Number(r.est_revenue_impact_ttc ?? 0), 0)
  return (
    <>
      <Card title="Recommandations en attente" actions={write && <>
        <select className="input w-auto" value={horizon} onChange={(e) => setHorizon(Number(e.target.value))}><option value={30}>30 jours</option><option value={60}>60 jours</option><option value={120}>120 jours</option><option value={365}>12 mois</option></select>
        <Button variant="secondary" busy={busy} onClick={() => void generate()}><RefreshCw size={15} /> Recalculer</Button>
      </>}>
        <p className="mb-3 text-sm text-nuit/60">Calcul automatique chaque nuit, ou à la demande. Accepter met à jour la grille tarifaire interne uniquement. Avec 9 suites, la fiabilité statistique reste limitée : l'indice de confiance l'indique.</p>
        {msg && <div className="mb-2 rounded bg-emerald-50 p-2 text-sm text-emerald-900">{msg}</div>}
        <ErrorBox message={err ?? d.error} />
        {d.loading && !d.data ? <Loading /> : pending.length === 0 ? <Empty>Aucune recommandation en attente.</Empty> : (
          <>
            {write && sel.size > 0 && <div className="mb-2 flex flex-wrap items-center gap-2 rounded bg-ivoire p-2 text-sm">
              {sel.size} sélectionnée(s) · impact estimé {fmtEur(impact)}
              <Button busy={busy} onClick={() => void decide([...sel], true)}><Check size={15} /> Accepter</Button>
              <Button variant="secondary" busy={busy} onClick={() => void decide([...sel], false)}><X size={15} /> Refuser</Button>
            </div>}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr>
                  {write && <th className="w-6"><input type="checkbox" checked={sel.size === pending.length} onChange={(e) => setSel(e.target.checked ? new Set(pending.map((r) => r.id)) : new Set())} /></th>}
                  <th className="py-2">Nuit</th><th>Plan</th><th>Occupation</th><th>Demande</th><th className="text-right">Actuel</th><th className="text-right">Recommandé</th><th>Pourquoi</th><th className="text-right">Confiance</th><th className="text-right">Impact estimé</th></tr></thead>
                <tbody className="divide-y divide-beige-200">
                  {pending.map((r) => (
                    <tr key={r.id} className="hover:bg-casse">
                      {write && <td><input type="checkbox" checked={sel.has(r.id)} onChange={() => setSel((s) => { const x = new Set(s); if (x.has(r.id)) x.delete(r.id); else x.add(r.id); return x })} /></td>}
                      <td className="cursor-pointer py-2 font-medium" onClick={() => { setDetail(r); setOverride(String(Number(r.recommended_price_ttc))); setComment('') }}>{fmtDate(r.stay_date)}<span className="block text-xs font-normal text-nuit/50">J-{r.lead_days}</span></td>
                      <td>{r.rate_plans?.name}</td>
                      <td>{r.rooms_sold}/{r.capacity}{r.pickup_7d != null && <span className="block text-xs text-nuit/50">pickup 7 j : {r.pickup_7d >= 0 ? '+' : ''}{r.pickup_7d}</span>}</td>
                      <td><Badge className={DEMAND[r.demand_level].cls}>{DEMAND[r.demand_level].label}</Badge></td>
                      <td className="text-right">{fmtEur(r.current_price_ttc)}</td>
                      <td className={`text-right font-semibold ${Number(r.delta_eur) > 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{fmtEur(r.recommended_price_ttc)}<span className="block text-xs font-normal">{Number(r.delta_eur) > 0 ? '+' : ''}{fmtEur(r.delta_eur)}</span></td>
                      <td className="max-w-[320px] cursor-pointer text-xs text-nuit/75" onClick={() => { setDetail(r); setOverride(String(Number(r.recommended_price_ttc))); setComment('') }}>{r.justification}</td>
                      <td className="text-right">{pct(r.confidence)}</td>
                      <td className="text-right">{fmtEur(r.est_revenue_impact_ttc)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
      {(d.data?.history.length ?? 0) > 0 && (
        <Card title="Dernières décisions" className="mt-5">
          <table className="w-full text-sm">
            <tbody className="divide-y divide-beige-200">
              {d.data?.history.map((r) => <tr key={r.id}><td className="py-1.5">{fmtDate(r.stay_date)}</td><td>{r.rate_plans?.name}</td><td>{fmtEur(r.current_price_ttc)} → {fmtEur(r.recommended_price_ttc)}</td>
                <td>{r.status === 'acceptee' ? <span className="text-emerald-700">Acceptée</span> : <span className="text-rose-700">Refusée</span>}</td><td className="text-xs text-nuit/60">{r.decision_comment}</td><td className="text-xs text-nuit/50">{r.decided_at ? fmtDate(r.decided_at) : ''}</td></tr>)}
            </tbody>
          </table>
        </Card>
      )}
      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail ? `Recommandation du ${fmtDate(detail.stay_date)}` : ''}
        footer={detail && write && <>
          <Button variant="secondary" busy={busy} onClick={() => void decide([detail.id], false, null, comment)}>Refuser</Button>
          <Button busy={busy} onClick={() => { const v = Number(override.replace(',', '.')); void decide([detail.id], true, Number.isFinite(v) && v !== Number(detail.recommended_price_ttc) ? v : null, comment) }}>Accepter à {override || '—'} €</Button>
        </>}>
        {detail && (
          <div className="space-y-3 text-sm">
            <p>{detail.justification}</p>
            <table className="w-full"><tbody className="divide-y divide-beige-200">
              {Object.entries(detail.factors as Record<string, number | null>).map(([k, v]) => <tr key={k}><td className="py-1 text-nuit/65">{FACTOR_LABEL[k] ?? k}</td>
                <td className="text-right">{v == null ? '—' : k === 'prix_base' ? fmtEur(v) : k === 'saison' ? `× ${v}` : k === 'occupation_n1' ? pct(v) : `${v > 0 ? '+' : ''}${v} %`}</td></tr>)}
            </tbody></table>
            <p className="text-xs text-nuit/55">Confiance {pct(detail.confidence)} : elle augmente avec l'historique N-1, le suivi du rythme de réservation et la proximité de la date.</p>
            {write && <>
              <Field label="Prix retenu TTC (modifiable)"><input className="input" inputMode="decimal" value={override} onChange={(e) => setOverride(e.target.value)} /></Field>
              <Field label="Commentaire"><input className="input" value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
            </>}
          </div>
        )}
      </Modal>
    </>
  )
}

/* --------------------------- Revues tarifaires --------------------------- */
type Review = Tables<'revenue_reviews'>
type Action = { action: string; responsable: string; echeance: string; fait: boolean }
function Reviews() {
  const { can, establishment } = useAuth()
  const write = can('revenue.write')
  const d = useData(async () => must(await supabase.from('revenue_reviews').select('*').order('review_date', { ascending: false }).limit(50)) as Review[], [])
  const [edit, setEdit] = useState<Review | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // nouvelle revue : photographie automatique des chiffres de l'horizon
  async function create() {
    if (!establishment) return
    setBusy(true); setErr(null)
    const from = todayISO(), to = addDays(todayISO(), 90)
    const [kpi, ev, recos, rules] = await Promise.all([
      supabase.rpc('kpi_period', { p_establishment: establishment.id, p_from: from, p_to: to }),
      supabase.from('local_events').select('name, start_date, end_date, impact').lte('start_date', to).gte('end_date', from).order('start_date'),
      supabase.from('pricing_recommendations').select('stay_date, current_price_ttc, recommended_price_ttc, justification').eq('status', 'en_attente').order('stay_date').limit(60),
      supabase.from('pricing_rules').select('base_price_ttc, min_price_ttc, max_price_ttc, room_types(name), rate_plans(name)'),
    ])
    const { data, error } = await supabase.from('revenue_reviews').insert({
      establishment_id: establishment.id, horizon_from: from, horizon_to: to, occupancy_snapshot: kpi.data ?? null,
      upcoming_events: (ev.data ?? []).map((e) => `${e.name} (${fmtDate(e.start_date)}${e.end_date !== e.start_date ? ` → ${fmtDate(e.end_date)}` : ''}, impact ${IMPACT[e.impact].label.toLowerCase()})`).join('\n') || null,
      current_rates: rules.data ?? null, recommendations: recos.data ?? null,
    }).select('*').single()
    setBusy(false)
    if (error) setErr(humanError(error)); else { void d.reload(); setEdit(data as Review) }
  }
  async function save(r: Review) {
    setBusy(true); setErr(null)
    const { error } = await supabase.from('revenue_reviews').update({
      situation_analysis: r.situation_analysis, upcoming_events: r.upcoming_events, decisions: r.decisions, actions: r.actions, outcome_review: r.outcome_review, review_date: r.review_date,
    }).eq('id', r.id)
    setBusy(false)
    if (error) setErr(humanError(error)); else { setEdit(null); void d.reload() }
  }

  const k = (edit?.occupancy_snapshot ?? null) as Record<string, number> | null
  const actions = (edit?.actions ?? []) as Action[]
  return (
    <Card title="Revues tarifaires" actions={write && <Button busy={busy} onClick={() => void create()}>Nouvelle revue</Button>}>
      <p className="mb-3 text-sm text-nuit/60">Une revue fige les chiffres des 90 prochains jours (occupation, prix moyen, événements, recommandations) pour garder la trace des décisions et de leurs résultats.</p>
      <ErrorBox message={err ?? d.error} />
      {d.loading && !d.data ? <Loading /> : d.data?.length === 0 ? <Empty>Aucune revue.</Empty> : (
        <ul className="divide-y divide-beige-200">
          {d.data?.map((r) => {
            const a = (r.actions ?? []) as Action[]
            return <li key={r.id} className="flex cursor-pointer items-center justify-between py-2 hover:bg-casse" onClick={() => setEdit(r)}>
              <span className="font-medium">Revue du {fmtDate(r.review_date)} <span className="font-normal text-nuit/55">· horizon {fmtDate(r.horizon_from)} → {fmtDate(r.horizon_to)}</span></span>
              <span className="text-xs text-nuit/60">{a.length ? `${a.filter((x) => x.fait).length}/${a.length} actions faites` : ''}</span></li>
          })}
        </ul>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} wide title={edit ? `Revue du ${fmtDate(edit.review_date)}` : ''}
        footer={edit && <><Button variant="secondary" onClick={() => setEdit(null)}>Fermer</Button>{write && <Button busy={busy} onClick={() => void save(edit)}>Enregistrer</Button>}</>}>
        {edit && (
          <div className="space-y-4 text-sm">
            {k && <div className="grid gap-2 sm:grid-cols-4">
              <Stat label="Occupation (90 j)" value={pct(k.taux_occupation)} />
              <Stat label="ADR HT" value={fmtEur(k.adr_ht)} />
              <Stat label="RevPAR HT" value={fmtEur(k.revpar_ht)} />
              <Stat label="CA hébergement HT" value={fmtEur(k.ca_hebergement_ht)} />
            </div>}
            {Array.isArray(edit.recommendations) && edit.recommendations.length > 0 && <p className="text-xs text-nuit/60">{edit.recommendations.length} recommandation(s) en attente au moment de la revue.</p>}
            <Field label="Analyse de la situation"><textarea className="input min-h-[80px]" disabled={!write} value={edit.situation_analysis ?? ''} onChange={(e) => setEdit({ ...edit, situation_analysis: e.target.value })} /></Field>
            <Field label="Événements à venir"><textarea className="input min-h-[60px]" disabled={!write} value={edit.upcoming_events ?? ''} onChange={(e) => setEdit({ ...edit, upcoming_events: e.target.value })} /></Field>
            <Field label="Décisions prises"><textarea className="input min-h-[80px]" disabled={!write} value={edit.decisions ?? ''} onChange={(e) => setEdit({ ...edit, decisions: e.target.value })} /></Field>
            <div><span className="label">Actions</span>
              {actions.map((a, i) => (
                <div key={i} className="mb-1.5 grid grid-cols-12 items-center gap-2">
                  <input type="checkbox" className="col-span-1" disabled={!write} checked={a.fait} onChange={(e) => setEdit({ ...edit, actions: actions.map((x, j) => (j === i ? { ...x, fait: e.target.checked } : x)) })} />
                  <input className="input col-span-6" disabled={!write} placeholder="Action" value={a.action} onChange={(e) => setEdit({ ...edit, actions: actions.map((x, j) => (j === i ? { ...x, action: e.target.value } : x)) })} />
                  <input className="input col-span-3" disabled={!write} placeholder="Responsable" value={a.responsable} onChange={(e) => setEdit({ ...edit, actions: actions.map((x, j) => (j === i ? { ...x, responsable: e.target.value } : x)) })} />
                  <input className="input col-span-2" disabled={!write} type="date" value={a.echeance} onChange={(e) => setEdit({ ...edit, actions: actions.map((x, j) => (j === i ? { ...x, echeance: e.target.value } : x)) })} />
                </div>
              ))}
              {write && <button className="text-sm underline" onClick={() => setEdit({ ...edit, actions: [...actions, { action: '', responsable: '', echeance: '', fait: false }] })}>+ Ajouter une action</button>}
            </div>
            <Field label="Bilan a posteriori (résultat des décisions)"><textarea className="input min-h-[60px]" disabled={!write} value={edit.outcome_review ?? ''} onChange={(e) => setEdit({ ...edit, outcome_review: e.target.value })} /></Field>
          </div>
        )}
      </Modal>
    </Card>
  )
}
