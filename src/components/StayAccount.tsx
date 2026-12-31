import { useCallback, useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { supabase, type Tables, type Views } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { fmtDate, fmtEur } from '../lib/format'
import { guestName, stayRooms, type StayRoom } from '../lib/refdata'
import { Badge, Button, ErrorBox, Field, Loading } from './ui'

interface Folio { id: string; position: number; name: string; guest_id: string | null; company_id: string | null; payer: string | null }
interface Line { t: 'nuit' | 'extra'; id: string; date: string; label: string; nature?: string; quantity?: number; total: number; folio_id: string | null; invoiced_in: string | null; from?: string | null }
interface Pay { t: 'reglement'; id: string; date: string; method: string | null; reference: string | null; total: number; folio_id: string | null; linked: boolean }
interface Inv { id: string; number: string | null; kind: string; status: string; total: number; folio_id: string | null; alive: boolean }
interface Account { folios: Folio[]; lines: Line[]; payments: Pay[]; invoices: Inv[] }

const key = (l: Line | Pay) => `${l.t}:${l.id}:${l.date}`
const sum = (l: { total: number }[]) => Math.round(l.reduce((s, x) => s + Number(x.total), 0) * 100) / 100
const num = (s: string) => Number(s.replace(',', '.'))
const emptyNote = { id: null as string | null, name: '', kind: 'societe', company: '', siret: '', first: '', last: '', email: '' }

// Compte du séjour : une ou plusieurs notes, chacune avec son payeur, ses règlements et sa facture
export default function StayAccount({ reservationId, client, methods }: { reservationId: string; client: string; methods: Tables<'payment_methods'>[] }) {
  const { establishment, can } = useAuth()
  const write = can('billing.write')
  const [acc, setAcc] = useState<Account | null>(null)
  const [balance, setBalance] = useState<Views<'v_reservation_balance'> | null>(null)
  const [tab, setTab] = useState<string | null>(null)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<typeof emptyNote | null>(null)
  const [companies, setCompanies] = useState<string[]>([])
  const [transfer, setTransfer] = useState(false)
  const [pay, setPay] = useState({ method: '', amount: '', reference: '' })
  const [extra, setExtra] = useState({ label: '', nature: 'restauration', quantity: '1', price: '', vat: '10' })

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      supabase.rpc('reservation_account', { p_res: reservationId }),
      supabase.from('v_reservation_balance').select('*').eq('reservation_id', reservationId).maybeSingle(),
    ])
    if (a.error) { setError(humanError(a.error)); return }
    setAcc(a.data as unknown as Account); setBalance(b.data ?? null); setSel(new Set())
  }, [reservationId])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    if (!note || note.kind !== 'societe' || note.company.trim().length < 2) { setCompanies([]); return }
    const t = setTimeout(async () => {
      const { data } = await supabase.from('companies').select('name').ilike('name', `%${note.company.trim().replace(/[%,()]/g, ' ')}%`).order('name').limit(6)
      setCompanies((data ?? []).map((c) => c.name))
    }, 250)
    return () => clearTimeout(t)
  }, [note])

  async function run(fn: () => PromiseLike<{ data?: unknown; error: unknown }>, after?: (data: unknown) => void) {
    setBusy(true); setError(null)
    const { data, error: e } = await fn()
    if (e) setError(humanError(e)); else { after?.(data); await load() }
    setBusy(false)
  }

  if (!acc) return error ? <ErrorBox message={error} /> : <Loading />
  const folio = acc.folios.find((f) => f.id === tab) ?? null
  const fid = folio?.id ?? null
  const of = <T extends { folio_id: string | null }>(l: T[], f: string | null) => l.filter((x) => x.folio_id === f)
  const lines = of(acc.lines, fid), pays = of(acc.payments, fid), invoices = of(acc.invoices, fid)
  const total = sum(lines), paid = sum(pays), toInvoice = lines.filter((l) => !l.invoiced_in)
  const chosen = [...lines, ...pays].filter((l) => sel.has(key(l)))
  const extras = chosen.filter((l): l is Line => l.t === 'extra')
  const free = (l: Line | Pay) => (l.t === 'reglement' ? !l.linked : !l.invoiced_in)
  const toggle = (l: Line | Pay) => setSel((s) => { const n = new Set(s); if (!n.delete(key(l))) n.add(key(l)); return n })
  const payload = () => chosen.map((l) => ({ t: l.t, id: l.id, date: l.date }))
  const go = (id: string | null) => { setTab(id); setSel(new Set()); setTransfer(false) }
  const several = acc.folios.length > 0
  const locked = !!folio && invoices.some((i) => i.alive && i.kind === 'facture')

  function addPayment() {
    if (!establishment) return
    const amount = num(pay.amount)
    if (!pay.method || !amount) { setError('Choisissez un mode de règlement et un montant.'); return }
    void run(() => supabase.from('payments').insert({ establishment_id: establishment.id, method_id: pay.method, amount, reservation_id: reservationId, folio_id: fid, reference: pay.reference || null }),
      () => setPay({ method: '', amount: '', reference: '' }))
  }
  function addExtra() {
    const quantity = num(extra.quantity), price = num(extra.price)
    if (!extra.label.trim() || !(quantity > 0) || !(price > 0)) { setError("Indiquez le libellé, la quantité et le prix TTC de l'extra."); return }
    void run(() => supabase.from('reservation_charges').insert({ reservation_id: reservationId, folio_id: fid, label: extra.label.trim(), nature: extra.nature as never, quantity, unit_price_ttc: price, vat_rate: Number(extra.vat) }),
      () => setExtra({ ...extra, label: '', quantity: '1', price: '' }))
  }
  function saveNote() {
    if (!note) return
    const name = note.name.trim() || (note.kind === 'societe' ? note.company : note.kind === 'personne' ? [note.first, note.last].filter(Boolean).join(' ') : 'Extras')
    void run(() => supabase.rpc('save_folio', { p_res: reservationId, p_id: note.id as never, p_name: name,
      p_payer: note.kind === 'societe' ? { kind: 'societe', name: note.company, siret: note.siret, email: note.email } : note.kind === 'personne' ? { kind: 'personne', first_name: note.first, last_name: note.last, email: note.email } : { kind: 'client' } }),
      (id) => { setNote(null); go(id as string) })
  }

  const row = (l: Line | Pay, text: React.ReactNode, right?: React.ReactNode) => (
    <li key={key(l)} className="flex items-center gap-2 py-1.5">
      {write && <input type="checkbox" className="h-4 w-4 shrink-0" aria-label={`Choisir ${l.t === 'reglement' ? 'le règlement' : l.label} du ${fmtDate(l.date)}`} disabled={!free(l)} checked={sel.has(key(l))} onChange={() => toggle(l)} />}
      <span className="min-w-0 flex-1"><span className="text-nuit/50">{fmtDate(l.date)}</span> {text}</span>
      {right}
      <span className={`shrink-0 tabular-nums ${Number(l.total) < 0 ? 'text-rose-700' : ''}`}>{fmtEur(l.total)}</span>
    </li>
  )

  return (
    <section className="mt-6 space-y-3 border-t border-beige-200 pt-4">
      <h3 className="text-lg font-semibold">Compte du séjour</h3>
      {balance && (
        <div className="grid grid-cols-3 gap-2 text-sm">
          <div className="rounded-md bg-white p-2"><div className="label">Total séjour</div>{fmtEur(balance.total_ttc)}</div>
          <div className="rounded-md bg-white p-2"><div className="label">Encaissé</div>{fmtEur(balance.paid)}</div>
          <div className="rounded-md bg-white p-2"><div className="label">Solde</div>
            <span className={Number(balance.balance) > 0 ? 'text-amber-700' : 'text-emerald-700'}>{fmtEur(balance.balance)}</span>
            {Number(balance.deposit_missing) > 0 && <Badge className="ml-2 bg-amber-100 text-amber-800">acompte manquant {fmtEur(balance.deposit_missing)}</Badge>}
          </div>
        </div>
      )}

      <div role="tablist" aria-label="Notes du séjour" className="flex flex-wrap gap-2 text-sm">
        {[null, ...acc.folios].map((f) => (
          <button key={f?.id ?? 'p'} type="button" role="tab" aria-selected={(f?.id ?? null) === fid} onClick={() => go(f?.id ?? null)}
            className={`rounded-md border px-3 py-1.5 text-left ${(f?.id ?? null) === fid ? 'border-or bg-or/15 ring-2 ring-or/40' : 'border-beige-400 bg-white hover:border-or'}`}>
            <span className="font-medium">{f ? f.name : several ? 'Note principale' : 'Note du séjour'}</span>
            <span className="block text-xs text-nuit/60">{f && f.name === f.payer ? '' : `${f?.payer ?? client} · `}{fmtEur(sum(of(acc.lines, f?.id ?? null)))}</span>
          </button>
        ))}
        {write && acc.folios.length < 8 && <Button type="button" variant="ghost" onClick={() => setNote({ ...emptyNote })}><Plus size={14} /> Nouvelle note</Button>}
      </div>
      <ErrorBox message={error} />

      {note && (
        <div className="space-y-3 rounded-md border border-or bg-white p-3 text-sm" role="group" aria-label="Note">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Qui règle cette note ?">
              <select className="input" value={note.kind} onChange={(e) => setNote({ ...note, kind: e.target.value })}>
                <option value="societe">Une société</option><option value="personne">Une autre personne</option><option value="client">Le client du séjour</option>
              </select>
            </Field>
            {note.kind === 'societe' && <>
              <Field label="Société *"><input className="input" list="societes" value={note.company} onChange={(e) => setNote({ ...note, company: e.target.value })} /></Field>
              <datalist id="societes">{companies.map((c) => <option key={c} value={c} />)}</datalist>
              <Field label="SIRET (nouvelle société)"><input className="input" value={note.siret} onChange={(e) => setNote({ ...note, siret: e.target.value })} /></Field>
            </>}
            {note.kind === 'personne' && <>
              <Field label="Nom *"><input className="input" value={note.last} onChange={(e) => setNote({ ...note, last: e.target.value })} /></Field>
              <Field label="Prénom"><input className="input" value={note.first} onChange={(e) => setNote({ ...note, first: e.target.value })} /></Field>
            </>}
            {note.kind !== 'client' && <Field label="E-mail de facturation"><input className="input" type="email" value={note.email} onChange={(e) => setNote({ ...note, email: e.target.value })} /></Field>}
            <Field label="Nom de la note" hint="Facultatif"><input className="input" value={note.name} placeholder={note.kind === 'client' ? 'Extras' : ''} onChange={(e) => setNote({ ...note, name: e.target.value })} /></Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setNote(null)}>Fermer</Button>
            <Button type="button" busy={busy} onClick={saveNote}>{note.id ? 'Enregistrer la note' : 'Créer la note'}</Button>
          </div>
        </div>
      )}

      <div className="rounded-md bg-white p-3 text-sm">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium">{folio && folio.name !== folio.payer ? `Frais – réglés par ${folio.payer ?? client}` : 'Frais'}</span>
          <span className="flex gap-3 text-xs">
            {write && toInvoice.length > 1 && <button type="button" className="underline" onClick={() => setSel(toInvoice.every((l) => sel.has(key(l))) ? new Set() : new Set(toInvoice.map(key)))}>{toInvoice.every((l) => sel.has(key(l))) ? 'tout enlever' : 'tout choisir'}</button>}
            {write && folio && !locked && <button type="button" className="underline" onClick={() => setNote({ ...emptyNote, id: folio.id, name: folio.name, kind: folio.company_id ? 'societe' : folio.guest_id ? 'personne' : 'client', company: folio.company_id ? folio.payer ?? '' : '', last: folio.guest_id ? folio.payer ?? '' : '' })}>modifier</button>}
            {write && folio && lines.length + pays.length + invoices.length === 0 && <button type="button" className="text-rose-700 underline" onClick={() => void run(() => supabase.rpc('delete_folio', { p_id: folio.id }), () => go(null))}>supprimer la note</button>}
          </span>
        </div>
        {lines.length === 0 ? <p className="py-1 text-nuit/50">{folio ? 'Note vide : choisissez des lignes sur une autre note, puis déplacez-les ici.' : 'Aucun frais sur cette note.'}</p> : (
          <ul className="divide-y divide-beige-200">
            {lines.map((l) => row(l,
              <>{l.label}{l.t === 'extra' && l.nature !== 'taxe_sejour' && Number(l.quantity) !== 1 ? ` × ${Number(l.quantity)}` : ''}
                {(l.from || l.invoiced_in) && <span className="text-xs text-nuit/50">{l.from ? ` · transféré de ${l.from}` : ''}{l.invoiced_in ? ' · facturé' : ''}</span>}</>,
              write && l.t === 'extra' && !l.invoiced_in && l.nature !== 'taxe_sejour'
                ? <button type="button" className="text-xs text-rose-700 underline" onClick={() => confirm('Supprimer cet extra ?') && void run(() => supabase.from('reservation_charges').delete().eq('id', l.id))}>retirer</button> : undefined))}
          </ul>
        )}
        {write && (
          <div className="mt-2 grid gap-2 sm:grid-cols-6">
            <input className="input sm:col-span-2" placeholder="Extra (dîner, champagne…)" value={extra.label} onChange={(e) => setExtra({ ...extra, label: e.target.value })} />
            <select className="input" aria-label="Type d'extra" value={extra.nature} onChange={(e) => setExtra({ ...extra, nature: e.target.value, vat: e.target.value === 'boissons' ? '20' : '10' })}>
              <option value="restauration">Repas</option><option value="petit_dejeuner">Petit-déjeuner</option><option value="boissons">Boissons</option>
              <option value="activite">Activité</option><option value="prestation">Prestation</option><option value="frais">Frais</option>
            </select>
            <input className="input" placeholder="Qté" inputMode="decimal" value={extra.quantity} onChange={(e) => setExtra({ ...extra, quantity: e.target.value })} />
            <input className="input" placeholder="PU TTC (€)" inputMode="decimal" value={extra.price} onChange={(e) => setExtra({ ...extra, price: e.target.value })} />
            <div className="flex gap-2">
              <select className="input" title="TVA" value={extra.vat} onChange={(e) => setExtra({ ...extra, vat: e.target.value })}>
                <option value="10">10 %</option><option value="20">20 %</option><option value="5.5">5,5 %</option><option value="0">0 %</option>
              </select>
              <Button type="button" variant="secondary" busy={busy} aria-label="Ajouter l'extra" onClick={addExtra}>+</Button>
            </div>
          </div>
        )}
      </div>

      <div className="rounded-md bg-white p-3 text-sm">
        <div className="mb-1 font-medium">Règlements</div>
        {pays.length === 0 ? <p className="py-1 text-nuit/50">Aucun règlement enregistré{several ? ' sur cette note' : ''}.</p>
          : <ul className="divide-y divide-beige-200">{pays.map((p) => row(p, <>{p.method}{p.reference ? ` · ${p.reference}` : ''}</>))}</ul>}
        {write && (
          <div className="mt-2 grid gap-2 sm:grid-cols-4">
            <select className="input" aria-label="Mode de règlement" value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
              <option value="">Mode de règlement…</option>
              {methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            <input className="input" placeholder="Montant (€)" inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} />
            <input className="input" placeholder="Référence (n° chèque…)" value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} />
            <Button type="button" variant="secondary" onClick={addPayment} busy={busy}>Ajouter</Button>
          </div>
        )}
        {several && <p className="mt-2 border-t border-beige-200 pt-2 text-right">Reste à payer sur cette note : <strong className={total - paid > 0.009 ? 'text-amber-700' : 'text-emerald-700'}>{fmtEur(Math.round((total - paid) * 100) / 100)}</strong></p>}
      </div>

      {chosen.length > 0 && (
        <div className="sticky bottom-0 z-10 space-y-2 rounded-md border border-or bg-ivoire p-3 text-sm shadow-lg" role="group" aria-label="Lignes choisies">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-auto font-medium">{chosen.length} ligne{chosen.length > 1 ? 's' : ''} · {fmtEur(sum(chosen))}</span>
            {[null, ...acc.folios].filter((f) => (f?.id ?? null) !== fid).map((f) => (
              <Button key={f?.id ?? 'p'} type="button" variant="secondary" busy={busy}
                onClick={() => void run(() => supabase.rpc('move_account_lines', { p_res: reservationId, p_lines: payload(), p_folio: (f?.id ?? null) as never }))}>→ {f ? f.name : 'Note principale'}</Button>
            ))}
            {!several && <Button type="button" variant="secondary" onClick={() => setNote({ ...emptyNote })}>Mettre sur une autre note…</Button>}
            {chosen.length === 1 && extras.length === 1 && extras[0].nature !== 'taxe_sejour' && (
              <select className="input !w-auto" aria-label="Partager l'extra" value="" onChange={(e) => void run(() => supabase.rpc('split_charge', { p_id: extras[0].id, p_parts: Number(e.target.value) }))}>
                <option value="">Partager en…</option>{[2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n} parts</option>)}
              </select>
            )}
            {extras.length === chosen.length && extras.every((l) => l.nature !== 'taxe_sejour') && <Button type="button" variant="secondary" onClick={() => setTransfer(!transfer)}>Vers un autre client…</Button>}
          </div>
          {transfer && extras.length === chosen.length && <OtherStay self={reservationId} busy={busy}
            onPick={(id, who) => confirm(`Transférer ${fmtEur(sum(chosen))} sur le séjour de ${who} ?`) && void run(() => supabase.rpc('move_account_lines', { p_res: reservationId, p_lines: payload(), p_folio: null as never, p_target: id }), () => setTransfer(false))} />}
        </div>
      )}

      <div className="rounded-md bg-white p-3 text-sm">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2"><span className="font-medium">Factures</span>
          {write && toInvoice.length > 0 && (
            <Button type="button" variant="secondary" busy={busy} onClick={() => void run(() => supabase.rpc('create_invoice_from_reservation', { p_res: reservationId, p_folio: (fid ?? undefined) }))}>
              {several ? 'Facturer cette note' : 'Créer la facture du séjour'} · {fmtEur(sum(toInvoice))}
            </Button>
          )}
        </div>
        {invoices.length === 0 ? <p className="py-1 text-nuit/50">Aucune facture{several ? ' pour cette note' : ' pour ce séjour'}.</p> : (
          <ul className="divide-y divide-beige-200">
            {invoices.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span>{i.kind === 'avoir' ? 'Avoir' : 'Facture'} {i.number ?? '(brouillon)'} · {fmtEur(i.total)}{i.kind === 'facture' && !i.alive && <span className="text-xs text-nuit/50"> · annulée par un avoir</span>}</span>
                <span className="flex gap-3 text-xs">
                  {write && i.status === 'brouillon' && i.kind === 'facture' && <button type="button" className="text-rose-700 underline" onClick={() => confirm('Annuler ce brouillon ? Les frais redeviennent modifiables.') && void run(() => supabase.rpc('discard_draft_invoice', { p_invoice: i.id }))}>annuler le brouillon</button>}
                  <a className="text-or-dark underline" href={`/imprimer/facture/${i.id}`} target="_blank" rel="noreferrer">Voir / imprimer</a>
                </span>
              </li>
            ))}
          </ul>
        )}
        {invoices.some((i) => i.status === 'brouillon') && <p className="mt-1 text-xs text-nuit/55">Un brouillon se vérifie puis s'émet dans « Factures » (numéro définitif).</p>}
      </div>
      <p className="text-xs text-nuit/50">Carte bancaire : seule la référence de transaction du prestataire est enregistrée, jamais le numéro de carte.</p>
    </section>
  )
}

