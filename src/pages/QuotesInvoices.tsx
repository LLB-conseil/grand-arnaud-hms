import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, Printer } from 'lucide-react'
import { supabase, type Enums, type Views } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { fmtDate, fmtEur } from '../lib/format'
import { INVOICE_KIND, INVOICE_PAY_STATUS, QUOTE_STATUS, contactName } from '../lib/events'
import { guestName } from '../lib/refdata'
import { Badge, Button, Empty, ErrorBox, Loading, PageHeader } from '../components/ui'
import QuoteEditor from '../components/QuoteEditor'
import SalesStatement from '../components/SalesStatement'
import { confirmIssue, downloadInvoice } from '../lib/invoiceDownload'

export function Quotes() {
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
      <PageHeader title="Devis" subtitle="Un devis envoyé ne se modifie plus : créez une nouvelle version" />
      <select className="input mb-3 w-auto" aria-label="Statut" value={status} onChange={(e) => setStatus(e.target.value as Enums<'quote_status'> | '')}>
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

const DEPOSIT: Record<string, string> = { '': 'à déposer', deposee: 'déposée', acceptee: 'acceptée', refusee: 'refusée', encaissee: 'encaissée' }

export function Invoices() {
  const { can } = useAuth()
  const [kind, setKind] = useState<Enums<'invoice_kind'> | ''>('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const list = useData(async () => {
    let q = supabase.from('invoices').select('id, kind, status, number, issue_date, due_date, total_ht, total_ttc, activity, created_at, company_id, customer_snapshot, einvoice_status, guests(first_name, last_name, email), contacts(first_name, last_name, partner_first_name, partner_last_name, email), companies(name, siret, country), reservations(number), events(reference)')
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

  const [statement, setStatement] = useState(false)
  async function download(id: string) {
    setBusy(id); setErr(null)
    try { await downloadInvoice(id) } catch (e) { setErr(humanError(e)) }
    setBusy(null)
  }
  async function issue(id: string) { if (await confirmIssue(id)) void act(id, supabase.rpc('issue_invoice', { p_invoice: id })) }

  return (
    <>
      <PageHeader title="Factures clients" subtitle="Numérotation chronologique continue · une facture émise se corrige par un avoir"
        actions={<Button variant="secondary" onClick={() => setStatement(true)}>Relevé des ventes aux particuliers</Button>} />
      {statement && <SalesStatement onClose={() => setStatement(false)} />}
      <select className="input mb-3 w-auto" aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value as Enums<'invoice_kind'> | '')}>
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
                const snap = i.customer_snapshot as { siret?: string } | null, french = !!i.company_id && (i.companies?.country ?? 'FR') === 'FR' && i.kind !== 'proforma'
                const siret = i.status === 'emise' ? snap?.siret : i.companies?.siret
                return (
                  <tr key={i.id}>
                    <td className="px-3 py-2 font-mono text-xs">{i.number ?? 'brouillon'}</td>
                    <td className="px-3 py-2">{INVOICE_KIND[i.kind]}</td>
                    <td className="px-3 py-2">{i.companies?.name ?? (i.guests ? guestName(i.guests) : contactName(i.contacts))}
                      {french && !siret && <Link to={`/societes?id=${i.company_id}`} className="block text-[11px] text-amber-800 underline">SIRET manquant{i.status === 'brouillon' ? ' : compléter la fiche' : ''}</Link>}
                      {french && siret && i.status === 'emise' && (
                        <label className="mt-0.5 flex items-center gap-1 text-[11px] text-nuit/60">Facture électronique
                          <select className="rounded border border-beige-400 bg-white px-1 py-0.5 text-[11px]" aria-label={`Dépôt de ${i.number}`} disabled={!can('billing.write') || busy === i.id} value={i.einvoice_status ?? ''}
                            onChange={(e) => void act(i.id, supabase.rpc('set_einvoice_status', { p_invoice: i.id, p_status: (e.target.value || null) as never }))}>{Object.entries(DEPOSIT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                        </label>
                      )}</td>
                    <td className="px-3 py-2 font-mono text-xs">{i.reservations?.number ?? i.events?.reference ?? '—'}</td>
                    <td className="px-3 py-2">{fmtDate(i.issue_date)}</td>
                    <td className="px-3 py-2 text-right">{fmtEur(i.total_ttc)}</td>
                    <td className="px-3 py-2">{st ? <Badge className={st[1]}>{st[0]}{b?.remaining && Number(b.remaining) > 0 && b.payment_status !== 'annulee' ? ` · reste ${fmtEur(b.remaining)}` : ''}</Badge> : '—'}{b?.sent_at && <div className="text-[11px] text-nuit/50">envoyée le {fmtDate(b.sent_at)}</div>}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      {i.status === 'brouillon' && can('billing.issue') && <Button variant="gold" busy={busy === i.id}
                        onClick={() => void issue(i.id)}>Émettre</Button>}
                      {i.status === 'emise' && i.kind !== 'avoir' && i.kind !== 'proforma' && can('billing.issue') && <Button variant="ghost" busy={busy === i.id}
                        onClick={() => { const r = prompt("Motif de l'avoir (annulation totale de la facture) :"); if (r) void act(i.id, supabase.rpc('create_credit_note', { p_invoice: i.id, p_reason: r })) }}>Avoir</Button>}
                      {i.status === 'emise' && i.kind !== 'proforma' && can('billing.write') && <Button variant="ghost" busy={busy === i.id} onClick={() => void markSent(i.id, i.guests?.email ?? i.contacts?.email ?? null)}>Marquer envoyée</Button>}
                      {i.status === 'emise' && <Button variant="ghost" aria-label={`Télécharger ${i.number}`} title="Télécharger le PDF" busy={busy === i.id} onClick={() => void download(i.id)}><Download size={14} /></Button>}
                      <a aria-label="Imprimer" href={`/imprimer/facture/${i.id}`} target="_blank" rel="noreferrer"><Button variant="ghost"><Printer size={14} /></Button></a>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {list.data?.invoices.length === 0 && <Empty>Aucune facture.</Empty>}
        </div>
      )}
      <p className="mt-3 text-xs text-nuit/55">Outil de gestion : il ne constitue pas un logiciel de caisse ou de comptabilité certifié. Pour envoyer une facture : téléchargez-la (flèche), joignez-la à votre e-mail, puis cliquez sur « Marquer envoyée ». Pour une société française, le PDF téléchargé est une facture électronique (Factur-X) : c'est ce fichier qu'il faut déposer sur votre plateforme agréée, obligatoire au plus tard le 1er septembre 2027.</p>
    </>
  )
}
