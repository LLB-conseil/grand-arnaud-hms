import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { must, useData } from '../lib/useData'
import { addDays, diffDays, fmtDate, fmtEur, toISO, todayISO } from '../lib/format'
import { EVENT_STATUS, contactName } from '../lib/events'
import { envoiText, receptionText, useChannelBoard } from '../lib/channels'
import { Badge, Card, Empty, ErrorBox, Loading } from './ui'

const ACTIVE = ['demande', 'option', 'confirme', 'en_cours', 'termine'] as const
const when = (iso: string, today: string) => {
  const n = diffDays(today, iso)
  return n === 0 ? "aujourd'hui" : n === 1 ? 'demain' : n > 1 ? `dans ${n} jours` : n === -1 ? 'hier' : `il y a ${-n} jours`
}
const dayOf = (ts: string) => toISO(new Date(ts))
const file = (id: string, activity?: string | null) => `/${activity === 'seminaire' ? 'seminaires' : 'mariages'}?dossier=${id}`

type Row = { key: string; title: string; sub: string; badge?: ReactNode; to: string; order: number }

function TodoCard({ title, rows, empty, max = 6, more, footer }: { title: string; rows: Row[]; empty: string; max?: number; more?: [string, string]; footer?: ReactNode }) {
  const navigate = useNavigate()
  return (
    <Card title={rows.length ? `${title} (${rows.length})` : title} actions={more && <button className="text-sm underline hover:text-or-dark" onClick={() => navigate(more[1])}>{more[0]}</button>}>
      {rows.length === 0 ? <Empty>{empty}</Empty> : (
        <ul className="-my-2 divide-y divide-beige-200 text-sm">
          {rows.slice(0, max).map((r) => (
            <li key={r.key}>
              <button className="flex w-full items-center gap-3 py-2.5 text-left hover:text-or-dark" onClick={() => navigate(r.to)}>
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{r.title}</span><span className="block text-nuit/65">{r.sub}</span></span>
                {r.badge}<ChevronRight size={16} className="shrink-0 text-nuit/40" />
              </button>
            </li>))}
          {rows.length > max && <li className="py-2 text-nuit/60">et {rows.length - max} autre{rows.length - max > 1 ? 's' : ''}</li>}
        </ul>
      )}
      {footer}
    </Card>
  )
}

