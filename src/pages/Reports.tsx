import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { must, useData } from '../lib/useData'
import { addDays, fmtDate, fmtEur, todayISO } from '../lib/format'
import { ACTIVITY_LABEL, MONTHS_SHORT, NATURE_LABEL, downloadCsv } from '../lib/finance'
import { STAGE_LABEL } from '../lib/events'
import { pct } from '../lib/revenue'
import { Button, Card, ErrorBox, Loading, PageHeader, Stat } from '../components/ui'

type Kpi = Record<string, number | null> & { par_canal?: { code: string; name: string; is_ota: boolean; reservations: number; revenue_ht: number; net_revenue_ht: number }[] }
const shiftYear = (iso: string, n: number) => `${Number(iso.slice(0, 4)) + n}${iso.slice(4)}`
const lastDay = (y: number, m: number) => new Date(y, m + 1, 0).getDate()
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`

function presets(): [string, string, string][] {
  const t = new Date(), y = t.getFullYear(), m = t.getMonth(), q = Math.floor(m / 3) * 3
  const pm = m === 0 ? 11 : m - 1, py = m === 0 ? y - 1 : y
  return [
    ['mois', 'Ce mois-ci', `${iso(y, m, 1)}|${iso(y, m, lastDay(y, m))}`],
    ['mois_prec', 'Mois dernier', `${iso(py, pm, 1)}|${iso(py, pm, lastDay(py, pm))}`],
    ['trimestre', 'Ce trimestre', `${iso(y, q, 1)}|${iso(y, q + 2, lastDay(y, q + 2))}`],
    ['annee', 'Cette année', `${y}-01-01|${y}-12-31`],
    ['annee_prec', 'Année dernière', `${y - 1}-01-01|${y - 1}-12-31`],
    ['90j', '90 prochains jours', `${todayISO()}|${addDays(todayISO(), 89)}`],
  ]
}

export default function Reports() {
  const { establishment, can } = useAuth()
  const P = presets()
  const [preset, setPreset] = useState('mois')
  const [custom, setCustom] = useState({ from: P[0][2].split('|')[0], to: P[0][2].split('|')[1] })
  const [from, to] = preset === 'perso' ? [custom.from, custom.to] : P.find((p) => p[0] === preset)![2].split('|')

  const d = useData(async () => {
    if (!establishment || !from || !to || to < from) return null
    const [cur, prev, daily, leads, quotes, rev] = await Promise.all([
      supabase.rpc('kpi_period', { p_establishment: establishment.id, p_from: from, p_to: to }),
      supabase.rpc('kpi_period', { p_establishment: establishment.id, p_from: shiftYear(from, -1), p_to: shiftYear(to, -1) }),
      supabase.from('v_kpi_daily').select('stay_date, rooms_available, rooms_sold, room_revenue_ht, n1_rooms_sold, n1_rooms_available, n1_revenue_ht').gte('stay_date', `${to.slice(0, 4)}-01-01`).lte('stay_date', `${to.slice(0, 4)}-12-31`),
      can('crm.read') || can('events.read') ? supabase.from('leads').select('stage, created_at, event_types(activity)').gte('created_at', from).lte('created_at', `${to}T23:59:59`) : Promise.resolve({ data: [], error: null }),
      can('quotes.read') ? supabase.from('quotes').select('activity, total_ht, accepted_at').eq('status', 'accepte').gte('accepted_at', from).lte('accepted_at', `${to}T23:59:59`) : Promise.resolve({ data: [], error: null }),
      can('finance.read') || can('reports.read') ? supabase.from('v_revenue_invoiced_net').select('month, activity, nature, amount_ht').gte('month', `${from.slice(0, 7)}-01`).lte('month', `${to.slice(0, 7)}-01`) : Promise.resolve({ data: [], error: null }),
    ])
    return {
      cur: (cur.data ?? {}) as Kpi, prev: (prev.data ?? {}) as Kpi, daily: must(daily),
      leads: (leads.data ?? []) as { stage: string; created_at: string; event_types: { activity: string } | null }[],
      quotes: (quotes.data ?? []) as { activity: string | null; total_ht: number; accepted_at: string }[],
      rev: (rev.data ?? []) as { month: string; activity: string; nature: string; amount_ht: number }[],
      errors: [cur.error, daily.error].filter(Boolean),
    }
  }, [from, to, establishment?.id])

  const monthly = useMemo(() => {
    const rows = MONTHS_SHORT.map((label) => ({ label, avail: 0, sold: 0, rev: 0, n1avail: 0, n1sold: 0, n1rev: 0 }))
    for (const k of d.data?.daily ?? []) {
      const r = rows[Number(k.stay_date?.slice(5, 7)) - 1]
      r.avail += Number(k.rooms_available ?? 0); r.sold += Number(k.rooms_sold ?? 0); r.rev += Number(k.room_revenue_ht ?? 0)
      r.n1avail += Number(k.n1_rooms_available ?? 0); r.n1sold += Number(k.n1_rooms_sold ?? 0); r.n1rev += Number(k.n1_revenue_ht ?? 0)
    }
    return rows
  }, [d.data])

  const c = d.data?.cur ?? {}, p = d.data?.prev ?? {}
  // N-1 : données du logiciel si elles existent, sinon historique importé
  const n1 = (key: string, hist: string) => (Number(p.chambres_vendues ?? 0) > 0 ? p[key] : c[hist])
  const delta = (a?: number | null, b?: number | null, isPct = false) => {
    if (a == null || b == null || Number(b) === 0) return undefined
    const diff = isPct ? (Number(a) - Number(b)) * 100 : ((Number(a) - Number(b)) / Math.abs(Number(b))) * 100
    return `${diff >= 0 ? '+' : ''}${diff.toFixed(1).replace('.', ',')} ${isPct ? 'pt' : '%'} vs N-1`
  }

  const leads = d.data?.leads ?? []
  const won = leads.filter((l) => ['confirme', 'termine'].includes(l.stage)).length
  const lost = leads.filter((l) => l.stage === 'perdu').length
  const byStage = Object.entries(leads.reduce<Record<string, number>>((a, l) => ({ ...a, [l.stage]: (a[l.stage] ?? 0) + 1 }), {}))
  const quotesByAct = Object.entries((d.data?.quotes ?? []).reduce<Record<string, { n: number; ht: number }>>((a, q) => { const k = q.activity ?? 'autre'; a[k] = { n: (a[k]?.n ?? 0) + 1, ht: (a[k]?.ht ?? 0) + Number(q.total_ht) }; return a }, {}))
  const revByAct = Object.entries((d.data?.rev ?? []).filter((r) => r.nature !== 'taxe_sejour').reduce<Record<string, number>>((a, r) => ({ ...a, [r.activity ?? 'autre']: (a[r.activity ?? 'autre'] ?? 0) + Number(r.amount_ht) }), {}))
  const revByNature = Object.entries((d.data?.rev ?? []).reduce<Record<string, number>>((a, r) => ({ ...a, [r.nature]: (a[r.nature] ?? 0) + Number(r.amount_ht) }), {}))
  const maxRev = Math.max(1, ...monthly.map((m) => Math.max(m.rev, m.n1rev)))

  function exportCsv() {
    const lines: (string | number | null | undefined)[][] = [
      [`Rapport du ${fmtDate(from)} au ${fmtDate(to)}`], [],
      ['Indicateur', 'Période', 'N-1'],
      ['Taux d\'occupation', c.taux_occupation, n1('taux_occupation', 'n1_taux_occupation')],
      ['Nuitées vendues', c.chambres_vendues, p.chambres_vendues],
      ['ADR HT', c.adr_ht, p.adr_ht], ['RevPAR HT', c.revpar_ht, p.revpar_ht],
      ['CA hébergement HT', c.ca_hebergement_ht, n1('ca_hebergement_ht', 'n1_ca_hebergement_ht')],
      ['Taux d\'annulation', c.taux_annulation, p.taux_annulation], ['Délai moyen de réservation (j)', c.delai_moyen_reservation_j, p.delai_moyen_reservation_j],
      ['Part directe', c.part_directe, p.part_directe], [],
      ['Canal', 'Réservations', 'CA HT', 'CA net de commission HT'],
      ...(c.par_canal ?? []).map((x) => [x.name, x.reservations, x.revenue_ht, x.net_revenue_ht]), [],
      ['Mois', 'Chambres dispo', 'Vendues', 'Occupation', 'CA HT', 'CA HT N-1'],
      ...monthly.map((m) => [m.label, m.avail, m.sold, m.avail ? Math.round((m.sold / m.avail) * 1000) / 1000 : '', Math.round(m.rev * 100) / 100, Math.round(m.n1rev * 100) / 100]), [],
      ['CA facturé par activité', 'HT'], ...revByAct.map(([a, v]) => [ACTIVITY_LABEL[a as keyof typeof ACTIVITY_LABEL] ?? a, Math.round(v * 100) / 100]),
    ]
    downloadCsv(`rapport-${from}-${to}.csv`, lines)
  }

  return (
    <>
      <PageHeader title="Rapports" subtitle={`Du ${fmtDate(from)} au ${fmtDate(to)}`}
        actions={<>
          <select className="input w-auto" value={preset} onChange={(e) => setPreset(e.target.value)}>{P.map(([k, l]) => <option key={k} value={k}>{l}</option>)}<option value="perso">Période personnalisée</option></select>
          {preset === 'perso' && <><input className="input w-auto" type="date" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /><input className="input w-auto" type="date" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></>}
          <Button variant="secondary" onClick={exportCsv} disabled={!d.data}><Download size={15} /> Export CSV</Button>
        </>} />
      <ErrorBox message={d.error ?? (d.data?.errors.length ? 'Certaines données n\'ont pas pu être chargées.' : null)} />
      {to < from && <ErrorBox message="La date de fin doit suivre la date de début." />}
      {d.loading && !d.data ? <Loading /> : d.data && (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-4">
            <Stat label="Taux d'occupation" value={pct(c.taux_occupation, 1)} sub={delta(c.taux_occupation, n1('taux_occupation', 'n1_taux_occupation'), true) ?? `${c.chambres_vendues ?? 0} nuitées / ${c.chambres_disponibles ?? 0}`} />
            <Stat label="Prix moyen (ADR) HT" value={fmtEur(c.adr_ht)} sub={delta(c.adr_ht, p.adr_ht)} />
            <Stat label="RevPAR HT" value={fmtEur(c.revpar_ht)} sub={delta(c.revpar_ht, p.revpar_ht)} />
            <Stat label="CA hébergement HT" value={fmtEur(c.ca_hebergement_ht)} sub={delta(c.ca_hebergement_ht, n1('ca_hebergement_ht', 'n1_ca_hebergement_ht'))} />
            <Stat label="Taux d'annulation" value={pct(c.taux_annulation, 1)} sub="Arrivées de la période" />
            <Stat label="Délai moyen de réservation" value={c.delai_moyen_reservation_j != null ? `${String(c.delai_moyen_reservation_j).replace('.', ',')} j` : '—'} />
            <Stat label="Part directe" value={pct(c.part_directe)} sub={c.part_ota != null ? `Plateformes : ${pct(c.part_ota)}` : undefined} />
            <Stat label="Commissions plateformes" value={fmtEur((c.par_canal ?? []).reduce((s, x) => s + Number(x.revenue_ht ?? 0) - Number(x.net_revenue_ht ?? 0), 0))} sub="Selon les taux des canaux (Paramètres)" />
          </div>

          <Card title={`Évolution mensuelle ${to.slice(0, 4)} – hébergement`}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="text-right text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2 text-left">Mois</th><th>Occupation</th><th>N-1</th><th>CA HT</th><th>N-1</th><th className="w-1/3 text-left pl-4">CA HT vs N-1</th></tr></thead>
                <tbody className="divide-y divide-beige-200 text-right">
                  {monthly.map((m) => (
                    <tr key={m.label}>
                      <td className="py-1.5 text-left">{m.label}</td>
                      <td>{m.avail ? pct(m.sold / m.avail) : '—'}</td><td className="text-nuit/50">{m.n1avail ? pct(m.n1sold / m.n1avail) : '—'}</td>
                      <td>{fmtEur(m.rev)}</td><td className="text-nuit/50">{m.n1rev ? fmtEur(m.n1rev) : '—'}</td>
                      <td className="pl-4"><div className="h-2 rounded bg-nuit" style={{ width: `${(m.rev / maxRev) * 100}%` }} /><div className="mt-0.5 h-1.5 rounded bg-beige-400" style={{ width: `${(m.n1rev / maxRev) * 100}%` }} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-nuit/50">Barre foncée : année en cours (réalisé et réservations à venir). Barre claire : N-1 importé (Revenue Management › Paramètres).</p>
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Canaux de distribution">
              {(c.par_canal ?? []).length === 0 ? <p className="text-sm text-nuit/55">Aucune nuitée sur la période.</p> : (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Canal</th><th className="text-right">Résa.</th><th className="text-right">CA HT</th><th className="text-right">Net HT</th></tr></thead>
                  <tbody className="divide-y divide-beige-200">{c.par_canal!.map((x) => <tr key={x.code}><td className="py-1.5">{x.name}</td><td className="text-right">{x.reservations}</td><td className="text-right">{fmtEur(x.revenue_ht)}</td><td className="text-right">{fmtEur(x.net_revenue_ht)}</td></tr>)}</tbody>
                </table>
              )}
            </Card>
            <Card title="Chiffre d'affaires facturé HT">
              {revByAct.length === 0 ? <p className="text-sm text-nuit/55">Aucune facture émise sur la période.</p> : (
                <div className="grid gap-4 sm:grid-cols-2 text-sm">
                  <table className="w-full"><tbody className="divide-y divide-beige-200">{revByAct.map(([a, v]) => <tr key={a}><td className="py-1">{ACTIVITY_LABEL[a as keyof typeof ACTIVITY_LABEL] ?? a}</td><td className="text-right">{fmtEur(v)}</td></tr>)}</tbody></table>
                  <table className="w-full"><tbody className="divide-y divide-beige-200">{revByNature.map(([a, v]) => <tr key={a}><td className="py-1">{NATURE_LABEL[a as keyof typeof NATURE_LABEL] ?? a}</td><td className="text-right">{fmtEur(v)}</td></tr>)}</tbody></table>
                </div>
              )}
            </Card>
            <Card title="Commercial – demandes reçues sur la période">
              {leads.length === 0 ? <p className="text-sm text-nuit/55">Aucune demande créée sur la période.</p> : (
                <>
                  <p className="mb-2 text-sm">{leads.length} demande(s) · {won} confirmée(s) · {lost} perdue(s){won + lost ? ` · taux de transformation ${pct(won / (won + lost))}` : ''}</p>
                  <table className="w-full text-sm"><tbody className="divide-y divide-beige-200">{byStage.map(([s, n]) => <tr key={s}><td className="py-1">{STAGE_LABEL[s as keyof typeof STAGE_LABEL] ?? s}</td><td className="text-right">{n}</td></tr>)}</tbody></table>
                </>
              )}
            </Card>
            <Card title="Devis signés sur la période">
              {quotesByAct.length === 0 ? <p className="text-sm text-nuit/55">Aucun devis accepté sur la période.</p> : (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Activité</th><th className="text-right">Devis</th><th className="text-right">Total HT</th><th className="text-right">Moyen HT</th></tr></thead>
                  <tbody className="divide-y divide-beige-200">{quotesByAct.map(([a, v]) => <tr key={a}><td className="py-1">{ACTIVITY_LABEL[a as keyof typeof ACTIVITY_LABEL] ?? a}</td><td className="text-right">{v.n}</td><td className="text-right">{fmtEur(v.ht)}</td><td className="text-right">{fmtEur(v.ht / v.n)}</td></tr>)}</tbody>
                </table>
              )}
            </Card>
          </div>
        </div>
      )}
    </>
  )
}
