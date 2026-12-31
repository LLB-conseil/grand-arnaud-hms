import { useState } from 'react'
import { Plus, Search } from 'lucide-react'
import GdprActions from '../components/GdprActions'
import { supabase, type Tables } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { fmtDate, fmtEur } from '../lib/format'
import { RESERVATION_STATUS } from '../lib/labels'
import { guestName, stayAmount, stayRooms } from '../lib/refdata'
import { INVOICE_KIND, INVOICE_PAY_STATUS } from '../lib/events'
import { Badge, Button, Card, Empty, ErrorBox, Field, Loading, Modal, PageHeader } from '../components/ui'
import ReservationForm from '../components/ReservationForm'

type Guest = Tables<'guests'>
const blank = { first_name: '', last_name: '', email: '', phone: '', address_line: '', postal_code: '', city: '', country: '', language: 'fr', marketing_consent: false, processing_restricted: false }

export default function Guests() {
  const { can, establishment } = useAuth()
  const [q, setQ] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [edit, setEdit] = useState<{ open: boolean; guest?: Guest }>({ open: false })
  const [resId, setResId] = useState<string | null>(null)

  const list = useData(async () => {
    let query = supabase.from('guests').select('id, first_name, last_name, email, phone, city, created_at').is('anonymized_at', null).order('last_name').limit(200)
    const t = q.trim().replace(/[%,()]/g, ' ')
    if (t) query = query.or(`last_name.ilike.%${t}%,first_name.ilike.%${t}%,email.ilike.%${t}%,phone.ilike.%${t}%`)
    return must(await query)
  }, [q], ['guests'])

  const detail = useData(async () => {
    if (!selected) return null
    const [g, res, prefs, notes, inter, inv, pay] = await Promise.all([
      supabase.from('guests').select('*').eq('id', selected).single(),
      supabase.from('reservations').select('id, number, status, arrival_date, departure_date, nights, reservation_rooms(arrival_date, departure_date, nightly_rate_ttc, rooms(name, number))').eq('guest_id', selected).order('arrival_date', { ascending: false }),
      supabase.from('guest_preferences').select('*').eq('guest_id', selected).order('created_at'),
      can('guests.sensitive') ? supabase.from('guest_internal_notes').select('*').eq('guest_id', selected).order('created_at', { ascending: false }) : Promise.resolve({ data: [], error: null }),
      supabase.from('interactions').select('*').eq('guest_id', selected).order('occurred_at', { ascending: false }).limit(30),
      can('billing.read') ? supabase.from('v_invoice_status').select('invoice_id, number, kind, status, issue_date, total_ttc, remaining, payment_status, reservation_id')
        .eq('guest_id', selected).order('issue_date', { ascending: false }) : Promise.resolve({ data: [], error: null }),
      can('billing.read') ? supabase.from('payments').select('id, amount, received_on, payment_methods(name), reservations!inner(guest_id, number)').eq('reservations.guest_id', selected).order('received_on', { ascending: false }) : Promise.resolve({ data: [], error: null }),
    ])
    if (can('guests.sensitive')) void supabase.rpc('log_event', { p_action: 'VIEW_SENSITIVE', p_table: 'guests', p_record: selected })
    return { guest: must(g), reservations: must(res), prefs: must(prefs), notes: (notes.data ?? []) as Tables<'guest_internal_notes'>[], interactions: must(inter),
      invoices: (inv.data ?? []) as { invoice_id: string; number: string | null; kind: string; status: string; issue_date: string | null; total_ttc: number; remaining: number; payment_status: string }[],
      payments: (pay.data ?? []) as unknown as { id: string; amount: number; received_on: string; payment_methods: { name: string } | null; reservations: { number: string } | null }[] }
  }, [selected])

  const [pref, setPref] = useState({ category: 'chambre', value: '' })
  const [note, setNote] = useState('')
  const [inter, setInter] = useState({ kind: 'appel', subject: '' })
  const [err, setErr] = useState<string | null>(null)

  async function run(p: PromiseLike<{ error: unknown }>, reset: () => void) {
    setErr(null)
    const { error } = await p
    if (error) setErr(humanError(error)); else { reset(); void detail.reload() }
  }

  const x = detail.data
  const stays = x?.reservations.filter((r) => r.status === 'terminee') ?? []
  return (
    <>
      <PageHeader title="Clients" subtitle="Fiches clients, historique des séjours et des échanges"
        actions={can('guests.write') && <Button onClick={() => setEdit({ open: true })}><Plus size={16} /> Nouveau client</Button>} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div>
          <div className="relative mb-3">
            <Search size={15} className="absolute left-3 top-2.5 text-nuit/40" />
            <input className="input pl-9" placeholder="Rechercher : nom, email, téléphone" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <ErrorBox message={list.error} />
          {list.loading && !list.data ? <Loading /> : (
            <ul className="card divide-y divide-beige-200">
              {list.data?.map((g) => (
                <li key={g.id}>
                  <button onClick={() => setSelected(g.id)} className={`w-full px-4 py-2.5 text-left text-sm hover:bg-casse ${selected === g.id ? 'bg-or/10' : ''}`}>
                    <div className="font-medium">{guestName(g)}</div>
                    <div className="text-xs text-nuit/55">{[g.email, g.phone, g.city].filter(Boolean).join(' · ') || '—'}</div>
                  </button>
                </li>
              ))}
              {list.data?.length === 0 && <li><Empty>Aucun client trouvé.</Empty></li>}
            </ul>
          )}
        </div>

        <div className="space-y-4">
          {!selected && <div className="card p-6 text-sm text-nuit/55">Sélectionnez un client pour afficher sa fiche.</div>}
          {selected && detail.loading && !x && <Loading />}
          <ErrorBox message={detail.error ?? err} />
          {x && (
            <>
              <Card title={guestName(x.guest)} actions={can('guests.write') && <Button variant="secondary" onClick={() => setEdit({ open: true, guest: x.guest })}>Modifier</Button>}>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div><dt className="label">Email</dt><dd>{x.guest.email ?? '—'}</dd></div>
                  <div><dt className="label">Téléphone</dt><dd>{x.guest.phone ?? '—'}</dd></div>
                  <div className="col-span-2"><dt className="label">Adresse</dt><dd>{[x.guest.address_line, x.guest.postal_code, x.guest.city, x.guest.country].filter(Boolean).join(', ') || '—'}</dd></div>
                  <div><dt className="label">Séjours effectués</dt><dd>{stays.length} · {stays.reduce((s, r) => s + (r.nights ?? 0), 0)} nuits</dd></div>
                  <div><dt className="label">Accord marketing</dt><dd>{x.guest.marketing_consent ? 'Oui' : 'Non'}{x.guest.processing_restricted && <span className="ml-2 text-amber-700">· traitement limité (RGPD)</span>}</dd></div>
                </dl>
              </Card>

              <Card title="Réservations">
                {x.reservations.length === 0 ? <Empty>Aucune réservation.</Empty> : (
                  <ul className="divide-y divide-beige-200 text-sm">
                    {x.reservations.map((r) => (
                      <li key={r.id}>
                        <button className="flex w-full justify-between py-2 text-left hover:text-or-dark" onClick={() => setResId(r.id)}>
                          <span>{r.number} · {fmtDate(r.arrival_date)} → {fmtDate(r.departure_date)} · {stayRooms(r.reservation_rooms) || '—'}
                            <span className="text-nuit/50"> · {fmtEur(stayAmount(r.reservation_rooms))}</span></span>
                          <Badge className={RESERVATION_STATUS[r.status].badge}>{RESERVATION_STATUS[r.status].label}</Badge>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              {can('billing.read') && (
                <Card title="Factures et paiements">
                  {x.invoices.length === 0 && x.payments.length === 0 ? <Empty>Aucune facture ni paiement.</Empty> : (
                    <div className="space-y-3 text-sm">
                      <ul className="divide-y divide-beige-200">
                        {x.invoices.map((i) => { const st = INVOICE_PAY_STATUS[i.payment_status]; return (
                          <li key={i.invoice_id} className="flex items-center justify-between gap-2 py-1.5">
                            <a className="underline" href={`/imprimer/facture/${i.invoice_id}`} target="_blank" rel="noreferrer">{INVOICE_KIND[i.kind as keyof typeof INVOICE_KIND]} {i.number ?? '(brouillon)'}</a>
                            <span className="text-nuit/60">{fmtDate(i.issue_date)} · {fmtEur(i.total_ttc)}</span>
                            {st && <Badge className={st[1]}>{st[0]}</Badge>}
                          </li>) })}
                      </ul>
                      {x.payments.length > 0 && <div><div className="mb-1 text-xs font-semibold uppercase tracking-wide text-nuit/55">Paiements reçus</div>
                        <ul className="space-y-0.5">{x.payments.map((p) => <li key={p.id}>{fmtDate(p.received_on)} · {fmtEur(p.amount)} · {p.payment_methods?.name ?? ''} <span className="text-nuit/50">({p.reservations?.number})</span></li>)}</ul></div>}
                    </div>
                  )}
                </Card>
              )}

              <Card title="Préférences et demandes">
                <ul className="mb-3 flex flex-wrap gap-2 text-sm">
                  {x.prefs.map((p) => <li key={p.id}><Badge className="bg-beige-200 text-nuit">{p.category} : {p.value}</Badge></li>)}
                  {x.prefs.length === 0 && <li className="text-nuit/50">Aucune préférence enregistrée.</li>}
                </ul>
                {can('guests.write') && (
                  <div className="flex gap-2">
                    <select className="input w-40" value={pref.category} onChange={(e) => setPref({ ...pref, category: e.target.value })}>
                      {['chambre', 'literie', 'alimentation', 'accueil', 'autre'].map((c) => <option key={c}>{c}</option>)}
                    </select>
                    <input className="input" placeholder="Ex. oreiller ferme, sans gluten…" value={pref.value} onChange={(e) => setPref({ ...pref, value: e.target.value })} />
                    <Button variant="secondary" disabled={!pref.value.trim()}
                      onClick={() => void run(supabase.from('guest_preferences').insert({ guest_id: selected!, category: pref.category, value: pref.value.trim() }), () => setPref({ ...pref, value: '' }))}>Ajouter</Button>
                  </div>
                )}
              </Card>

              <Card title="Historique des échanges">
                {can('guests.write') && (
                  <div className="mb-3 flex gap-2">
                    <select className="input w-36" value={inter.kind} onChange={(e) => setInter({ ...inter, kind: e.target.value })}>
                      {['appel', 'email', 'sms', 'rendez_vous', 'note'].map((k) => <option key={k} value={k}>{k.replace('_', ' ')}</option>)}
                    </select>
                    <input className="input" placeholder="Résumé de l'échange" value={inter.subject} onChange={(e) => setInter({ ...inter, subject: e.target.value })} />
                    <Button variant="secondary" disabled={!inter.subject.trim() || !establishment}
                      onClick={() => void run(supabase.from('interactions').insert({ establishment_id: establishment!.id, guest_id: selected!, kind: inter.kind, subject: inter.subject.trim() }), () => setInter({ ...inter, subject: '' }))}>Ajouter</Button>
                  </div>
                )}
                <ul className="space-y-1.5 text-sm">
                  {x.interactions.map((i) => <li key={i.id}><span className="text-nuit/50">{fmtDate(i.occurred_at)} · {i.kind}</span> — {i.subject}</li>)}
                  {x.interactions.length === 0 && <li className="text-nuit/50">Aucun échange enregistré.</li>}
                </ul>
              </Card>

              {can('guests.sensitive') && (
                <Card title="Commentaires internes">
                  <p className="mb-2 text-xs text-nuit/55">Visibles uniquement par les profils autorisés. Limitez-vous aux informations strictement utiles au séjour (RGPD).</p>
                  <div className="mb-3 flex gap-2">
                    <input className="input" maxLength={1000} placeholder="Ajouter un commentaire" value={note} onChange={(e) => setNote(e.target.value)} />
                    <Button variant="secondary" disabled={!note.trim()}
                      onClick={() => void run(supabase.from('guest_internal_notes').insert({ guest_id: selected!, note: note.trim() }), () => setNote(''))}>Ajouter</Button>
                  </div>
                  <ul className="space-y-1.5 text-sm">
                    {x.notes.map((n) => <li key={n.id}><span className="text-nuit/50">{fmtDate(n.created_at)}</span> — {n.note}</li>)}
                  </ul>
                </Card>
              )}
            </>
          )}
        </div>
      </div>

      <GuestEditor open={edit.open} guest={edit.guest} establishmentId={establishment?.id}
        onClose={() => setEdit({ open: false })}
        onSaved={(id) => { setEdit({ open: false }); setSelected(id); void list.reload(); void detail.reload() }} />
      <ReservationForm open={!!resId} reservationId={resId} onClose={() => setResId(null)} onSaved={() => { setResId(null); void detail.reload() }} />
    </>
  )
}

function GuestEditor({ open, guest, establishmentId, onClose, onSaved }:
  { open: boolean; guest?: Guest; establishmentId?: string; onClose: () => void; onSaved: (id: string) => void }) {
  const [f, setF] = useState(blank)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastOpen, setLastOpen] = useState(false)
  if (open !== lastOpen) {
    setLastOpen(open)
    if (open) {
      setError(null)
      setF(guest ? {
        first_name: guest.first_name ?? '', last_name: guest.last_name, email: guest.email ?? '', phone: guest.phone ?? '',
        address_line: guest.address_line ?? '', postal_code: guest.postal_code ?? '', city: guest.city ?? '', country: guest.country ?? '',
        language: guest.language ?? 'fr', marketing_consent: guest.marketing_consent, processing_restricted: !!guest.processing_restricted,
      } : blank)
    }
  }
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })

  async function save() {
    if (!f.last_name.trim()) { setError('Le nom est obligatoire.'); return }
    if (!establishmentId) return
    setBusy(true); setError(null)
    const row = {
      ...f, first_name: f.first_name || null, email: f.email || null, phone: f.phone || null, address_line: f.address_line || null,
      postal_code: f.postal_code || null, city: f.city || null, country: f.country || null,
      marketing_consent_at: f.marketing_consent && !guest?.marketing_consent ? new Date().toISOString() : guest?.marketing_consent_at ?? null,
    }
    const res = guest
      ? await supabase.from('guests').update(row).eq('id', guest.id).select('id').single()
      : await supabase.from('guests').insert({ ...row, establishment_id: establishmentId }).select('id').single()
    setBusy(false)
    if (res.error) setError(humanError(res.error)); else onSaved(res.data.id)
  }

  return (
    <Modal open={open} onClose={onClose} title={guest ? 'Modifier le client' : 'Nouveau client'}
      footer={<>{guest && <GdprActions kind="guest" id={guest.id} name={`${guest.first_name ?? ''} ${guest.last_name}`.trim()} anonymized={!!guest.anonymized_at}
          onError={setError} onDone={() => onSaved(guest.id)} />}
        <Button variant="secondary" onClick={onClose}>Annuler</Button><Button onClick={() => void save()} busy={busy}>Enregistrer</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <ErrorBox message={error} />
        <Field label="Nom *"><input className="input" value={f.last_name} onChange={set('last_name')} /></Field>
        <Field label="Prénom"><input className="input" value={f.first_name} onChange={set('first_name')} /></Field>
        <Field label="Email"><input className="input" type="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="Téléphone"><input className="input" value={f.phone} onChange={set('phone')} /></Field>
        <div className="sm:col-span-2"><Field label="Adresse"><input className="input" value={f.address_line} onChange={set('address_line')} /></Field></div>
        <Field label="Code postal"><input className="input" value={f.postal_code} onChange={set('postal_code')} /></Field>
        <Field label="Ville"><input className="input" value={f.city} onChange={set('city')} /></Field>
        <Field label="Pays"><input className="input" value={f.country} onChange={set('country')} /></Field>
        <Field label="Langue"><input className="input" value={f.language} onChange={set('language')} /></Field>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" checked={f.marketing_consent} onChange={(e) => setF({ ...f, marketing_consent: e.target.checked })} />
          Le client accepte de recevoir des communications commerciales
        </label>
        <label className="flex items-center gap-2 text-sm sm:col-span-2" title="RGPD : le client a demandé que ses données ne servent plus qu'à son séjour (aucun envoi commercial, pas de profilage).">
          <input type="checkbox" checked={f.processing_restricted} onChange={(e) => setF({ ...f, processing_restricted: e.target.checked, marketing_consent: e.target.checked ? false : f.marketing_consent })} /> Traitement limité à la demande du client (RGPD)
        </label>
      </div>
    </Modal>
  )
}
