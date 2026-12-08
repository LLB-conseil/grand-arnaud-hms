import { useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { fmtDate, fmtEur, todayISO } from '../lib/format'
import { Button, Card, ErrorBox, Loading, Modal } from './ui'

type Day = {
  stay_date: string; season: string | null; season_level: string | null; weekend: boolean; events: string | null; event_impact: string | null
  grid_price: number | null; applied_price: number | null; applied_source: string | null; recommended_price: number | null; reco_id: string | null
  reco_reason: string | null; rooms_sold: number; capacity: number; occupancy: number | null; lead_days: number; comp_median: number | null
  status: string; status_reason: string
}

export const RATE_STATUS: Record<string, { label: string; cls: string; dot: string }> = {
  augmenter: { label: 'Peut augmenter', cls: 'bg-emerald-100 text-emerald-900', dot: 'bg-emerald-600' },
  trop_bas: { label: 'Trop bas', cls: 'bg-sky-100 text-sky-900', dot: 'bg-sky-600' },
  trop_cher: { label: 'Trop cher', cls: 'bg-rose-100 text-rose-900', dot: 'bg-rose-600' },
  stimuler: { label: 'À stimuler', cls: 'bg-amber-100 text-amber-900', dot: 'bg-amber-500' },
  ok: { label: 'Cohérent', cls: 'bg-white text-nuit', dot: 'bg-beige-400' },
  passe: { label: 'Passé', cls: 'bg-beige-100 text-nuit/40', dot: 'bg-beige-200' },
}
const LEVEL_BORDER: Record<string, string> = { basse: 'border-l-sky-300', moyenne: 'border-l-beige-400', haute: 'border-l-or', tres_haute: 'border-l-rose-400' }
const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre']

/** Calendrier tarifaire annuel : grille, prix appliqué, recommandation, lecture rapide par couleur. */
export default function RateCalendar() {
  const { can } = useAuth()
  const write = can('revenue.write')
  const [year, setYear] = useState(Math.max(new Date().getFullYear(), new Date().getMonth() >= 10 ? new Date().getFullYear() + 1 : new Date().getFullYear()))
  const [open, setOpen] = useState<Day | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [filter, setFilter] = useState<string>('')
  const d = useData(async () => must(await supabase.rpc('rate_calendar', { p_from: `${year}-01-01`, p_to: `${year}-12-31` })) as Day[], [year], ['room_rates', 'pricing_recommendations'])
  const counts = useMemo(() => (d.data ?? []).reduce<Record<string, number>>((a, x) => { a[x.status] = (a[x.status] ?? 0) + 1; return a }, {}), [d.data])

  async function applyGrid(overwrite: boolean) {
    const from = todayISO() > `${year}-01-01` ? todayISO() : `${year}-01-01`
    if (!confirm(`Écrire la grille saisonnière dans le calendrier du ${fmtDate(from)} au 31/12/${year} ?${overwrite ? '\n\nATTENTION : les prix saisis à la main seront remplacés.' : '\n\nLes prix saisis à la main sont conservés.'}\nC'est ce prix qui sera proposé à la réservation.`)) return
    setBusy(true); setErr(null)
    const { data, error } = await supabase.rpc('apply_season_grid', { p_from: from, p_to: `${year}-12-31`, p_overwrite_manual: overwrite })
    setBusy(false)
    if (error) setErr(humanError(error)); else { setMsg(`${data} date(s) mises à jour.`); void d.reload() }
  }
  async function setPrice(day: Day, price: number) {
    setBusy(true); setErr(null)
    const { data: rule } = await supabase.from('pricing_rules').select('room_type_id, reference_rate_plan_id').eq('active', true).order('base_price_ttc', { ascending: false }).limit(1).maybeSingle()
    if (!rule) { setBusy(false); setErr('Aucune règle de prix active (Paramètres).'); return }
    const { error } = await supabase.from('room_rates').upsert({ rate_plan_id: rule.reference_rate_plan_id, room_type_id: rule.room_type_id, stay_date: day.stay_date, price_ttc: price, source: 'manuel' }, { onConflict: 'rate_plan_id,room_type_id,stay_date' })
    setBusy(false)
    if (error) setErr(humanError(error)); else { setOpen(null); void d.reload() }
  }
  async function acceptReco(day: Day) {
    if (!day.reco_id) return
    setBusy(true); setErr(null)
    const { error } = await supabase.rpc('decide_recommendation', { p_id: day.reco_id, p_accept: true, p_comment: 'Validé depuis le calendrier tarifaire' })
    setBusy(false)
    if (error) setErr(humanError(error)); else { setOpen(null); void d.reload() }
  }

  const byMonth = useMemo(() => {
    const m: Day[][] = Array.from({ length: 12 }, () => [])
    for (const x of d.data ?? []) m[Number(x.stay_date.slice(5, 7)) - 1].push(x)
    return m
  }, [d.data])

  return (
    <div className="space-y-4">
      <ErrorBox message={err ?? d.error} />
      <Card title={`Calendrier tarifaire ${year}`} actions={
        <div className="flex flex-wrap items-center gap-2">
          <select className="input w-auto py-1" value={year} onChange={(e) => setYear(Number(e.target.value))}>{[year - 1, year, year + 1].map((y) => <option key={y} value={y}>{y}</option>)}</select>
          {write && <Button variant="secondary" busy={busy} onClick={() => void applyGrid(false)}>Appliquer la grille</Button>}
        </div>}>
        <p className="mb-3 text-sm text-nuit/65">Prix de la suite de référence, par nuit, TTC, petit-déjeuner non compris (les autres chambres suivent leur coefficient). Chaque case affiche le prix <strong>appliqué</strong> (ou, en gris, celui de la grille s'il n'est pas encore appliqué) ; une flèche signale une recommandation en attente. Cliquez sur une date pour la détailler, appliquer la recommandation ou saisir un prix.</p>
        {msg && <p className="mb-3 rounded bg-emerald-50 p-2 text-sm text-emerald-900">{msg}</p>}
        <div className="mb-3 flex flex-wrap gap-2 text-xs">
          {Object.entries(RATE_STATUS).filter(([k]) => k !== 'passe').map(([k, v]) => (
            <button key={k} type="button" onClick={() => setFilter(filter === k ? '' : k)} className={`flex items-center gap-1.5 rounded border px-2 py-1 ${filter === k ? 'border-nuit' : 'border-beige-300'}`}>
              <span className={`h-2.5 w-2.5 rounded-full ${v.dot}`} />{v.label} ({counts[k] ?? 0})
            </button>
          ))}
          <span className="ml-auto flex items-center gap-2 text-nuit/55">Bordure : <span className="border-l-4 border-l-sky-300 pl-1">basse</span><span className="border-l-4 border-l-beige-400 pl-1">moyenne</span><span className="border-l-4 border-l-or pl-1">haute</span><span className="border-l-4 border-l-rose-400 pl-1">très haute</span></span>
        </div>
        {d.loading && !d.data ? <Loading /> : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {byMonth.map((days, mi) => days.length > 0 && (
              <div key={mi}>
                <div className="mb-1 text-sm font-semibold">{MONTHS[mi]}</div>
                <div className="grid grid-cols-7 gap-0.5 text-[10px]">
                  {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((x, i) => <div key={i} className="text-center text-nuit/45">{x}</div>)}
                  {Array.from({ length: (new Date(days[0].stay_date + 'T12:00:00').getDay() + 6) % 7 }, (_, i) => <div key={`b${i}`} />)}
                  {days.map((x) => {
                    const st = RATE_STATUS[x.status] ?? RATE_STATUS.ok
                    const price = x.applied_price ?? x.grid_price
                    const dim = filter && x.status !== filter
                    return (
                      <button key={x.stay_date} type="button" onClick={() => setOpen(x)} title={`${fmtDate(x.stay_date)} · ${st.label} · ${x.status_reason}`}
                        className={`rounded border-l-4 ${LEVEL_BORDER[x.season_level ?? ''] ?? 'border-l-transparent'} ${st.cls} px-0.5 py-0.5 text-left leading-tight ${dim ? 'opacity-25' : ''} ${x.events ? 'ring-1 ring-or' : ''}`}>
                        <div className="flex justify-between"><span>{Number(x.stay_date.slice(8))}</span>{x.rooms_sold > 0 && <span className="text-nuit/60">{x.rooms_sold}/{x.capacity}</span>}</div>
                        <div className={`font-semibold ${x.applied_price == null ? 'text-nuit/45' : ''}`}>{price != null ? Math.round(Number(price)) : '—'}
                          {x.recommended_price != null && <span className={Number(x.recommended_price) > Number(price) ? 'text-emerald-700' : 'text-rose-700'}>{Number(x.recommended_price) > Number(price) ? '↑' : '↓'}</span>}</div>
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal open={!!open} title={open ? `Nuit du ${new Date(open.stay_date + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}` : ''} onClose={() => setOpen(null)}>
        {open && <DayDetail day={open} write={write} busy={busy} onSet={(p) => void setPrice(open, p)} onAccept={() => void acceptReco(open)} />}
      </Modal>
    </div>
  )
}

function DayDetail({ day, write, busy, onSet, onAccept }: { day: Day; write: boolean; busy: boolean; onSet: (p: number) => void; onAccept: () => void }) {
  const [v, setV] = useState(String(Math.round(Number(day.applied_price ?? day.recommended_price ?? day.grid_price ?? 0))))
  const st = RATE_STATUS[day.status] ?? RATE_STATUS.ok
  const hist = useData(async () => (await supabase.rpc('rate_history', { p_date: day.stay_date })).data as { occurred_at: string; actor: string; action: string; old_price: number | null; new_price: number | null; source: string | null; rate_plan: string | null }[] ?? [], [day.stay_date])
  return (
    <div className="space-y-3 text-sm">
      <div className={`rounded p-2 ${st.cls}`}><strong>{st.label}</strong> — {day.status_reason}</div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
        <dt className="text-nuit/60">Saison</dt><dd>{day.season ?? '—'}{day.weekend && ' · week-end'}</dd>
        {day.events && <><dt className="text-nuit/60">Date spéciale</dt><dd>{day.events}</dd></>}
        <dt className="text-nuit/60">Prix de grille</dt><dd>{fmtEur(day.grid_price)}</dd>
        <dt className="text-nuit/60">Prix appliqué</dt><dd>{day.applied_price != null ? `${fmtEur(day.applied_price)} (${day.applied_source === 'manuel' ? 'saisi à la main' : day.applied_source === 'recommandation' ? 'recommandation validée' : 'grille'})` : 'pas encore appliqué'}</dd>
        <dt className="text-nuit/60">Recommandé</dt><dd>{day.recommended_price != null ? fmtEur(day.recommended_price) : 'aucune recommandation en attente'}</dd>
        <dt className="text-nuit/60">Remplissage</dt><dd>{day.rooms_sold} / {day.capacity} chambres · J-{Math.max(day.lead_days, 0)}</dd>
        {day.comp_median != null && <><dt className="text-nuit/60">Concurrents (médiane)</dt><dd>{fmtEur(day.comp_median)}</dd></>}
      </dl>
      {day.reco_reason && <p className="text-xs text-nuit/65">Pourquoi : {day.reco_reason}</p>}
      {write && day.status !== 'passe' && (
        <div className="flex flex-wrap items-end gap-2 border-t border-beige-200 pt-3">
          {day.reco_id && <Button variant="gold" busy={busy} onClick={onAccept}>Appliquer {fmtEur(day.recommended_price)}</Button>}
          <label className="text-xs">Prix saisi à la main (€ TTC)<input className="input mt-0.5 w-28" inputMode="numeric" value={v} onChange={(e) => setV(e.target.value)} /></label>
          <Button variant="secondary" busy={busy} onClick={() => { const n = Number(v.replace(',', '.')); if (n > 0) onSet(n) }}>Enregistrer ce prix</Button>
        </div>
      )}
      <div className="border-t border-beige-200 pt-3">
        <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-nuit/55">Historique des modifications</div>
        {(hist.data?.length ?? 0) === 0 ? <p className="text-xs text-nuit/50">Aucune modification enregistrée pour cette date.</p> : (
          <ul className="space-y-1 text-xs">
            {hist.data!.map((h, i) => <li key={i}>{new Date(h.occurred_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} · {h.actor} · {h.rate_plan ?? ''} : {h.old_price != null ? `${h.old_price} € → ` : ''}{h.new_price != null ? `${h.new_price} €` : 'supprimé'}{h.source ? ` (${h.source})` : ''}</li>)}
          </ul>
        )}
      </div>
    </div>
  )
}
