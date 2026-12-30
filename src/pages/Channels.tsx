import { useEffect, useMemo, useState } from 'react'
import { ArrowBigLeft, ArrowBigRight, Check, Plus } from 'lucide-react'
import { supabase, type Tables } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { envoiText, receptionText, useChannelBoard, type ChannelAction, type LightColor } from '../lib/channels'
import { humanError } from '../lib/errors'
import { addDays, diffDays, fmtDate, fmtEur, todayISO } from '../lib/format'
import { roomLabel, useRefData } from '../lib/refdata'
import { must, useData } from '../lib/useData'
import { Badge, Button, Card, Empty, ErrorBox, Field, Loading, Modal, PageHeader } from '../components/ui'
import ReservationForm from '../components/ReservationForm'

type Message = Tables<'channel_messages'> & { reservation_channels: { name: string } | null }
const LIGHT: Record<LightColor, string> = { vert: 'fill-emerald-500 text-emerald-700', orange: 'fill-amber-400 text-amber-600', rouge: 'fill-rose-500 text-rose-700' }
const LIGHT_LABEL: Record<LightColor, string> = { vert: 'À jour', orange: 'À surveiller', rouge: 'Action requise' }
const MSG: Record<string, { label: string; cls: string }> = {
  a_integrer: { label: 'À intégrer', cls: 'bg-amber-100 text-amber-800' },
  rejete: { label: 'Rejetée', cls: 'bg-rose-100 text-rose-800' },
  integre: { label: 'Intégrée', cls: 'bg-emerald-100 text-emerald-800' },
  ignore: { label: 'Écartée', cls: 'bg-slate-100 text-slate-700' },
}
const PAYMENT: Record<string, string> = { plateforme: 'Encaissé par le site', etablissement: 'À encaisser sur place' }
// La nuit du 21 au 22 se note 21 dans le calendrier du site : on affiche les nuits, puis le jour de départ
const period = (a: Pick<ChannelAction, 'from_date' | 'to_date'>) => `${fmtDate(a.from_date)} → ${fmtDate(addDays(a.to_date, 1))}`

