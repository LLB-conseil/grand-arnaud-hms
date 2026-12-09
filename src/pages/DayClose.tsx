import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, Check, Lock, Printer } from 'lucide-react'
import { supabase, type Tables } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { must, useData } from '../lib/useData'
import { addDays, fmtDate, fmtDayLong, fmtEur, fmtPct, todayISO } from '../lib/format'
import { fmtDateTime } from '../lib/events'
import { humanError } from '../lib/errors'
import { Badge, Button, Card, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Stat } from '../components/ui'

type Check = { code: string; severity: string; label: string; reservation_id: string | null; detail: string | null }
type Pay = { method: string; code: string; count: number; amount: number }
export type DayReport = {
  date: string; rooms_available: number; rooms_occupied: number; guests: number; occupancy: number | null
  adr_ttc: number | null; revpar_ttc: number | null
  revenue: { hebergement_ht: number; hebergement_ttc: number; extras: { nature: string; ttc: number }[] }
  invoices: { count: number; total_ttc: number; list: { number: string; kind: string; total_ttc: number }[] }
  payments: Pay[]; payments_total: number
  arrivals: { number: string; guest: string; status: string; nights: number; room: string | null }[]
  departures: { number: string; guest: string; status: string; balance: number | null }[]
  in_house: { room: string | null; guest: string; persons: number; until: string }[]
  cancellations: { number: string; guest: string; arrival: string; reason: string | null }[]
  no_shows: { number: string; guest: string }[]
}
type Closure = Tables<'day_closures'>

const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')))

