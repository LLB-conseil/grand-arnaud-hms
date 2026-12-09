import { useState } from 'react'
import { Printer } from 'lucide-react'
import { supabase, type Enums, type Views } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { fmtDate, fmtEur } from '../lib/format'
import { INVOICE_KIND, INVOICE_PAY_STATUS, QUOTE_STATUS, contactName } from '../lib/events'
import { guestName } from '../lib/refdata'
import { Badge, Button, Empty, ErrorBox, Loading, PageHeader } from '../components/ui'
import QuoteEditor from '../components/QuoteEditor'

type Tab = 'devis' | 'factures'

export default function QuotesInvoices() {
  const { can } = useAuth()
  const [tab, setTab] = useState<Tab>(can('quotes.read') ? 'devis' : 'factures')
  return (
    <>
      <PageHeader title="Devis et factures" subtitle="Numérotation chronologique continue · documents émis non modifiables · corrections par avoir" />
      <div className="mb-5 flex w-fit rounded-md border border-beige-400 bg-white p-0.5">
        {can('quotes.read') && <button onClick={() => setTab('devis')} className={`rounded px-3 py-1.5 text-sm ${tab === 'devis' ? 'bg-nuit text-ivoire' : 'hover:bg-casse'}`}>Devis</button>}
        {can('billing.read') && <button onClick={() => setTab('factures')} className={`rounded px-3 py-1.5 text-sm ${tab === 'factures' ? 'bg-nuit text-ivoire' : 'hover:bg-casse'}`}>Factures et avoirs</button>}
      </div>
      {tab === 'devis' ? <Quotes /> : <Invoices />}
    </>
  )
}

