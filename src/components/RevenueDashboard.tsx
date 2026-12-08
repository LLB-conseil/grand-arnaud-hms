import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { must, useData } from '../lib/useData'
import { fmtEur } from '../lib/format'
import { Card, Empty, ErrorBox, Loading, Stat } from './ui'

type Month = { month: number; available: number; sold: number; revenue: number; realized: number; revenue_indiv: number; sold_indiv: number; target: number | null; target_rn: number | null
  occupancy: number | null; adr: number | null; revpar: number | null; gap: number | null; n1_revenue_ht: number | null; n1_sold: number | null }
type Dash = {
  year: number; months: Month[]
  totals: { available: number; sold: number; revenue: number; realized: number; forecast: number; target: number | null; target_rn: number | null; occupancy: number | null; adr: number | null; revpar: number | null }
  channels: { channel: string; commission_pct: number | null; sold: number; revenue: number; net: number; adr: number | null }[]
  segments: { segment: string; sold: number; revenue: number }[]
  seasons: { season: string; level: string; from: string; to: string; sold: number; revenue: number; available: number | null }[]
  lead_days_avg: number | null; pickup_7d: number
  history: { segment: string; revenue: number; room_nights: number; source: string }[]
  budget_channels: { channel: string; sold: number; revenue: number | null }[]
}
const MONTHS = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.']
const pct = (v: number | null | undefined) => (v == null ? '—' : `${(Number(v) * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`)
const eur0 = (v: number | null | undefined) => (v == null ? '—' : `${Math.round(Number(v)).toLocaleString('fr-FR')} €`)