/** Clôture journalière : contrôles, rapport du jour, comptage de caisse, puis la journée est figée. */
export default function DayClose() {
  const { can, roles } = useAuth()
  const isDir = roles.includes('admin') || roles.includes('direction')
  const canClose = can('billing.write')
  const [date, setDate] = useState(todayISO())
  const [cash, setCash] = useState({ float: '', counted: '', card: '', notes: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [reopen, setReopen] = useState<string | null>(null)
  const [reason, setReason] = useState('')

  const d = useData(async () => {
    const closure = must(await supabase.from('day_closures').select('*').eq('business_date', date).eq('status', 'cloturee').maybeSingle())
    const checks = (must(await supabase.rpc('day_close_checks', { p_date: date })) ?? []) as Check[]
    const report = closure ? (closure.report as unknown as DayReport) : (must(await supabase.rpc('day_close_report', { p_date: date })) as unknown as DayReport)
    const history = must(await supabase.from('day_closures').select('*').order('business_date', { ascending: false }).order('closed_at', { ascending: false }).limit(30))
    return { closure, checks, report, history }
  }, [date], ['payments', 'reservations', 'day_closures'])

  const x = d.data
  const blocking = x?.checks.filter((c) => c.severity === 'bloquant') ?? []
  const warnings = x?.checks.filter((c) => c.severity !== 'bloquant') ?? []
  const cashExpected = x?.report.payments.filter((p) => p.code === 'especes').reduce((s, p) => s + Number(p.amount), 0) ?? 0
  const cardExpected = x?.report.payments.filter((p) => p.code === 'carte').reduce((s, p) => s + Number(p.amount), 0) ?? 0
  const cashGap = num(cash.counted) !== null ? (num(cash.counted) ?? 0) - (num(cash.float) ?? 0) - cashExpected : null
  const cardGap = num(cash.card) !== null ? (num(cash.card) ?? 0) - cardExpected : null

  async function close(force: boolean) {
    if (force && !confirm('Clôturer malgré les points bloquants ? Ils resteront notés dans la clôture.')) return
    setBusy(true); setErr(null)
    const { error } = await supabase.rpc('close_day', {
      p_date: date, p_cash_counted: num(cash.counted) ?? undefined, p_cash_float: num(cash.float) ?? undefined,
      p_card_terminal: num(cash.card) ?? undefined, p_notes: cash.notes || undefined, p_force: force,
    })
    setBusy(false)
    if (error) return setErr(humanError(error))
    setCash({ float: '', counted: '', card: '', notes: '' })
    void d.reload()
  }

  async function doReopen() {
    setBusy(true); setErr(null)
    const { error } = await supabase.rpc('reopen_day', { p_date: reopen!, p_reason: reason })
    setBusy(false)
    if (error) return setErr(humanError(error))
    setReopen(null); setReason(''); void d.reload()
  }

  return (
    <div>
      <PageHeader title="Clôture du jour"
        subtitle="Chaque soir : vérifier les arrivées et départs, compter la caisse, puis clôturer. Les encaissements d'une journée clôturée ne peuvent plus être modifiés. Sans clôture, la journée est clôturée automatiquement à 2 h du matin."
        actions={<div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => setDate(addDays(date, -1))}>‹</Button>
          <input type="date" className="input w-40" value={date} max={todayISO()} onChange={(e) => e.target.value && setDate(e.target.value)} />
          <Button variant="secondary" disabled={date >= todayISO()} onClick={() => setDate(addDays(date, 1))}>›</Button>
        </div>} />
      <ErrorBox message={err ?? d.error} />
      {!x ? <Loading /> : (
        <div className="space-y-5">
          <div className="text-sm text-nuit/70 first-letter:uppercase">{fmtDayLong(date)}</div>

          {x.closure ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm">
              <div className="flex items-center gap-2"><Lock size={16} className="text-emerald-700" />
                <span>Journée clôturée {x.closure.automatic ? <b>automatiquement</b> : null} le {fmtDateTime(x.closure.closed_at)}. Les encaissements de ce jour sont figés.</span></div>
              <div className="flex gap-2">
                <Link to={`/imprimer/cloture/${x.closure.id}`} target="_blank"><Button variant="secondary"><Printer size={15} /> Imprimer le rapport</Button></Link>
                {isDir && <Button variant="secondary" onClick={() => setReopen(date)}>Rouvrir</Button>}
              </div>
            </div>
          ) : null}

          <Card title="Contrôles avant clôture">
            {x.checks.length === 0 ? <div className="flex items-center gap-2 text-sm text-emerald-700"><Check size={16} /> Tout est en ordre.</div> : (
              <ul className="space-y-2 text-sm">
                {[...blocking, ...warnings].map((c, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <AlertTriangle size={16} className={c.severity === 'bloquant' ? 'mt-0.5 text-red-600' : 'mt-0.5 text-amber-600'} />
                    <div><Badge className={c.severity === 'bloquant' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}>{c.severity === 'bloquant' ? 'Bloquant' : 'À vérifier'}</Badge>{' '}
                      {c.label}{c.detail ? <span className="text-nuit/60"> — {c.detail}</span> : null}</div>
                  </li>
                ))}
              </ul>
            )}
            {blocking.length > 0 && !x.closure && <p className="mt-3 text-xs text-nuit/60">Les points bloquants se règlent depuis le tableau de bord ou la fiche réservation (check-in, check-out, non présenté).</p>}
          </Card>

          <ReportView r={x.report} />

          {!x.closure && canClose && date <= todayISO() && (
            <Card title="Caisse et clôture">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-3">
                  <div className="text-sm font-medium">Espèces (facultatif)</div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Fond de caisse du matin"><input className="input" inputMode="decimal" value={cash.float} onChange={(e) => setCash({ ...cash, float: e.target.value })} /></Field>
                    <Field label="Espèces comptées ce soir"><input className="input" inputMode="decimal" value={cash.counted} onChange={(e) => setCash({ ...cash, counted: e.target.value })} /></Field>
                  </div>
                  <div className="text-sm">Encaissé en espèces selon le logiciel : <b>{fmtEur(cashExpected)}</b>
                    {cashGap !== null && <> · Écart : <b className={Math.abs(cashGap) > 0.009 ? 'text-red-700' : 'text-emerald-700'}>{fmtEur(cashGap)}</b></>}</div>
                </div>
                <div className="space-y-3">
                  <div className="text-sm font-medium">Carte bancaire (facultatif)</div>
                  <Field label="Total du ticket de fin de journée du terminal"><input className="input" inputMode="decimal" value={cash.card} onChange={(e) => setCash({ ...cash, card: e.target.value })} /></Field>
                  <div className="text-sm">Encaissé par carte selon le logiciel : <b>{fmtEur(cardExpected)}</b>
                    {cardGap !== null && <> · Écart : <b className={Math.abs(cardGap) > 0.009 ? 'text-red-700' : 'text-emerald-700'}>{fmtEur(cardGap)}</b></>}</div>
                </div>
              </div>
              <Field label="Commentaire"><textarea className="input mt-3" rows={2} value={cash.notes} onChange={(e) => setCash({ ...cash, notes: e.target.value })} /></Field>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button busy={busy} disabled={blocking.length > 0} onClick={() => void close(false)}><Lock size={15} /> Clôturer la journée</Button>
                {blocking.length > 0 && isDir && <Button variant="secondary" busy={busy} onClick={() => void close(true)}>Clôturer quand même (direction)</Button>}
              </div>
            </Card>
          )}

          <Card title="Historique des clôtures">
            {x.history.length === 0 ? <Empty>Aucune clôture pour l'instant.</Empty> : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase text-nuit/60"><tr><th className="py-1.5">Journée</th><th>Clôture</th><th>Occupation</th><th>Encaissé</th><th>Écart caisse</th><th>Écart carte</th><th>Points</th><th></th></tr></thead>
                  <tbody>
                    {x.history.map((h: Closure) => { const r = h.report as unknown as DayReport; const n = (h.checks as unknown[]).length
                      return (
                        <tr key={h.id} className="border-t border-beige-200">
                          <td className="py-1.5"><button className="underline" onClick={() => setDate(h.business_date)}>{fmtDate(h.business_date)}</button></td>
                          <td>{h.status === 'rouverte' ? <Badge className="bg-beige-200">Rouverte{h.reopen_reason ? ` : ${h.reopen_reason}` : ''}</Badge> : h.automatic ? <Badge className="bg-amber-100 text-amber-800">Automatique</Badge> : fmtDateTime(h.closed_at)}</td>
                          <td>{r.rooms_occupied}/{r.rooms_available}</td>
                          <td>{fmtEur(r.payments_total)}</td>
                          <td className={h.cash_gap && Math.abs(h.cash_gap) > 0.009 ? 'text-red-700' : ''}>{h.cash_gap === null ? '—' : fmtEur(h.cash_gap)}</td>
                          <td className={h.card_gap && Math.abs(h.card_gap) > 0.009 ? 'text-red-700' : ''}>{h.card_gap === null ? '—' : fmtEur(h.card_gap)}</td>
                          <td>{n || '—'}</td>
                          <td><Link className="text-xs underline" to={`/imprimer/cloture/${h.id}`} target="_blank">Imprimer</Link></td>
                        </tr>)
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      <Modal open={!!reopen} title={`Rouvrir la journée du ${fmtDate(reopen)}`} onClose={() => setReopen(null)}
        footer={<><Button variant="secondary" onClick={() => setReopen(null)}>Annuler</Button><Button busy={busy} disabled={!reason.trim()} onClick={() => void doReopen()}>Rouvrir</Button></>}>
        <p className="mb-3 text-sm">Les encaissements de cette journée redeviendront modifiables. Le motif est conservé dans l'historique. Pensez à clôturer à nouveau ensuite.</p>
        <Field label="Motif *"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </Modal>
    </div>
  )
}

const STATUS: Record<string, string> = { option: 'option', confirmee: 'attendu', en_sejour: 'arrivé', terminee: 'parti' }

export function ReportView({ r }: { r: DayReport }) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Chambres occupées" value={`${r.rooms_occupied} / ${r.rooms_available}`} sub={`${r.guests} personne(s)`} />
        <Stat label="Taux d'occupation" value={fmtPct(r.occupancy)} />
        <Stat label="Prix moyen (TTC)" value={fmtEur(r.adr_ttc)} />
        <Stat label="RevPAR (TTC)" value={fmtEur(r.revpar_ttc)} />
        <Stat label="Encaissé ce jour" value={fmtEur(r.payments_total)} />
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <Card title="Chiffre d'affaires du jour">
          <table className="w-full text-sm"><tbody>
            <tr><td className="py-1">Hébergement (nuitées)</td><td className="text-right">{fmtEur(r.revenue.hebergement_ttc)} TTC</td></tr>
            <tr className="text-nuit/60"><td className="py-1 pl-3">dont HT</td><td className="text-right">{fmtEur(r.revenue.hebergement_ht)}</td></tr>
            {r.revenue.extras.map((e) => <tr key={e.nature}><td className="py-1 first-letter:uppercase">{e.nature.replace(/_/g, ' ')}</td><td className="text-right">{fmtEur(e.ttc)} TTC</td></tr>)}
            <tr className="border-t border-beige-200"><td className="py-1">Factures émises ({r.invoices.count})</td><td className="text-right">{fmtEur(r.invoices.total_ttc)} TTC</td></tr>
          </tbody></table>
        </Card>
        <Card title="Encaissements par moyen de paiement">
          {r.payments.length === 0 ? <Empty>Aucun encaissement ce jour.</Empty> : (
            <table className="w-full text-sm"><tbody>
              {r.payments.map((p) => <tr key={p.code}><td className="py-1">{p.method} <span className="text-nuit/50">({p.count})</span></td><td className="text-right">{fmtEur(p.amount)}</td></tr>)}
              <tr className="border-t border-beige-200 font-semibold"><td className="py-1">Total</td><td className="text-right">{fmtEur(r.payments_total)}</td></tr>
            </tbody></table>
          )}
        </Card>
        <Card title={`Arrivées (${r.arrivals.length})`}>
          {r.arrivals.length === 0 ? <Empty>Aucune arrivée.</Empty> : <ul className="space-y-1 text-sm">{r.arrivals.map((a) => <li key={a.number}><b>{a.guest || '—'}</b> · {a.room ?? 'chambre à attribuer'} · {a.nights} nuit(s) <span className="text-nuit/50">({STATUS[a.status] ?? a.status})</span></li>)}</ul>}
        </Card>
        <Card title={`Départs (${r.departures.length})`}>
          {r.departures.length === 0 ? <Empty>Aucun départ.</Empty> : <ul className="space-y-1 text-sm">{r.departures.map((a) => <li key={a.number}><b>{a.guest || '—'}</b> <span className="text-nuit/50">({STATUS[a.status] ?? a.status})</span>{a.balance && a.balance > 0.01 ? <span className="text-red-700"> · reste {fmtEur(a.balance)}</span> : null}</li>)}</ul>}
        </Card>
        <Card title={`En séjour cette nuit (${r.in_house.length})`}>
          {r.in_house.length === 0 ? <Empty>Personne.</Empty> : <ul className="space-y-1 text-sm">{r.in_house.map((a, i) => <li key={i}><b>{a.room ?? '—'}</b> · {a.guest} · {a.persons} pers. · jusqu'au {fmtDate(a.until)}</li>)}</ul>}
        </Card>
        <Card title="Annulations et non présentés">
          {r.cancellations.length + r.no_shows.length === 0 ? <Empty>Aucun.</Empty> : <ul className="space-y-1 text-sm">
            {r.cancellations.map((a) => <li key={a.number}>Annulée : <b>{a.guest}</b> (arrivée prévue le {fmtDate(a.arrival)}){a.reason ? ` — ${a.reason}` : ''}</li>)}
            {r.no_shows.map((a) => <li key={a.number}>Non présenté : <b>{a.guest}</b></li>)}
          </ul>}
        </Card>
      </div>
    </div>
  )
}