export default function Channels() {
  const { can } = useAuth()
  const canWrite = can('reservations.write')
  const board = useChannelBoard()
  const [tab, setTab] = useState<'attente' | 'journal'>('attente')
  const [edit, setEdit] = useState<{ open: boolean; m?: Message }>({ open: false })
  const [integrate, setIntegrate] = useState<Message | null>(null)
  const [offSale, setOffSale] = useState(false)
  const [resId, setResId] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const messages = useData(async () => {
    const q = supabase.from('channel_messages').select('*, reservation_channels(name)').order('created_at', { ascending: false }).limit(200)
    return must(await (tab === 'attente' ? q.in('status', ['a_integrer', 'rejete']) : q)) as Message[]
  }, [tab], ['channel_messages'])

  async function run(key: string, call: PromiseLike<{ error: unknown }>) {
    setBusy(key); setError(null)
    const { error: e } = await call
    if (e) setError(humanError(e))
    await Promise.all([board.reload(), messages.reload()])
    setBusy(null)
  }

  const b = board.data
  return (
    <>
      <PageHeader title="Canaux de vente" subtitle="Booking.com et Airbnb tenus à la main : ce qui reste à reprendre ici, et à fermer là-bas"
        actions={canWrite && <>
          <Button variant="secondary" onClick={() => setOffSale(true)}>Période hors vente</Button>
          <Button onClick={() => setEdit({ open: true })}><Plus size={16} /> Réservation reçue</Button>
        </>} />
      <ErrorBox message={error ?? board.error ?? messages.error} />
      {!b ? (board.loading && <Loading />) : (
        <div className="mt-2 grid gap-4 sm:grid-cols-2">
          <Light side="left" color={b.reception.color} title="Réception" text={receptionText(b.reception)} />
          <Light side="right" color={b.envoi.color} title="Envoi" text={envoiText(b.envoi)} />
        </div>
      )}

      <Card className="mt-6" title="Réservations reçues des sites" actions={
        <div className="flex rounded-md border border-beige-400 bg-white p-0.5">
          {(['attente', 'journal'] as const).map((k) => (
            <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k} className={`rounded px-3 py-1 text-sm ${tab === k ? 'bg-nuit text-ivoire' : 'hover:bg-casse'}`}>{k === 'attente' ? 'En attente' : 'Journal'}</button>
          ))}
        </div>}>
        {messages.loading && !messages.data ? <Loading /> : !messages.data?.length ? (
          <Empty>{tab === 'attente' ? 'Aucune réservation en attente. Dès qu’un site vous en annonce une, saisissez-la avec « Réservation reçue ».' : 'Aucun message pour le moment.'}</Empty>
        ) : (
          <ul className="divide-y divide-beige-200">
            {messages.data.map((m) => (
              <li key={m.id} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 basis-full text-sm sm:flex-1 sm:basis-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{[m.first_name, m.last_name].filter(Boolean).join(' ')}</span>
                    <Badge className={MSG[m.status]?.cls}>{MSG[m.status]?.label ?? m.status}</Badge>
                    <span className="text-nuit/60">{m.reservation_channels?.name}{m.external_ref ? ` · ${m.external_ref}` : ''}</span>
                  </div>
                  <div className="mt-1 text-nuit/70">
                    {fmtDate(m.arrival_date)} → {fmtDate(m.departure_date)} · {m.adults + m.children} pers. · {fmtEur(m.total_ttc)} TTC · {PAYMENT[m.payment_mode]}
                  </div>
                  {(m.payment_terms || m.cancellation_policy) && <div className="mt-0.5 text-xs text-nuit/60">{[m.payment_terms, m.cancellation_policy].filter(Boolean).join(' · ')}</div>}
                  {m.status === 'rejete' && <div className="mt-1 text-sm text-rose-800">Motif du rejet : {m.error_message}</div>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {m.reservation_id && <Button variant="secondary" onClick={() => setResId(m.reservation_id)}>Voir la réservation</Button>}
                  {canWrite && (m.status === 'a_integrer' || m.status === 'rejete') && <>
                    <Button variant="ghost" busy={busy === m.id} onClick={() => { if (confirm('Écarter ce message sans créer de réservation ? Il restera dans le journal.')) void run(m.id, supabase.from('channel_messages').update({ status: 'ignore', processed_at: new Date().toISOString() }).eq('id', m.id)) }}>Écarter</Button>
                    <Button variant="secondary" onClick={() => setEdit({ open: true, m })}>Corriger</Button>
                    <Button onClick={() => setIntegrate(m)}>Intégrer</Button>
                  </>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="mt-6" title="Dates à mettre à jour sur les sites">
        {!b ? (board.loading && <Loading />) : b.actions.length === 0 ? <Empty>Toutes les dates occupées sont notées comme fermées sur les sites.</Empty> : (
          <>
            <p className="mb-3 text-sm text-nuit/65">Changez d’abord les dates sur le site, puis cliquez sur « C’est fait ». Le PMS ne modifie pas les sites lui-même.</p>
            <ul className="divide-y divide-beige-200">
              {b.actions.map((a) => {
                const key = `${a.channel_id}-${a.from_date}-${a.action}`
                return (
                  <li key={key} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge className={a.action === 'fermer' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}>
                          {a.action === 'rouvrir' ? 'À rouvrir' : a.desired > 0 ? `Laisser ${a.desired} en vente` : 'À fermer'}
                        </Badge>
                        <span className="font-medium">{a.channel_name}</span>
                        <span>{period(a)}</span>
                        <span className="text-nuit/60">{a.nights} nuit{a.nights > 1 ? 's' : ''}</span>
                      </div>
                      {a.why && <div className="mt-1 text-nuit/65">{a.why}</div>}
                    </div>
                    {canWrite && <Button variant="secondary" busy={busy === key} onClick={() => void run(key, supabase.rpc('confirm_channel_nights', { p_channel: a.channel_id, p_from: a.from_date, p_to: a.to_date }))}><Check size={16} /> C’est fait</Button>}
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </Card>

      <Card className="mt-6" title="Contrôle des calendriers">
        <p className="mb-3 text-sm text-nuit/65">Une fois par semaine, comparez le calendrier de chaque site avec le planning des chambres.</p>
        <ul className="divide-y divide-beige-200">
          {b?.checks.map((c) => (
            <li key={c.channel_id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <div>
                <span className="font-medium">{c.channel_name}</span>
                <span className="text-nuit/60"> · {c.whole_property ? 'château entier' : `${c.units_for_sale} suites en vente`}</span>
                <div className={c.stale ? 'text-amber-800' : 'text-nuit/60'}>
                  {c.last_check ? `Dernier contrôle le ${new Date(c.last_check).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}` : 'Jamais contrôlé'}{c.last_check && c.stale ? ' : à refaire' : ''}
                </div>
              </div>
              {canWrite && <Button variant="secondary" busy={busy === `c-${c.channel_id}`} onClick={() => void run(`c-${c.channel_id}`, supabase.rpc('record_channel_check', { p_channel: c.channel_id }))}>J’ai comparé les calendriers</Button>}
            </li>
          ))}
        </ul>
      </Card>

      <MessageForm open={edit.open} message={edit.m} onClose={() => setEdit({ open: false })} onSaved={() => { setEdit({ open: false }); void board.reload(); void messages.reload() }} />
      <IntegrateModal message={integrate} onClose={() => { setIntegrate(null); void board.reload(); void messages.reload() }} />
      <OffSaleModal open={offSale} channels={b?.checks ?? []} onClose={() => setOffSale(false)} onSaved={() => { setOffSale(false); void board.reload() }} />
      <ReservationForm open={!!resId} reservationId={resId} onClose={() => setResId(null)} onSaved={() => { setResId(null); void board.reload() }} />
    </>
  )
}

function Light({ side, color, title, text }: { side: 'left' | 'right'; color: LightColor; title: string; text: string }) {
  const Icon = side === 'left' ? ArrowBigLeft : ArrowBigRight
  return (
    <div className="card flex items-center gap-4 p-4">
      <Icon size={52} strokeWidth={1.2} className={`shrink-0 ${LIGHT[color]}`} aria-hidden />
      <div className="min-w-0">
        <div className="font-serif text-xl font-semibold">{title}</div>
        <div className="text-sm"><span className="font-medium">{LIGHT_LABEL[color]}</span><span className="text-nuit/65"> · {text}</span></div>
      </div>
    </div>
  )
}

const blank = { channel_id: '', external_ref: '', first_name: '', last_name: '', email: '', phone: '', arrival_date: '', departure_date: '', adults: '2', children: '0', total_ttc: '', payment_mode: 'plateforme', payment_terms: '', cancellation_policy: '', notes: '' }

function MessageForm({ open, message, onClose, onSaved }: { open: boolean; message?: Message; onClose: () => void; onSaved: () => void }) {
  const { establishment } = useAuth()
  const ref = useRefData()
  const [f, setF] = useState(blank)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const channels = useMemo(() => (ref.data?.channels ?? []).filter((c) => c.is_ota), [ref.data])
  useEffect(() => {
    if (!open) return
    setError(null)
    setF(message ? {
      channel_id: message.channel_id, external_ref: message.external_ref ?? '', first_name: message.first_name ?? '', last_name: message.last_name, email: message.email ?? '', phone: message.phone ?? '',
      arrival_date: message.arrival_date, departure_date: message.departure_date, adults: String(message.adults), children: String(message.children), total_ttc: String(message.total_ttc),
      payment_mode: message.payment_mode, payment_terms: message.payment_terms ?? '', cancellation_policy: message.cancellation_policy ?? '', notes: message.notes ?? '',
    } : { ...blank, arrival_date: todayISO(), departure_date: addDays(todayISO(), 1) })
  }, [open, message])
  const channelId = f.channel_id || channels.find((c) => c.code === 'booking')?.id || channels[0]?.id || ''
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))
  const nights = f.arrival_date && f.departure_date ? diffDays(f.arrival_date, f.departure_date) : 0

  async function save() {
    if (!establishment) return
    if (!f.last_name.trim()) { setError('Indiquez le nom du client.'); return }
    if (nights <= 0) { setError('La date de départ doit suivre la date d’arrivée.'); return }
    setBusy(true); setError(null)
    const n = (s: string) => s.trim() || null
    const row = {
      establishment_id: establishment.id, channel_id: channelId, external_ref: n(f.external_ref), first_name: n(f.first_name), last_name: f.last_name.trim(), email: n(f.email), phone: n(f.phone),
      arrival_date: f.arrival_date, departure_date: f.departure_date, adults: Number(f.adults) || 1, children: Number(f.children) || 0, total_ttc: Number(f.total_ttc.replace(',', '.')) || 0,
      payment_mode: f.payment_mode, payment_terms: n(f.payment_terms), cancellation_policy: n(f.cancellation_policy), notes: n(f.notes), status: 'a_integrer', error_message: null,
    }
    const { error: e } = message ? await supabase.from('channel_messages').update(row).eq('id', message.id) : await supabase.from('channel_messages').insert(row)
    setBusy(false)
    if (e) setError((e as { code?: string }).code === '23505' ? 'Cette référence est déjà enregistrée pour ce site. Pour une deuxième suite, ajoutez /2 à la référence.' : humanError(e))
    else onSaved()
  }

  return (
    <Modal open={open} wide title={message ? 'Corriger la réservation reçue' : 'Réservation reçue d’un site'} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button busy={busy} onClick={() => void save()}>Enregistrer</Button></>}>
      <div className="space-y-4">
        <ErrorBox message={error ?? ref.error} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Site"><select className="input" value={channelId} onChange={set('channel_id')}>{channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Référence du site" hint="Une ligne par suite : ajoutez /2, /3… pour les suivantes"><input className="input" value={f.external_ref} onChange={set('external_ref')} /></Field>
          <Field label="Prénom"><input className="input" value={f.first_name} onChange={set('first_name')} /></Field>
          <Field label="Nom"><input className="input" value={f.last_name} onChange={set('last_name')} /></Field>
          <Field label="E-mail"><input type="email" className="input" value={f.email} onChange={set('email')} /></Field>
          <Field label="Téléphone"><input className="input" value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Arrivée"><input type="date" className="input" value={f.arrival_date} onChange={set('arrival_date')} /></Field>
          <Field label="Départ" hint={nights > 0 ? `${nights} nuit${nights > 1 ? 's' : ''}` : undefined}><input type="date" className="input" value={f.departure_date} onChange={set('departure_date')} /></Field>
          <Field label="Adultes"><input type="number" min={1} className="input" value={f.adults} onChange={set('adults')} /></Field>
          <Field label="Enfants"><input type="number" min={0} className="input" value={f.children} onChange={set('children')} /></Field>
          <Field label="Total du séjour TTC"><input inputMode="decimal" className="input" value={f.total_ttc} onChange={set('total_ttc')} /></Field>
          <Field label="Paiement"><select className="input" value={f.payment_mode} onChange={set('payment_mode')}><option value="plateforme">{PAYMENT.plateforme}</option><option value="etablissement">{PAYMENT.etablissement}</option></select></Field>
        </div>
        <Field label="Conditions de paiement" hint="Jamais de numéro de carte bancaire"><input className="input" value={f.payment_terms} onChange={set('payment_terms')} /></Field>
        <Field label="Conditions d’annulation"><input className="input" value={f.cancellation_policy} onChange={set('cancellation_policy')} /></Field>
        <Field label="Demandes du client"><textarea className="input" rows={2} value={f.notes} onChange={set('notes')} /></Field>
      </div>
    </Modal>
  )
}

function IntegrateModal({ message: m, onClose }: { message: Message | null; onClose: () => void }) {
  const ref = useRefData()
  const [room, setRoom] = useState('')
  const [taken, setTaken] = useState<Set<string> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    setRoom(''); setError(null); setTaken(null)
    if (!m) return
    void supabase.from('room_allocations').select('room_id').overlaps('period', `[${m.arrival_date},${m.departure_date})`)
      .then(({ data, error: e }) => { if (e) setError(humanError(e)); setTaken(new Set((data ?? []).map((x) => x.room_id))) })
  }, [m])
  if (!m) return null
  const free = (ref.data?.rooms ?? []).filter((r) => r.sellable && !taken?.has(r.id))

  async function go() {
    setBusy(true); setError(null)
    const { data, error: e } = await supabase.rpc('integrate_channel_message', { p_message: m!.id, p_room: room })
    setBusy(false)
    const res = data as { ok: boolean; error?: string } | null
    if (e) setError(humanError(e))
    else if (!res?.ok) setError(res?.error ?? 'Réservation rejetée')
    else onClose()
  }

  return (
    <Modal open title="Intégrer dans le PMS" onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button busy={busy} disabled={!room} onClick={() => void go()}>Intégrer</Button></>}>
      <div className="space-y-4 text-sm">
        <ErrorBox message={error ?? ref.error} />
        <p>{[m.first_name, m.last_name].filter(Boolean).join(' ')} · {fmtDate(m.arrival_date)} → {fmtDate(m.departure_date)} · {fmtEur(m.total_ttc)} TTC</p>
        {!taken || !ref.data ? <Loading /> : free.length === 0
          ? <p className="text-rose-800">Aucune suite libre sur ces dates : c’est une double réservation. Contactez le client ou le site avant d’aller plus loin.</p>
          : <Field label="Suite" hint={`${free.length} libre${free.length > 1 ? 's' : ''} sur tout le séjour`}>
              <select className="input" value={room} onChange={(e) => setRoom(e.target.value)}><option value="">Choisir une suite</option>{free.map((r) => <option key={r.id} value={r.id}>{roomLabel(r)}</option>)}</select>
            </Field>}
      </div>
    </Modal>
  )
}

function OffSaleModal({ open, channels, onClose, onSaved }: { open: boolean; channels: { channel_id: string; channel_name: string }[]; onClose: () => void; onSaved: () => void }) {
  const [channel, setChannel] = useState('')
  const [from, setFrom] = useState(todayISO())
  const [to, setTo] = useState(addDays(todayISO(), 1))
  const [off, setOff] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const id = channel || channels[0]?.channel_id || ''
  async function save() {
    if (!id) return
    if (!from || !to || to < from) { setError('La dernière nuit doit suivre la première.'); return }
    setBusy(true); setError(null)
    const { error: e } = await supabase.rpc('set_channel_off_sale', { p_channel: id, p_from: from, p_to: to, p_off: off })
    setBusy(false)
    if (e) setError(humanError(e)); else onSaved()
  }
  return (
    <Modal open={open} title="Période hors vente" onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button busy={busy} onClick={() => void save()}>Enregistrer</Button></>}>
      <div className="space-y-4">
        <ErrorBox message={error} />
        <p className="text-sm text-nuit/65">Notez ici les périodes que vous avez fermées ou rouvertes à la vente sur le site lui-même, par exemple hors saison.</p>
        <Field label="Site"><select className="input" value={id} onChange={(e) => setChannel(e.target.value)}>{channels.map((c) => <option key={c.channel_id} value={c.channel_id}>{c.channel_name}</option>)}</select></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Première nuit"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Dernière nuit"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        <Field label="Sur le site, cette période est"><select className="input" value={off ? 'off' : 'on'} onChange={(e) => setOff(e.target.value === 'off')}><option value="off">Fermée à la vente</option><option value="on">Ouverte à la vente</option></select></Field>
      </div>
    </Modal>
  )
}