/** « À faire » : ce qui demande une action, tiré des dossiers, devis, échéances et canaux. */
export default function HomeTodo() {
  const { can } = useAuth()
  const today = todayISO()
  const seeEvents = can('events.read'), seeCrm = can('crm.read'), seePay = can('billing.read'), seeQuotes = can('quotes.read')

  const d = useData(async () => {
    const none = Promise.resolve({ data: [], error: null })
    const evSel = 'id, title, reference, status, start_at, end_at, guests_count, option_expires_at, event_types(activity), contacts(first_name, last_name, partner_first_name, partner_last_name)' as const
    const [events, leads, quotes, sched] = await Promise.all([
      seeEvents ? supabase.from('events').select(evSel).in('status', ['demande', 'option', 'confirme', 'en_cours']).gte('end_at', `${today}T00:00:00`).order('start_at').limit(300) : none,
      seeCrm ? supabase.from('leads').select('id, title, stage, next_action, next_action_at').lte('next_action_at', today).not('stage', 'in', '(confirme,perdu,termine)').order('next_action_at').limit(50) : none,
      seeQuotes ? supabase.from('quotes').select('id, number, title, total_ttc, sent_at, created_at, event_id, events(title, status, event_types(activity)), email_messages(created_at, status)').eq('status', 'envoye').limit(200) : none,
      seePay ? supabase.from('payment_schedules').select('id, label, amount_ttc, due_date, event_id, events(title, status, event_types(activity)), reservations(number, status), payments(amount)').lte('due_date', addDays(today, 7)).order('due_date').limit(300) : none,
    ])
    return { events: must(events) as Ev[], leads: must(leads) as Lead[], quotes: must(quotes) as Quote[], sched: must(sched) as unknown as Sched[] }
  }, [today, seeEvents, seeCrm, seeQuotes, seePay], ['notifications'])

  if (!seeEvents && !seeCrm && !seePay && !seeQuotes) return null
  if (d.loading && !d.data) return <Loading />
  const x = d.data
  if (!x) return <ErrorBox message={d.error} />

  const upcoming: Row[] = x.events.filter((e) => ['confirme', 'en_cours', 'option'].includes(e.status) && dayOf(e.start_at) <= addDays(today, 30)).map((e) => ({
    key: e.id, title: e.title, order: 0, to: file(e.id, e.event_types?.activity),
    sub: [`${fmtDate(dayOf(e.start_at))}, ${dayOf(e.start_at) < today ? 'en cours' : when(dayOf(e.start_at), today)}`, e.guests_count ? `${e.guests_count} pers.` : ''].filter(Boolean).join(' · '),
    badge: <Badge className={EVENT_STATUS[e.status].cls}>{EVENT_STATUS[e.status].label}</Badge>,
  }))

  // Une ligne par dossier, même s'il y a plusieurs raisons de le relancer
  const follow = new Map<string, Row>()
  for (const e of x.events) {
    const start = dayOf(e.start_at); const exp = e.option_expires_at?.slice(0, 10)
    if (e.status === 'option' && exp && exp <= addDays(today, 7)) follow.set(e.id, { key: e.id, title: e.title, sub: `Option ${exp < today ? 'expirée' : 'à échéance'} ${when(exp, today)}`, badge: <Badge className="bg-rose-100 text-rose-800">Option</Badge>, to: file(e.id, e.event_types?.activity), order: diffDays(today, exp) - 1000 })
    else if (e.status === 'demande' && start <= addDays(today, 45)) follow.set(e.id, { key: e.id, title: e.title, sub: `${contactName(e.contacts)} · ${fmtDate(start)}, ${start < today ? 'date en cours' : when(start, today)}`, badge: <Badge className={start <= addDays(today, 14) ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}>À confirmer</Badge>, to: file(e.id, e.event_types?.activity), order: diffDays(today, start) })
  }
  for (const l of x.leads) follow.set(l.id, { key: l.id, title: l.title, sub: `${l.next_action || 'Relance'} · ${when(l.next_action_at!, today)}`, badge: l.stage === 'demande_recue' ? <Badge className="bg-sky-100 text-sky-800">Nouvelle</Badge> : <Badge className="bg-amber-100 text-amber-800">Relance</Badge>, to: `/crm?demande=${l.id}`, order: diffDays(today, l.next_action_at!) - 500 })
  for (const q of x.quotes) {
    // Compté depuis le dernier message parti : un devis relancé hier n'est pas à relancer aujourd'hui
    const mails = q.email_messages.filter((m) => m.status === 'envoye').map((m) => m.created_at)
    const last = mails.length ? mails.sort()[mails.length - 1] : null; const base = q.sent_at ?? q.created_at
    const sent = dayOf(last && last > base ? last : base)
    if (sent > addDays(today, -7) || (q.event_id && follow.has(q.event_id)) || ['perdu', 'annule', 'termine'].includes(q.events?.status ?? '')) continue
    follow.set(q.id, { key: q.id, title: q.events?.title ?? q.title ?? `Devis ${q.number ?? ''}`, sub: `Devis ${q.number ?? ''} de ${fmtEur(q.total_ttc)} sans réponse, dernier envoi ${when(sent, today)}`, badge: <Badge className="bg-amber-100 text-amber-800">Relance</Badge>, to: q.event_id ? file(q.event_id, q.events?.event_types?.activity) : '/devis', order: 100 })
  }
  const followRows = [...follow.values()].sort((a, b) => a.order - b.order)

  const due = x.sched.map((s) => ({ ...s, left: Math.round((Number(s.amount_ttc) - s.payments.reduce((t, p) => t + Number(p.amount), 0)) * 100) / 100 }))
    .filter((s) => s.left > 0.009 && (s.events ? (ACTIVE as readonly string[]).includes(s.events.status) : !['annulee', 'no_show'].includes(s.reservations?.status ?? '')))
  const payRows: Row[] = due.map((s) => {
    const check = /à confirmer/.test(s.label)   // marqué « Payée » dans l'ancien logiciel, sans règlement retrouvé
    return {
      key: s.id, title: s.events?.title ?? s.reservations?.number ?? s.label, order: 0, to: s.event_id ? file(s.event_id, s.events?.event_types?.activity) : '/reservations',
      sub: `${fmtEur(s.left)} · ${s.label.replace(/\s*\(.*à confirmer\)/, '').replace(/ – facture LabEvent.*/, '')}, échéance ${fmtDate(s.due_date)}`,
      badge: check ? <Badge className="bg-sky-100 text-sky-800">À vérifier</Badge> : s.due_date < today ? <Badge className="bg-rose-100 text-rose-800">En retard</Badge> : <Badge className="bg-amber-100 text-amber-800">À venir</Badge>,
    }
  })
  const sum = (f: (s: (typeof due)[number]) => boolean) => due.filter(f).reduce((t, s) => t + s.left, 0)
  const toCheck = sum((s) => /à confirmer/.test(s.label)); const expected = sum((s) => !/à confirmer/.test(s.label))

  return (
    <div className="space-y-6">
      <ErrorBox message={d.error} />
      <div className="grid items-start gap-6 xl:grid-cols-2">
        {(seeEvents || seeCrm || seeQuotes) && <TodoCard title="Demandes à relancer" rows={followRows} empty="Aucune relance à faire." more={seeCrm ? ['Toutes les demandes', '/crm'] : undefined} />}
        {seePay && <TodoCard title="Paiements à suivre" rows={payRows} empty="Aucun paiement attendu cette semaine." more={['Factures', '/factures']}
          footer={payRows.length > 0 && <p className="mt-4 border-t border-beige-200 pt-3 text-sm text-nuit/70">{[expected > 0 && `${fmtEur(expected)} à encaisser`, toCheck > 0 && `${fmtEur(toCheck)} à vérifier sur le relevé bancaire`].filter(Boolean).join(' · ')}</p>} />}
        {seeEvents && <TodoCard title="Événements des 30 prochains jours" rows={upcoming} empty="Aucun événement confirmé ou en option." more={['Planning des salles', '/planning-salles']} />}
        {can('reservations.read') && <ChannelsTodo />}
      </div>
    </div>
  )
}