// Choix du séjour qui reçoit les extras : les clients présents d'abord, sinon recherche par nom ou numéro
function OtherStay({ self, busy, onPick }: { self: string; busy: boolean; onPick: (id: string, who: string) => void }) {
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<{ id: string; number: string; arrival_date: string; departure_date: string; guests: { first_name: string | null; last_name: string } | null; reservation_rooms: StayRoom[] }[] | null>(null)
  useEffect(() => {
    const t = setTimeout(async () => {
      const term = q.trim().replace(/[%,()]/g, ' ')
      let r = supabase.from('reservations').select('id, number, arrival_date, departure_date, guests!inner(first_name, last_name), reservation_rooms(arrival_date, departure_date, rooms(name, number))').neq('id', self).order('arrival_date', { ascending: false }).limit(12)
      if (!term) r = r.eq('status', 'en_sejour')
      else {
        r = r.in('status', ['option', 'confirmee', 'en_sejour'])
        r = /^RES-/i.test(term) ? r.ilike('number', `%${term}%`) : r.or(`last_name.ilike.%${term}%,first_name.ilike.%${term}%`, { referencedTable: 'guests' })
      }
      const { data } = await r
      setRows((data ?? []) as never)
    }, 250)
    return () => clearTimeout(t)
  }, [q, self])
  return (
    <div className="space-y-2 rounded-md bg-white p-2">
      <input className="input" autoFocus placeholder="Nom du client ou n° de réservation…" value={q} onChange={(e) => setQ(e.target.value)} />
      {rows && rows.length === 0 && <p className="px-1 text-nuit/50">{q.trim() ? 'Aucun séjour trouvé.' : 'Aucun autre client présent : cherchez par nom.'}</p>}
      <ul className="max-h-40 divide-y divide-beige-200 overflow-y-auto">
        {rows?.map((r) => (
          <li key={r.id}><button type="button" disabled={busy} className="w-full px-1 py-1.5 text-left hover:bg-casse" onClick={() => onPick(r.id, guestName(r.guests))}>
            <span className="font-medium">{guestName(r.guests)}</span><span className="text-nuit/55"> · {[stayRooms(r.reservation_rooms), `${fmtDate(r.arrival_date)} → ${fmtDate(r.departure_date)}`].filter(Boolean).join(' · ')}</span>
          </button></li>
        ))}
      </ul>
    </div>
  )
}
