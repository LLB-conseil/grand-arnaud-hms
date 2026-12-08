import { useEffect, useMemo, useState } from 'react'
import { supabase, type Enums, type Tables, type Views } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { addDays, diffDays, fmtDate, fmtEur, todayISO } from '../lib/format'
import { RESERVATION_STATUS, STAY_PURPOSE } from '../lib/labels'
import { guestName, roomLabel, useRefData } from '../lib/refdata'
import { Badge, Button, ErrorBox, Field, Loading, Modal } from './ui'

export interface ReservationPreset { roomId?: string; arrival?: string; departure?: string; groupId?: string; occupant?: string }

interface Props {
  open: boolean
  reservationId?: string | null
  preset?: ReservationPreset
  onClose: () => void
  onSaved: (id: string) => void
}

type Status = Enums<'reservation_status'>
type GuestLite = Pick<Tables<'guests'>, 'id' | 'first_name' | 'last_name' | 'email' | 'phone'>

const emptyGuest = { first_name: '', last_name: '', email: '', phone: '', address_line: '', postal_code: '', city: '', country: '' }

export default function ReservationForm({ open, reservationId, preset, onClose, onSaved }: Props) {
  const { establishment, can } = useAuth()
  const ref = useRefData()
  const canWrite = can('reservations.write')

  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Réservation
  const [number, setNumber] = useState<string | null>(null)
  const [status, setStatus] = useState<Status>('confirmee')
  const [originalStatus, setOriginalStatus] = useState<Status | null>(null)
  const [arrival, setArrival] = useState(todayISO())
  const [departure, setDeparture] = useState(addDays(todayISO(), 1))
  const [adults, setAdults] = useState(2)
  const [children, setChildren] = useState(0)
  const [roomId, setRoomId] = useState('')
  const [rrId, setRrId] = useState<string | null>(null)
  const [channelId, setChannelId] = useState('')
  const [ratePlanId, setRatePlanId] = useState('')
  const [rate, setRate] = useState('')
  const [deposit, setDeposit] = useState('0')
  const [purpose, setPurpose] = useState('loisir')
  const [requests, setRequests] = useState('')
  const [cancelPolicy, setCancelPolicy] = useState('')
  const [eta, setEta] = useState('')
  const [etd, setEtd] = useState('')
  const [externalRef, setExternalRef] = useState('')
  const [optionUntil, setOptionUntil] = useState('')
  const [cancelReason, setCancelReason] = useState('')

  // Client
  const [guestId, setGuestId] = useState<string | null>(null)
  const [version, setVersion] = useState<string | null>(null)
  const [invoices, setInvoices] = useState<{ id: string; number: string | null; kind: string; status: string; total_ttc: number }[]>([])
  const [twins, setTwins] = useState<GuestLite[]>([])
  const [guestLabel, setGuestLabel] = useState('')
  const [newGuest, setNewGuest] = useState({ ...emptyGuest })
  const [search, setSearch] = useState('')
  const [results, setResults] = useState<GuestLite[]>([])

  // Disponibilités et paiements
  const [busyRooms, setBusyRooms] = useState<Map<string, string>>(new Map())
  const [balance, setBalance] = useState<Views<'v_reservation_balance'> | null>(null)
  const [payments, setPayments] = useState<(Tables<'payments'> & { payment_methods: { name: string } | null })[]>([])
  const [pay, setPay] = useState({ method: '', amount: '', reference: '' })
  const [charges, setCharges] = useState<{ id: string; label: string; nature: string; quantity: number; unit_price_ttc: number; vat_rate: number; invoiced_in: string | null }[]>([])
  const [extra, setExtra] = useState({ label: '', nature: 'restauration', quantity: '1', price: '', vat: '10' })

  const nights = Math.max(0, diffDays(arrival, departure))
  const total = nights * (Number(rate) || 0)
  const isNew = !reservationId

  // Chargement / réinitialisation
  useEffect(() => {
    if (!open) return
    setError(null); setCancelReason(''); setSearch(''); setResults([])
    if (!reservationId) {
      setNumber(null); setStatus('confirmee'); setOriginalStatus(null)
      const a = preset?.arrival ?? todayISO()
      setArrival(a); setDeparture(preset?.departure ?? addDays(a, 1))
      setAdults(2); setChildren(0); setRoomId(preset?.roomId ?? ''); setRrId(null)
      setRatePlanId(''); setRate(''); setDeposit('0'); setPurpose('loisir'); setRequests(''); setCancelPolicy('')
      setEta(''); setEtd(''); setExternalRef(''); setOptionUntil('')
      setGuestId(null); setGuestLabel(''); setNewGuest({ ...emptyGuest }); setVersion(null)
      setBalance(null); setPayments([])
      return
    }
    setLoading(true)
    ;(async () => {
      const { data: r, error: e } = await supabase.from('reservations')
        .select('*, guests(id, first_name, last_name, email, phone), reservation_rooms(id, room_id, nightly_rate_ttc, created_at)')
        .eq('id', reservationId).single()
      if (e || !r) { setError(humanError(e)); setLoading(false); return }
      const rr = [...(r.reservation_rooms ?? [])].sort((x, y) => x.created_at.localeCompare(y.created_at))[0]
      setNumber(r.number); setStatus(r.status); setOriginalStatus(r.status); setVersion(r.updated_at)
      setArrival(r.arrival_date); setDeparture(r.departure_date); setAdults(r.adults); setChildren(r.children)
      setRoomId(rr?.room_id ?? ''); setRrId(rr?.id ?? null); setRate(rr ? String(rr.nightly_rate_ttc) : '')
      setChannelId(r.channel_id); setRatePlanId(r.rate_plan_id ?? ''); setDeposit(String(r.deposit_required))
      setPurpose(r.stay_purpose ?? ''); setRequests(r.special_requests ?? ''); setCancelPolicy(r.cancellation_policy ?? '')
      setEta(r.eta?.slice(0, 5) ?? ''); setEtd(r.etd?.slice(0, 5) ?? ''); setExternalRef(r.external_ref ?? '')
      setOptionUntil(r.option_expires_at ? r.option_expires_at.slice(0, 16) : '')
      setGuestId(r.guest_id); setGuestLabel(r.guests ? `${guestName(r.guests)}${r.guests.email ? ` · ${r.guests.email}` : ''}` : '')
      await loadMoney(reservationId)
      setLoading(false)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, reservationId])

  // Canal par défaut
  useEffect(() => {
    if (open && isNew && !channelId && ref.data?.channels.length) {
      setChannelId(ref.data.channels.find((c) => c.code === 'direct')?.id ?? ref.data.channels[0].id)
    }
  }, [open, isNew, channelId, ref.data])

  // Chambres occupées sur la période (hors cette réservation)
  useEffect(() => {
    if (!open || nights <= 0) { setBusyRooms(new Map()); return }
    void (async () => {
      const { data } = await supabase.from('room_allocations')
        .select('room_id, reservation_room_id, kind')
        .overlaps('period', `[${arrival},${departure})`)
      const m = new Map<string, string>()
      for (const a of data ?? []) {
        if (rrId && a.reservation_room_id === rrId) continue
        m.set(a.room_id, a.kind === 'hors_service' ? 'hors service' : 'occupée')
      }
      setBusyRooms(m)
    })()
  }, [open, arrival, departure, nights, rrId])

  // Doublons : un client saisi comme nouveau existe peut-être déjà
  useEffect(() => {
    const g = newGuest
    const email = g.email.trim().toLowerCase(), phone = g.phone.replace(/[^0-9+]/g, ''), last = g.last_name.trim(), first = g.first_name.trim()
    if (!open || guestId || (!email && phone.length < 6 && !(last.length >= 2 && first.length >= 2))) { setTwins([]); return }
    const t = setTimeout(async () => {
      const clean = (x: string) => x.replace(/[%,()*]/g, ' ')
      const conds = [email && `email.ilike.${clean(email)}`, phone.length >= 6 && `phone.ilike.%${clean(phone.slice(-9))}%`,
        last.length >= 2 && first.length >= 2 && `and(last_name.ilike.${clean(last)},first_name.ilike.${clean(first)})`].filter(Boolean).join(',')
      const { data } = await supabase.from('guests').select('id, first_name, last_name, email, phone').or(conds).is('anonymized_at', null).limit(3)
      setTwins(data ?? [])
    }, 400)
    return () => clearTimeout(t)
  }, [open, guestId, newGuest])

  // Recherche client
  useEffect(() => {
    if (!open || guestId || search.trim().length < 2) { setResults([]); return }
    const t = setTimeout(async () => {
      const q = search.trim().replace(/[%,()]/g, ' ')
      const { data } = await supabase.from('guests').select('id, first_name, last_name, email, phone')
        .or(`last_name.ilike.%${q}%,first_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`)
        .is('anonymized_at', null).order('last_name').limit(8)
      setResults(data ?? [])
    }, 250)
    return () => clearTimeout(t)
  }, [open, search, guestId])

  async function loadMoney(id: string) {
    const [b, p] = await Promise.all([
      supabase.from('v_reservation_balance').select('*').eq('reservation_id', id).maybeSingle(),
      supabase.from('payments').select('*, payment_methods(name)').eq('reservation_id', id).order('received_on'),
    ])
    const ch = await supabase.from('reservation_charges').select('id, label, nature, quantity, unit_price_ttc, vat_rate, invoiced_in').eq('reservation_id', id).order('created_at')
    setCharges((ch.data ?? []) as typeof charges)
    const inv = await supabase.from('invoices').select('id, number, kind, status, total_ttc').eq('reservation_id', id).order('created_at')
    setInvoices(inv.data ?? [])
    setBalance(b.data ?? null)
    setPayments((p.data ?? []) as typeof payments)
  }

  const room = useMemo(() => ref.data?.rooms.find((r) => r.id === roomId), [ref.data, roomId])

  // Tarif de la grille pour le séjour (suggestion, jamais appliquée sans clic)
  const [grid, setGrid] = useState<{ avg: number | null; missing: number; warnings: string[]; coef?: number } | null>(null)
  useEffect(() => {
    const typeId = room?.room_type_id ?? ref.data?.roomTypes[0]?.id
    if (!open || !ratePlanId || !typeId || nights <= 0) { setGrid(null); return }
    void (async () => {
      const { data } = await supabase.from('room_rates').select('stay_date, price_ttc, min_stay, closed, closed_to_arrival, closed_to_departure')
        .eq('rate_plan_id', ratePlanId).eq('room_type_id', typeId).gte('stay_date', arrival).lt('stay_date', departure)
      const rows = data ?? []
      const warnings: string[] = []
      const closed = rows.filter((r) => r.closed).map((r) => fmtDate(r.stay_date))
      if (closed.length) warnings.push(`Tarif fermé le ${closed.join(', ')}`)
      const first = rows.find((r) => r.stay_date === arrival)
      if (first?.closed_to_arrival) warnings.push("Arrivée fermée ce jour-là")
      const minStay = Math.max(0, ...rows.map((r) => r.min_stay ?? 0))
      if (minStay > nights) warnings.push(`Séjour minimum : ${minStay} nuits`)
      const dep = await supabase.from('room_rates').select('closed_to_departure').eq('rate_plan_id', ratePlanId).eq('room_type_id', typeId).eq('stay_date', departure).maybeSingle()
      if (dep.data?.closed_to_departure) warnings.push('Départ fermé ce jour-là')
      const priced = rows.filter((r) => r.price_ttc != null)
      // prix de la suite de référence × coefficient de la chambre choisie, arrondi à 5 €
      const coef = Number(room?.price_coefficient ?? 1)
      const avg = priced.length ? priced.reduce((t, r) => t + Number(r.price_ttc), 0) / priced.length : null
      setGrid({ avg: avg == null ? null : (coef === 1 ? Math.round(avg * 100) / 100 : Math.round((avg * coef) / 5) * 5), missing: nights - priced.length, warnings, coef })
    })()
  }, [open, ratePlanId, room?.room_type_id, room?.price_coefficient, ref.data, arrival, departure, nights])

  async function save(nextStatus?: Status) {
    setError(null)
    if (!establishment) { setError('Établissement introuvable'); return }
    if (nights <= 0) { setError('La date de départ doit être postérieure à la date d\'arrivée.'); return }
    if (!guestId && !newGuest.last_name.trim()) { setError('Choisissez un client existant ou saisissez au moins son nom.'); return }
    const typeId = room?.room_type_id ?? ref.data?.roomTypes[0]?.id
    if (!typeId) { setError('Aucun type de chambre paramétré.'); return }
    const st = nextStatus ?? status
    if (st === 'annulee' && !cancelReason.trim() && originalStatus !== 'annulee') {
      setError("Indiquez le motif d'annulation."); return
    }
    setBusy(true)
    const payload = {
      id: reservationId ?? '', expected_updated_at: version ?? '', establishment_id: establishment.id, guest_id: guestId ?? '', guest: newGuest,
      channel_id: channelId, status: st, arrival_date: arrival, departure_date: departure, adults, children,
      rate_plan_id: ratePlanId, stay_purpose: purpose, special_requests: requests, cancellation_policy: cancelPolicy,
      deposit_required: Number(deposit) || 0, option_expires_at: st === 'option' && optionUntil ? new Date(optionUntil).toISOString() : '',
      external_ref: externalRef, eta, etd, room_type_id: typeId, room_id: roomId, nightly_rate_ttc: Number(rate) || 0,
      ...(isNew && preset?.groupId ? { group_id: preset.groupId, occupant_name: preset.occupant ?? '' } : {}),
    }
    const { data, error: e } = await supabase.rpc('save_reservation', { p: payload })
    if (!e && st === 'annulee' && cancelReason.trim()) {
      await supabase.from('reservations').update({ cancel_reason: cancelReason.trim() }).eq('id', data as string)
    }
    setBusy(false)
    if (e) { setError(humanError(e)); return }
    onSaved(data as string)
  }

  async function duplicate() {
    if (!reservationId) return
    setBusy(true)
    const { data, error: e } = await supabase.rpc('duplicate_reservation', { p_id: reservationId })
    setBusy(false)
    if (e) setError(humanError(e)); else onSaved(data as string)
  }

  async function addPayment() {
    if (!reservationId || !establishment) return
    const amount = Number(pay.amount.replace(',', '.'))
    if (!pay.method || !amount) { setError('Choisissez un mode de règlement et un montant.'); return }
    setBusy(true)
    const { error: e } = await supabase.from('payments').insert({
      establishment_id: establishment.id, method_id: pay.method, amount, reservation_id: reservationId,
      reference: pay.reference || null,
    })
    setBusy(false)
    if (e) { setError(humanError(e)); return }
    setPay({ method: '', amount: '', reference: '' })
    await loadMoney(reservationId)
  }

  // Extras (dîner, boissons…) : repris sur la facture du séjour
  async function addExtra() {
    if (!reservationId) return
    const quantity = Number(extra.quantity.replace(',', '.')), price = Number(extra.price.replace(',', '.'))
    if (!extra.label.trim() || !(quantity > 0) || !(price > 0)) { setError("Indiquez le libellé, la quantité et le prix TTC de l'extra."); return }
    setBusy(true); setError(null)
    const { error: e } = await supabase.from('reservation_charges').insert({ reservation_id: reservationId, label: extra.label.trim(),
      nature: extra.nature as never, quantity, unit_price_ttc: price, vat_rate: Number(extra.vat) })
    setBusy(false)
    if (e) { setError(humanError(e)); return }
    setExtra({ ...extra, label: '', quantity: '1', price: '' })
    await loadMoney(reservationId)
  }
  async function removeExtra(id: string) {
    if (!reservationId || !confirm('Supprimer cet extra ?')) return
    const { error: e } = await supabase.from('reservation_charges').delete().eq('id', id)
    if (e) setError(humanError(e)); else await loadMoney(reservationId)
  }

  // Facture du séjour : brouillon créé ici, vérifié puis émis dans « Devis et factures »
  async function makeInvoice() {
    if (!reservationId) return
    setBusy(true); setError(null)
    const { error: e } = await supabase.rpc('create_invoice_from_reservation', { p_res: reservationId })
    setBusy(false)
    if (e) { setError(humanError(e)); return }
    await loadMoney(reservationId)
  }

  const today = todayISO()
  const footer = canWrite ? (
    <>
      {!isNew && <Button variant="ghost" onClick={() => void duplicate()} busy={busy}>Dupliquer</Button>}
      {!isNew && (originalStatus === 'confirmee' || originalStatus === 'option') && arrival <= today && (
        <Button variant="gold" onClick={() => void save('en_sejour')} busy={busy}>Enregistrer l'arrivée</Button>
      )}
      {!isNew && originalStatus === 'en_sejour' && (
        <Button variant="gold" onClick={() => void save('terminee')} busy={busy}>Enregistrer le départ</Button>
      )}
      <Button variant="secondary" onClick={onClose}>Fermer</Button>
      <Button onClick={() => void save()} busy={busy}>{isNew ? 'Créer la réservation' : 'Enregistrer'}</Button>
    </>
  ) : <Button variant="secondary" onClick={onClose}>Fermer</Button>

  return (
    <Modal open={open} onClose={onClose} wide footer={footer}
      title={isNew ? 'Nouvelle réservation' : `Réservation ${number ?? ''}`}>
      {loading || ref.loading ? <Loading /> : (
        <fieldset disabled={!canWrite} className="space-y-5">
          <ErrorBox message={error ?? ref.error} />

          {/* Client */}
          <section>
            <h3 className="mb-2 text-lg font-semibold">Client</h3>
            {guestId ? (
              <div className="flex items-center justify-between rounded-md border border-beige-200 bg-white px-3 py-2 text-sm">
                <span>{guestLabel}</span>
                {canWrite && <button type="button" className="text-xs text-or-dark underline" onClick={() => { setGuestId(null); setGuestLabel('') }}>Changer</button>}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="relative">
                  <input className="input" placeholder="Rechercher un client existant (nom, email, téléphone)…" value={search} onChange={(e) => setSearch(e.target.value)} />
                  {results.length > 0 && (
                    <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-md border border-beige-200 bg-white shadow-lg">
                      {results.map((g) => (
                        <li key={g.id}>
                          <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-casse"
                            onClick={() => { setGuestId(g.id); setGuestLabel(`${guestName(g)}${g.email ? ` · ${g.email}` : ''}`); setResults([]) }}>
                            <span className="font-medium">{guestName(g)}</span>
                            <span className="ml-2 text-nuit/50">{[g.email, g.phone].filter(Boolean).join(' · ')}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <p className="text-xs text-nuit/50">ou nouveau client :</p>
                {twins.length > 0 && (
                  <div className="rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
                    Ce client existe peut-être déjà :
                    {twins.map((g) => (
                      <button key={g.id} type="button" className="ml-2 underline" onClick={() => { setGuestId(g.id); setGuestLabel(`${guestName(g)}${g.email ? ` · ${g.email}` : ''}`); setTwins([]); setNewGuest({ ...emptyGuest }) }}>
                        utiliser la fiche de {guestName(g)}{g.email ? ` (${g.email})` : g.phone ? ` (${g.phone})` : ''}
                      </button>
                    ))}
                  </div>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Nom *"><input className="input" value={newGuest.last_name} onChange={(e) => setNewGuest({ ...newGuest, last_name: e.target.value })} /></Field>
                  <Field label="Prénom"><input className="input" value={newGuest.first_name} onChange={(e) => setNewGuest({ ...newGuest, first_name: e.target.value })} /></Field>
                  <Field label="Email"><input className="input" type="email" value={newGuest.email} onChange={(e) => setNewGuest({ ...newGuest, email: e.target.value })} /></Field>
                  <Field label="Téléphone"><input className="input" value={newGuest.phone} onChange={(e) => setNewGuest({ ...newGuest, phone: e.target.value })} /></Field>
                  <Field label="Adresse"><input className="input" value={newGuest.address_line} onChange={(e) => setNewGuest({ ...newGuest, address_line: e.target.value })} /></Field>
                  <div className="grid grid-cols-3 gap-2">
                    <Field label="CP"><input className="input" value={newGuest.postal_code} onChange={(e) => setNewGuest({ ...newGuest, postal_code: e.target.value })} /></Field>
                    <div className="col-span-2"><Field label="Ville"><input className="input" value={newGuest.city} onChange={(e) => setNewGuest({ ...newGuest, city: e.target.value })} /></Field></div>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Séjour */}
          <section>
            <h3 className="mb-2 text-lg font-semibold">Séjour</h3>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Arrivée"><input className="input" type="date" value={arrival} onChange={(e) => { setArrival(e.target.value); if (e.target.value >= departure) setDeparture(addDays(e.target.value, 1)) }} /></Field>
              <Field label="Départ"><input className="input" type="date" min={addDays(arrival, 1)} value={departure} onChange={(e) => setDeparture(e.target.value)} /></Field>
              <Field label="Adultes"><input className="input" type="number" min={0} max={room?.max_capacity ?? 10} value={adults} onChange={(e) => setAdults(Number(e.target.value))} /></Field>
              <Field label="Enfants"><input className="input" type="number" min={0} value={children} onChange={(e) => setChildren(Number(e.target.value))} /></Field>
            </div>
            <p className="mt-1 text-xs text-nuit/60">{nights} nuit{nights > 1 ? 's' : ''} · du {fmtDate(arrival)} au {fmtDate(departure)}</p>
            {room?.max_capacity && adults + children > room.max_capacity && (
              <p className="mt-1 text-xs text-amber-700">Attention : {adults + children} personnes pour une capacité de {room.max_capacity}.</p>
            )}

            <div className="mt-3">
              <span className="label">Chambre</span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {ref.data?.rooms.map((r) => {
                  const busyLabel = busyRooms.get(r.id)
                  const selected = r.id === roomId
                  return (
                    <button key={r.id} type="button" disabled={!!busyLabel && !selected}
                      onClick={() => setRoomId(selected ? '' : r.id)}
                      className={`rounded-md border px-3 py-2 text-left text-sm transition ${
                        selected ? 'border-or bg-or/15 ring-2 ring-or/40' : busyLabel ? 'cursor-not-allowed border-beige-200 bg-casse text-nuit/35' : 'border-beige-400 bg-white hover:border-or'}`}>
                      <div className="font-medium">{roomLabel(r)}</div>
                      <div className="text-xs text-nuit/55">{busyLabel ?? (r.surface_m2 ? `${Number(r.surface_m2)} m² · libre` : 'libre')}</div>
                    </button>
                  )
                })}
              </div>
              {!roomId && <p className="mt-1 text-xs text-nuit/50">Sans chambre attribuée, la réservation n'occupe aucune chambre du planning.</p>}
              {room?.bathroom_type === 'partagee' && <p className="mt-1 text-xs text-amber-700">Salle de bain partagée : {room.bathroom_notes}</p>}
            </div>
          </section>

          {/* Conditions */}
          <section className="grid gap-3 sm:grid-cols-3">
            <Field label="Statut">
              <select className="input" value={status} onChange={(e) => setStatus(e.target.value as Status)}>
                {(Object.keys(RESERVATION_STATUS) as Status[]).map((s) => <option key={s} value={s}>{RESERVATION_STATUS[s].label}</option>)}
              </select>
            </Field>
            <Field label="Canal">
              <select className="input" value={channelId} onChange={(e) => setChannelId(e.target.value)}>
                {ref.data?.channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="Motif du séjour">
              <select className="input" value={purpose} onChange={(e) => setPurpose(e.target.value)}>
                <option value="">—</option>
                {Object.entries(STAY_PURPOSE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Plan tarifaire">
              <select className="input" value={ratePlanId} onChange={(e) => setRatePlanId(e.target.value)}>
                <option value="">—</option>
                {ref.data?.ratePlans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Prix par nuit TTC (€)" hint={nights > 0 && rate ? `Hébergement : ${fmtEur(total)}` : undefined}>
              <input className="input" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value.replace(',', '.'))} />
              {grid && (
                <div className="mt-1 space-y-0.5 text-xs">
                  {grid.avg !== null
                    ? <div className="text-nuit/70">Grille : {fmtEur(grid.avg)} / nuit en moyenne{grid.coef && grid.coef !== 1 ? ` (coefficient de la chambre ${String(grid.coef).replace('.', ',')})` : ''}{grid.missing > 0 ? ` (${grid.missing} nuit(s) sans prix)` : ''}
                      {String(grid.avg) !== rate && <button type="button" className="ml-1 underline hover:text-or-dark" onClick={() => setRate(String(grid.avg))}>appliquer</button>}</div>
                    : <div className="text-nuit/50">Aucun prix dans la grille pour ces dates.</div>}
                  {grid.warnings.map((w) => <div key={w} className="text-amber-800">⚠ {w}</div>)}
                </div>
              )}
            </Field>
            <Field label="Acompte demandé (€)">
              <input className="input" inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value.replace(',', '.'))} />
            </Field>
            {status === 'option' && (
              <Field label="Option valable jusqu'au"><input className="input" type="datetime-local" value={optionUntil} onChange={(e) => setOptionUntil(e.target.value)} /></Field>
            )}
            <Field label="Arrivée prévue"><input className="input" type="time" value={eta} onChange={(e) => setEta(e.target.value)} /></Field>
            <Field label="Départ prévu"><input className="input" type="time" value={etd} onChange={(e) => setEtd(e.target.value)} /></Field>
            <Field label="Référence plateforme"><input className="input" value={externalRef} onChange={(e) => setExternalRef(e.target.value)} /></Field>
          </section>
          <section className="grid gap-3 sm:grid-cols-2">
            <Field label="Demandes particulières"><textarea className="input min-h-[70px]" value={requests} onChange={(e) => setRequests(e.target.value)} /></Field>
            <Field label="Conditions d'annulation"><textarea className="input min-h-[70px]" value={cancelPolicy} onChange={(e) => setCancelPolicy(e.target.value)} /></Field>
            {status === 'annulee' && originalStatus !== 'annulee' && (
              <Field label="Motif d'annulation *"><input className="input" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} /></Field>
            )}
          </section>
        </fieldset>
      )}

      {/* Règlements */}
      {!isNew && !loading && can('billing.read') && (
        <section className="mt-6 border-t border-beige-200 pt-4">
          <h3 className="mb-2 text-lg font-semibold">Règlements</h3>
          {balance && (
            <div className="mb-3 grid grid-cols-3 gap-2 text-sm">
              <div className="rounded-md bg-white p-2"><div className="label">Total séjour</div>{fmtEur(balance.total_ttc)}</div>
              <div className="rounded-md bg-white p-2"><div className="label">Encaissé</div>{fmtEur(balance.paid)}</div>
              <div className="rounded-md bg-white p-2"><div className="label">Solde</div>
                <span className={Number(balance.balance) > 0 ? 'text-amber-700' : 'text-emerald-700'}>{fmtEur(balance.balance)}</span>
                {Number(balance.deposit_missing) > 0 && <Badge className="ml-2 bg-amber-100 text-amber-800">acompte manquant {fmtEur(balance.deposit_missing)}</Badge>}
              </div>
            </div>
          )}
          <ul className="mb-3 divide-y divide-beige-200 text-sm">
            {payments.map((p) => (
              <li key={p.id} className="flex justify-between py-1.5">
                <span>{fmtDate(p.received_on)} · {p.payment_methods?.name}{p.reference ? ` · ${p.reference}` : ''}</span>
                <span className={p.amount < 0 ? 'text-rose-700' : ''}>{fmtEur(p.amount)}</span>
              </li>
            ))}
            {payments.length === 0 && <li className="py-1.5 text-nuit/50">Aucun règlement enregistré.</li>}
          </ul>
          {can('billing.write') && (
            <div className="grid gap-2 sm:grid-cols-4">
              <select className="input" value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
                <option value="">Mode de règlement…</option>
                {ref.data?.paymentMethods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <input className="input" placeholder="Montant (€)" inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} />
              <input className="input" placeholder="Référence (n° chèque…)" value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} />
              <Button variant="secondary" onClick={() => void addPayment()} busy={busy}>Ajouter</Button>
            </div>
          )}
          <div className="mt-4 rounded-md bg-white p-3 text-sm">
            <div className="mb-2 font-medium">Extras et taxe de séjour</div>
            {charges.length === 0 ? <p className="text-nuit/50">Aucun extra.</p> : (
              <ul className="divide-y divide-beige-200">
                {charges.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-2 py-1.5">
                    <span>{c.label}{c.nature !== 'taxe_sejour' && Number(c.quantity) !== 1 ? ` × ${Number(c.quantity)}` : ''}{c.invoiced_in && <span className="text-xs text-nuit/50"> · facturé</span>}</span>
                    <span className="flex items-center gap-2">{fmtEur(Math.round(Number(c.quantity) * Number(c.unit_price_ttc) * 100) / 100)}
                      {can('billing.write') && !c.invoiced_in && c.nature !== 'taxe_sejour' && <button type="button" className="text-xs text-rose-700 underline" onClick={() => void removeExtra(c.id)}>retirer</button>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {can('billing.write') && (
              <div className="mt-2 grid gap-2 sm:grid-cols-6">
                <input className="input sm:col-span-2" placeholder="Extra (dîner, champagne…)" value={extra.label} onChange={(e) => setExtra({ ...extra, label: e.target.value })} />
                <select className="input" value={extra.nature} onChange={(e) => setExtra({ ...extra, nature: e.target.value, vat: e.target.value === 'boissons' ? '20' : '10' })}>
                  <option value="restauration">Repas</option><option value="petit_dejeuner">Petit-déjeuner</option><option value="boissons">Boissons</option>
                  <option value="activite">Activité</option><option value="prestation">Prestation</option><option value="frais">Frais</option>
                </select>
                <input className="input" placeholder="Qté" inputMode="decimal" value={extra.quantity} onChange={(e) => setExtra({ ...extra, quantity: e.target.value })} />
                <input className="input" placeholder="PU TTC (€)" inputMode="decimal" value={extra.price} onChange={(e) => setExtra({ ...extra, price: e.target.value })} />
                <div className="flex gap-2">
                  <select className="input" title="TVA" value={extra.vat} onChange={(e) => setExtra({ ...extra, vat: e.target.value })}>
                    <option value="10">10 %</option><option value="20">20 %</option><option value="5.5">5,5 %</option><option value="0">0 %</option>
                  </select>
                  <Button variant="secondary" busy={busy} onClick={() => void addExtra()}>+</Button>
                </div>
              </div>
            )}
          </div>
          <div className="mt-4 rounded-md bg-white p-3 text-sm">
            <div className="mb-2 flex items-center justify-between"><span className="font-medium">Factures</span>
              {can('billing.write') && invoices.filter((i) => i.kind === 'facture').length <= invoices.filter((i) => i.kind === 'avoir').length && (
                <Button variant="secondary" busy={busy} onClick={() => void makeInvoice()}>Créer la facture du séjour</Button>
              )}
            </div>
            {invoices.length === 0 ? <p className="text-nuit/50">Aucune facture pour ce séjour.</p> : (
              <ul className="divide-y divide-beige-200">
                {invoices.map((i) => (
                  <li key={i.id} className="flex items-center justify-between py-1.5">
                    <span>{i.kind === 'avoir' ? 'Avoir' : 'Facture'} {i.number ?? '(brouillon)'} · {fmtEur(i.total_ttc)}</span>
                    <a className="text-xs text-or-dark underline" href={`/imprimer/facture/${i.id}`} target="_blank" rel="noreferrer">Voir / imprimer</a>
                  </li>
                ))}
              </ul>
            )}
            {invoices.some((i) => i.status === 'brouillon') && <p className="mt-1 text-xs text-nuit/55">Un brouillon se vérifie puis s'émet dans « Devis et factures » (numéro définitif).</p>}
          </div>
          <p className="mt-2 text-xs text-nuit/50">Carte bancaire : seule la référence de transaction du prestataire est enregistrée, jamais le numéro de carte.</p>
        </section>
      )}
    </Modal>
  )
}