function ChannelsTodo() {
  const { data } = useChannelBoard()
  if (!data) return null
  const r = data.reception, e = data.envoi; const prices = e.to_price ?? 0
  const rows: Row[] = []
  if (r.color !== 'vert') rows.push({ key: 'r', title: 'Réservations reçues', sub: receptionText(r), to: '/canaux', order: 0 })
  if (e.to_close + e.to_open > 0) rows.push({ key: 'e', title: 'Dates à corriger sur les sites', sub: envoiText({ ...e, to_price: 0 }), to: '/canaux', order: 1 })
  if (prices > 0) rows.push({ key: 'p', title: 'Prix à reporter sur les sites', sub: `${prices} nuit${prices > 1 ? 's' : ''}`, to: '/revenue?onglet=grille', order: 2 })
  return <TodoCard title="Booking et Airbnb" rows={rows} empty="Tout est à jour." />
}

type Contact = { first_name: string | null; last_name: string | null; partner_first_name: string | null; partner_last_name: string | null }
type Ev = { id: string; title: string; reference: string; status: keyof typeof EVENT_STATUS; start_at: string; end_at: string; guests_count: number | null; option_expires_at: string | null; event_types: { activity: string } | null; contacts: Contact | null }
type Lead = { id: string; title: string; stage: string; next_action: string | null; next_action_at: string | null }
type Quote = { id: string; number: string | null; title: string | null; total_ttc: number; sent_at: string | null; created_at: string; event_id: string | null; events: { title: string; status: string; event_types: { activity: string } | null } | null; email_messages: { created_at: string; status: string }[] }
type Sched = { id: string; label: string; amount_ttc: number; due_date: string; event_id: string | null; events: { title: string; status: string; event_types: { activity: string } | null } | null; reservations: { number: string; status: string } | null; payments: { amount: number }[] }