/** Tableau de bord Revenue management : réalisé, prévisionnel (carnet), objectif, canaux, saisons, N-1. */
export default function RevenueDashboard() {
  const [year, setYear] = useState(new Date().getMonth() >= 10 ? new Date().getFullYear() + 1 : new Date().getFullYear())
  const d = useData(async () => must(await supabase.rpc('rm_dashboard', { p_year: year })) as unknown as Dash, [year], ['reservations'])
  if (d.loading && !d.data) return <Loading />
  const x = d.data
  const t = x?.totals
  const histTotal = (x?.history ?? []).reduce((a, h) => ({ revenue: a.revenue + Number(h.revenue), rn: a.rn + h.room_nights }), { revenue: 0, rn: 0 })
  const gap = t?.target != null ? Number(t.revenue) - Number(t.target) : null
  const today = new Date()
  return (
    <div className="space-y-5">
      <ErrorBox message={d.error} />
      <div className="flex items-center gap-2">
        <select className="input w-auto py-1" value={year} onChange={(e) => setYear(Number(e.target.value))}>{[year - 1, year, year + 1].map((y) => <option key={y} value={y}>{y}</option>)}</select>
        <span className="text-xs text-nuit/55">Montants en € HT, comme le budget. Hébergement uniquement : nuitées des réservations confirmées, en option ou terminées, toutes origines.</span>
      </div>
      {t && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
          <Stat label="CA réalisé" value={eur0(t.realized)} />
          <Stat label="CA à venir (carnet)" value={eur0(t.forecast)} />
          <Stat label="Budget" value={eur0(t.target)} sub={gap != null ? `${gap >= 0 ? '+' : ''}${eur0(gap)}` : undefined} tone={gap != null && gap < 0 ? 'warn' : 'default'} />
          <Stat label="Chambres-nuit vendues" value={String(t.sold ?? 0)} sub={`budget ${t.target_rn ?? '—'} · ${t.available ?? 0} disponibles`} />
          <Stat label="Taux d'occupation" value={pct(t.occupancy)} />
          <Stat label="ADR (prix moyen)" value={fmtEur(t.adr)} />
          <Stat label="RevPAR" value={fmtEur(t.revpar)} />
          <Stat label="Délai moyen de réservation" value={x?.lead_days_avg != null ? `${x.lead_days_avg} j` : '—'} sub={`${x?.pickup_7d ?? 0} nuitée(s) réservée(s) en 7 jours`} />
        </div>
      )}

      {histTotal.revenue > 0 && (
        <Card title={`Réalisé ${year - 1} (classeur budgétaire, hors PMS)`}>
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Origine</th><th className="text-right">CA HT</th><th className="text-right">Chambres-nuit</th><th className="text-right">Prix moyen</th></tr></thead>
            <tbody className="divide-y divide-beige-200">
              {x!.history.map((h) => <tr key={h.segment}><td className="py-1.5">{h.segment}</td><td className="text-right">{eur0(h.revenue)}</td><td className="text-right">{h.room_nights}</td><td className="text-right">{fmtEur(Number(h.revenue) / h.room_nights)}</td></tr>)}
              <tr className="font-semibold"><td className="py-1.5">Total</td><td className="text-right">{eur0(histTotal.revenue)}</td><td className="text-right">{histTotal.rn}</td><td className="text-right">{fmtEur(histTotal.revenue / histTotal.rn)}</td></tr>
            </tbody>
          </table>
          <p className="mt-2 text-xs text-nuit/55">Ces chiffres ne sont pas encore dans le PMS : ils servent de repère N-1 global. Taux d'occupation correspondant : {pct(histTotal.rn / (9 * 365))} (9 chambres × 365 nuits).</p>
        </Card>
      )}

      <Card title="Performances par mois">
        {!x ? <Empty>Aucune donnée.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Mois</th><th className="text-right">Nuitées</th><th className="text-right">dont indiv.</th><th className="text-right">TO</th><th className="text-right">ADR</th><th className="text-right">RevPAR</th><th className="text-right">CA</th><th className="text-right">Budget</th><th className="text-right">Écart</th><th className="text-right">Nuitées budget</th><th className="text-right">N-1</th></tr></thead>
              <tbody className="divide-y divide-beige-200">
                {x.months.map((m) => {
                  const startsIn = (new Date(year, m.month - 1, 1).getTime() - today.getTime()) / 86_400_000
                  const need = startsIn <= 30 ? 0.7 : startsIn <= 60 ? 0.45 : startsIn <= 90 ? 0.25 : 0
                  const late = m.target != null && startsIn > -31 && startsIn <= 90 && Number(m.revenue) < Number(m.target) * need
                  return (
                    <tr key={m.month} className={late ? 'bg-amber-50' : ''}>
                      <td className="py-1.5 font-medium">{MONTHS[m.month - 1]}{late && <span className="ml-1 text-xs text-amber-700">en retard</span>}</td>
                      <td className="text-right">{m.sold}</td><td className="text-right text-nuit/60">{m.sold_indiv}</td>
                      <td className="text-right">{pct(m.occupancy)}</td><td className="text-right">{fmtEur(m.adr)}</td><td className="text-right">{fmtEur(m.revpar)}</td>
                      <td className="text-right">{eur0(m.revenue)}</td><td className="text-right text-nuit/60">{eur0(m.target)}</td>
                      <td className={`text-right ${m.gap != null && m.gap < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{m.gap == null ? '—' : `${m.gap >= 0 ? '+' : ''}${eur0(m.gap)}`}</td>
                      <td className="text-right text-nuit/60">{m.target_rn ?? '—'}</td>
                      <td className="text-right text-nuit/50">{m.n1_revenue_ht != null ? eur0(m.n1_revenue_ht) : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {(x?.budget_channels.length ?? 0) > 0 && (
        <Card title={`Budget ${year} par origine`}>
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Origine</th><th className="text-right">Nuitées budget</th><th className="text-right">CA budget HT</th><th className="text-right">Prix moyen budget</th></tr></thead>
            <tbody className="divide-y divide-beige-200">
              {x!.budget_channels.map((c) => <tr key={c.channel}><td className="py-1.5">{c.channel}</td><td className="text-right">{Number(c.sold)}</td><td className="text-right">{eur0(c.revenue)}</td><td className="text-right">{c.revenue != null && Number(c.sold) > 0 ? fmtEur(Number(c.revenue) / Number(c.sold)) : '—'}</td></tr>)}
            </tbody>
          </table>
        </Card>
      )}

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Par canal de distribution">
          {(x?.channels.length ?? 0) === 0 ? <Empty>Aucune nuitée sur la période.</Empty> : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Canal</th><th className="text-right">Nuitées</th><th className="text-right">CA</th><th className="text-right">Commission</th><th className="text-right">Net estimé</th><th className="text-right">ADR</th></tr></thead>
              <tbody className="divide-y divide-beige-200">
                {x!.channels.map((c) => <tr key={c.channel}><td className="py-1.5">{c.channel}</td><td className="text-right">{c.sold}</td><td className="text-right">{eur0(c.revenue)}</td><td className="text-right">{c.commission_pct ? `${Number(c.commission_pct)} %` : <span className="text-amber-700">à saisir</span>}</td><td className="text-right">{eur0(c.net)}</td><td className="text-right">{fmtEur(c.adr)}</td></tr>)}
              </tbody>
            </table>
          )}
          <p className="mt-2 text-xs text-nuit/55">Les commissions se règlent dans Paramètres › Canaux et commissions. Elles sont à 0 % pour l'instant : le net affiché est donc surestimé pour Airbnb et Booking.</p>
        </Card>
        <Card title="Par saison">
          {(x?.seasons.length ?? 0) === 0 ? <Empty>Aucune saison paramétrée sur l'année.</Empty> : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="py-2">Saison</th><th className="text-right">Nuitées</th><th className="text-right">TO</th><th className="text-right">CA</th></tr></thead>
              <tbody className="divide-y divide-beige-200">
                {x!.seasons.map((s) => <tr key={s.season + s.from}><td className="py-1.5">{s.season}</td><td className="text-right">{s.sold}</td><td className="text-right">{s.available ? pct(s.sold / s.available) : '—'}</td><td className="text-right">{eur0(s.revenue)}</td></tr>)}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  )
}