function Quotes() {
  const [status, setStatus] = useState<Enums<'quote_status'> | ''>('')
  const [openId, setOpenId] = useState<string | null>(null)
  const list = useData(async () => {
    let q = supabase.from('quotes').select('id, number, version, status, title, total_ht, total_ttc, valid_until, sent_at, created_at, contacts(first_name, last_name, partner_first_name, partner_last_name), events(reference)')
      .order('created_at', { ascending: false }).limit(300)
    if (status) q = q.eq('status', status)
    return must(await q)
  }, [status], ['quotes'])
  return (
    <>
      <select className="input mb-3 w-auto" value={status} onChange={(e) => setStatus(e.target.value as Enums<'quote_status'> | '')}>
        <option value="">Tous les statuts</option>{(Object.keys(QUOTE_STATUS) as Enums<'quote_status'>[]).map((s) => <option key={s} value={s}>{QUOTE_STATUS[s].label}</option>)}
      </select>
      <ErrorBox message={list.error} />
      {list.loading && !list.data ? <Loading /> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-beige-200 bg-ivoire text-left text-xs uppercase tracking-wide text-nuit/55">
              <tr><th className="px-3 py-2">N°</th><th className="px-3 py-2">Objet</th><th className="px-3 py-2">Client</th><th className="px-3 py-2">Dossier</th><th className="px-3 py-2 text-right">HT</th><th className="px-3 py-2 text-right">TTC</th><th className="px-3 py-2">Validité</th><th className="px-3 py-2">Statut</th></tr>
            </thead>
            <tbody className="divide-y divide-beige-200">
              {list.data?.map((q) => (
                <tr key={q.id} className="cursor-pointer hover:bg-casse" onClick={() => setOpenId(q.id)}>
                  <td className="px-3 py-2 font-mono text-xs">{q.number ?? 'brouillon'} · v{q.version}</td>
                  <td className="px-3 py-2">{q.title ?? '—'}</td>
                  <td className="px-3 py-2">{contactName(q.contacts)}</td>
                  <td className="px-3 py-2 font-mono text-xs">{q.events?.reference ?? '—'}</td>
                  <td className="px-3 py-2 text-right">{fmtEur(q.total_ht)}</td>
                  <td className="px-3 py-2 text-right">{fmtEur(q.total_ttc)}</td>
                  <td className="px-3 py-2">{fmtDate(q.valid_until)}</td>
                  <td className="px-3 py-2"><Badge className={QUOTE_STATUS[q.status].cls}>{QUOTE_STATUS[q.status].label}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data?.length === 0 && <Empty>Aucun devis. Les devis se créent depuis un dossier mariage ou séminaire.</Empty>}
        </div>
      )}
      <QuoteEditor quoteId={openId} onClose={() => setOpenId(null)} onChanged={() => void list.reload()} onOpenQuote={setOpenId} />
    </>
  )
}

function Invoices() {
  const { can } = useAuth()
  const [kind, setKind] = useState<Enums<'invoice_kind'> | ''>('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const list = useData(async () => {
    let q = supabase.from('invoices').select('id, kind, status, number, issue_date, due_date, total_ht, total_ttc, activity, created_at, guests(first_name, last_name, email), contacts(first_name, last_name, partner_first_name, partner_last_name, email), companies(name), reservations(number), events(reference)')
      .order('created_at', { ascending: false }).limit(300)
    if (kind) q = q.eq('kind', kind)
    const [inv, bal] = await Promise.all([q, supabase.from('v_invoice_status').select('invoice_id, remaining, payment_status, sent_at')])
    return { invoices: must(inv), balance: new Map<string, Views<'v_invoice_status'>>((bal.data ?? []).map((b) => [b.invoice_id as string, b as Views<'v_invoice_status'>])) }
  }, [kind], [])

  async function act(id: string, p: PromiseLike<{ error: unknown }>) {
    setBusy(id); setErr(null)
    const { error } = await p
    setBusy(null)
    if (error) setErr(humanError(error)); else void list.reload()
  }
  const statusLabel = INVOICE_PAY_STATUS
  async function markSent(id: string, defaultEmail: string | null) {
    const how = prompt('Comment la facture a-t-elle été transmise ?\n1 = e-mail · 2 = remise en main propre · 3 = courrier', '1')
    if (!how) return
    const channel = how.trim() === '2' ? 'main_propre' : how.trim() === '3' ? 'courrier' : 'email'
    let to: string | null = null
    if (channel === 'email') { to = prompt('Adresse e-mail du client :', defaultEmail ?? ''); if (!to) return }
    void act(id, supabase.rpc('record_invoice_send', { p_invoice: id, p_channel: channel, p_to: to ?? undefined }))
  }

  return (
    <>
      <select className="input mb-3 w-auto" value={kind} onChange={(e) => setKind(e.target.value as Enums<'invoice_kind'> | '')}>
        <option value="">Tous les types</option>{Object.entries(INVOICE_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <ErrorBox message={err ?? list.error} />
      {list.loading && !list.data ? <Loading /> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-beige-200 bg-ivoire text-left text-xs uppercase tracking-wide text-nuit/55">
              <tr><th className="px-3 py-2">N°</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Client</th><th className="px-3 py-2">Origine</th><th className="px-3 py-2">Émise le</th><th className="px-3 py-2 text-right">TTC</th><th className="px-3 py-2">Règlement</th><th className="px-3 py-2" /></tr>
            </thead>
            <tbody className="divide-y divide-beige-200">
              {list.data?.invoices.map((i) => {
                const b = list.data?.balance.get(i.id)
                const st = b?.payment_status ? statusLabel[b.payment_status] : null
                return (
                  <tr key={i.id}>
                    <td className="px-3 py-2 font-mono text-xs">{i.number ?? 'brouillon'}</td>
                    <td className="px-3 py-2">{INVOICE_KIND[i.kind]}</td>
                    <td className="px-3 py-2">{i.companies?.name ?? (i.guests ? guestName(i.guests) : contactName(i.contacts))}</td>
                    <td className="px-3 py-2 font-mono text-xs">{i.reservations?.number ?? i.events?.reference ?? '—'}</td>
                    <td className="px-3 py-2">{fmtDate(i.issue_date)}</td>
                    <td className="px-3 py-2 text-right">{fmtEur(i.total_ttc)}</td>
                    <td className="px-3 py-2">{st ? <Badge className={st[1]}>{st[0]}{b?.remaining && Number(b.remaining) > 0 && b.payment_status !== 'annulee' ? ` · reste ${fmtEur(b.remaining)}` : ''}</Badge> : '—'}{b?.sent_at && <div className="text-[11px] text-nuit/50">envoyée le {fmtDate(b.sent_at)}</div>}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      {i.status === 'brouillon' && can('billing.issue') && <Button variant="gold" busy={busy === i.id}
                        onClick={() => { if (confirm('Émettre la facture ? Numéro définitif, plus aucune modification possible.')) void act(i.id, supabase.rpc('issue_invoice', { p_invoice: i.id })) }}>Émettre</Button>}
                      {i.status === 'emise' && i.kind !== 'avoir' && i.kind !== 'proforma' && can('billing.issue') && <Button variant="ghost" busy={busy === i.id}
                        onClick={() => { const r = prompt("Motif de l'avoir (annulation totale de la facture) :"); if (r) void act(i.id, supabase.rpc('create_credit_note', { p_invoice: i.id, p_reason: r })) }}>Avoir</Button>}
                      {i.status === 'emise' && i.kind !== 'proforma' && can('billing.write') && <Button variant="ghost" busy={busy === i.id} onClick={() => void markSent(i.id, i.guests?.email ?? i.contacts?.email ?? null)}>Marquer envoyée</Button>}
                      <a href={`/imprimer/facture/${i.id}`} target="_blank" rel="noreferrer"><Button variant="ghost"><Printer size={14} /></Button></a>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {list.data?.invoices.length === 0 && <Empty>Aucune facture.</Empty>}
        </div>
      )}
      <p className="mt-3 text-xs text-nuit/55">Outil de gestion : il ne constitue pas un logiciel de caisse ou de comptabilité certifié. Pour envoyer une facture : ouvrez-la (icône imprimante), « Enregistrer au format PDF », joignez-la à votre e-mail, puis cliquez sur « Marquer envoyée ». L'envoi automatique par e-mail et la plateforme agréée de facturation électronique demandent un prestataire (voir l'audit).</p>
    </>
  )
}
