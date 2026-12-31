import { useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { must, useData } from '../lib/useData'
import { fmtEur } from '../lib/format'
import { MONTHS_SHORT } from '../lib/finance'
import { Card, ErrorBox, Loading, Stat } from './ui'

export const AXES: [string, string][] = [
  ['hebergement', 'Hébergement'], ['petit_dejeuner', 'Petit-déjeuner'], ['restauration', 'Restauration et boissons'],
  ['seminaires', 'Séminaires et journées d\'étude'], ['mariages', 'Mariages et événements privés'], ['annexes', 'Prestations annexes'],
]
type Line = { month: string; axis: string; stage: string; amount_ht: number }
type Cell = { objectif: number; realise: number; confirme: number; option: number }
const zero = (): Cell => ({ objectif: 0, realise: 0, confirme: 0, option: 0 })
const PERIODS: [string, string, number[]][] = [
  ['annee', 'Année', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]], ['t1', 'T1', [1, 2, 3]], ['t2', 'T2', [4, 5, 6]], ['t3', 'T3', [7, 8, 9]], ['t4', 'T4', [10, 11, 12]],
  ...MONTHS_SHORT.map((m, i): [string, string, number[]] => [`m${i + 1}`, m, [i + 1]]),
]

/** Charge les lignes du portefeuille (calculées en base, en temps réel). */
export function usePortfolio(year: number) {
  return useData(async () => {
    const [l, dep] = await Promise.all([supabase.rpc('portfolio_lines', { p_year: year }), supabase.rpc('portfolio_deposits', { p_year: year })])
    return { lines: (must(l) ?? []) as Line[], deposits: Number(dep.data ?? 0) }
  }, [year], ['reservations', 'invoices', 'events', 'event_services', 'budget_months', 'reservation_charges'])
}

export function sumPortfolio(lines: Line[], months: number[]) {
  const by = new Map<string, Cell>(AXES.map(([k]) => [k, zero()]))
  for (const l of lines) {
    if (!months.includes(Number(l.month.slice(5, 7)))) continue
    const c = by.get(l.axis) ?? zero(); by.set(l.axis, c)
    c[l.stage as keyof Cell] += Number(l.amount_ht)
  }
  const total = zero()
  for (const c of by.values()) (Object.keys(total) as (keyof Cell)[]).forEach((k) => { total[k] += c[k] })
  return { by, total }
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)} %` : '—')

/** Portefeuille commercial et complément à conquérir, par activité et par période. */
export default function Portfolio({ year }: { year: number }) {
  const d = usePortfolio(year)
  const [period, setPeriod] = useState('annee')
  const months = PERIODS.find((p) => p[0] === period)![2]
  const s = useMemo(() => sumPortfolio(d.data?.lines ?? [], months), [d.data, months])
  const t = s.total
  const secured = t.realise + t.confirme
  return (
    <div className="space-y-5">
      <ErrorBox message={d.error} />
      {d.loading && !d.data ? <Loading /> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Stat label={`Objectif ${year} (HT)`} value={fmtEur(t.objectif)} sub={period === 'annee' ? 'Budget validé' : PERIODS.find((p) => p[0] === period)![1]} />
            <Stat label="Réalisé (facturé)" value={fmtEur(t.realise)} sub={pct(t.realise, t.objectif) + ' de l\'objectif'} />
            <Stat label="Confirmé, non facturé" value={fmtEur(t.confirme)} />
            <Stat label="Complément à conquérir" value={fmtEur(Math.max(0, t.objectif - secured))} tone={t.objectif - secured > 0 ? 'warn' : 'good'}
              sub={t.objectif - secured < 0 ? `Objectif dépassé de ${fmtEur(secured - t.objectif)}` : `Sécurisé : ${pct(secured, t.objectif)}`} />
            <Stat label="En option (non confirmé)" value={fmtEur(t.option)} sub="Demandes, options, devis envoyés" />
          </div>
          <Card title="Portefeuille par activité" actions={
            <select className="input w-auto" value={period} onChange={(e) => setPeriod(e.target.value)}>
              {PERIODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-sm">
                <thead className="text-right text-xs uppercase tracking-wide text-nuit/55">
                  <tr><th className="py-2 text-left">Activité</th><th className="px-2">Objectif</th><th className="px-2">Réalisé</th><th className="px-2">Confirmé</th><th className="px-2">Sécurisé</th><th className="px-2">Écart / objectif</th><th className="px-2">% objectif</th><th className="px-2">À conquérir</th><th className="px-2">En option</th></tr>
                </thead>
                <tbody className="divide-y divide-beige-200 text-right">
                  {[...AXES, ['__total', 'Total']].map(([k, label]) => {
                    const c = k === '__total' ? t : s.by.get(k)!
                    const sec = c.realise + c.confirme
                    const gap = sec - c.objectif
                    return (
                      <tr key={k} className={k === '__total' ? 'font-semibold' : ''}>
                        <td className="py-1.5 text-left">{label}</td>
                        <td className="px-2">{fmtEur(c.objectif)}</td>
                        <td className="px-2">{fmtEur(c.realise)}</td>
                        <td className="px-2">{fmtEur(c.confirme)}</td>
                        <td className="px-2">{fmtEur(sec)}</td>
                        <td className={`px-2 ${gap < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{c.objectif ? fmtEur(gap) : '—'}</td>
                        <td className="px-2">{pct(sec, c.objectif)}</td>
                        <td className="px-2">{fmtEur(Math.max(0, c.objectif - sec))}</td>
                        <td className="px-2 text-nuit/60">{fmtEur(c.option)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-sm text-nuit/60">Arrhes et acomptes déjà encaissés sur des dossiers {year} pas encore facturés : <b>{fmtEur(d.data?.deposits)}</b> (trésorerie, non ajoutée au chiffre d'affaires).</p>
          </Card>
          <Card title="Règles de calcul">
            <ul className="list-disc space-y-1 pl-5 text-sm text-nuit/75">
              <li><b>Réalisé</b> : factures émises, nettes des avoirs, en HT, au mois de la facture, et revenus saisis à la main. Les factures d'acompte ne sont pas comptées (elles le seront dans la facture finale).</li>
              <li><b>Confirmé</b> : réservations confirmées, en séjour ou terminées et événements confirmés, pas encore facturés. Nuitées au mois du séjour, extras et prestations au mois de service.</li>
              <li><b>Sécurisé</b> = réalisé + confirmé. Dès qu'un dossier est facturé, il passe de « confirmé » à « réalisé » : il n'est jamais compté deux fois. Une facture annulée par avoir le remet en « confirmé ».</li>
              <li><b>Complément à conquérir</b> = objectif − sécurisé (0 si l'objectif est atteint).</li>
              <li><b>En option</b> : demandes et options de réservation, événements en demande ou en option (prestations saisies, sinon dernier devis envoyé). Non compté dans le sécurisé.</li>
              <li><b>Objectif</b> : lignes de revenus du budget {year} (onglet Budget détaillé), modifiables mois par mois. Restauration et boissons sont regroupées. La taxe de séjour n'est jamais comptée.</li>
              <li>Mise à jour en temps réel : toute réservation, prestation, facture ou ligne de budget modifiée est reprise immédiatement.</li>
            </ul>
          </Card>
        </>
      )}
    </div>
  )
}
