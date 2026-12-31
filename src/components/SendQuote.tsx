import { useEffect, useState } from 'react'
import { AlertTriangle, FileText } from 'lucide-react'
import { supabase, type Tables } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { must, useData } from '../lib/useData'
import { contactName, fmtDateTime } from '../lib/events'
import { todayISO } from '../lib/format'
import { callSendQuote, mailTemplate, type MailKind } from '../lib/mail'
import { Badge, Button, ErrorBox, Field, Loading, Modal } from './ui'

type Sender = { adresse?: string; nom?: string }

/** Fenêtre d'envoi : le message proposé se relit et se modifie, rien ne part sans le clic final. */
export default function SendQuote({ quote, kind, onClose, onSent }: { quote: Tables<'quotes'>; kind: MailKind; onClose: () => void; onSent: (message: string) => void }) {
  const { establishment } = useAuth()
  const [f, setF] = useState<{ to: string; cc: string; subject: string; body: string } | null>(null)
  const [busy, setBusy] = useState<'' | 'pdf' | 'send'>('')
  const [err, setErr] = useState<string | null>(null)
  const d = useData(async () => {
    const [c, e, s] = await Promise.all([
      quote.contact_id ? supabase.from('contacts').select('first_name, last_name, partner_first_name, partner_last_name, email').eq('id', quote.contact_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
      quote.event_id ? supabase.from('events').select('title, start_at').eq('id', quote.event_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
      supabase.from('settings').select('value').eq('key', 'email_expediteur').maybeSingle(),
    ])
    return { contact: must(c), event: must(e), sender: ((s.data?.value ?? null) as Sender | null) }
  }, [quote.id])

  useEffect(() => {
    if (!d.data || f) return
    const { contact, event, sender } = d.data
    setF({ to: contact?.email ?? '', cc: '', ...mailTemplate(kind, {
      number: quote.number, title: quote.title, total_ttc: Number(quote.total_ttc), valid_until: quote.valid_until, deposit_pct: Number(quote.deposit_pct), sent_at: quote.sent_at,
      event, contact: contact ? contactName(contact) : '', signature: [sender?.nom, establishment?.name, establishment?.phone].filter(Boolean) as string[],
    }) })
  }, [d.data, f, kind, quote, establishment])

  const warnings = [
    quote.valid_until && quote.valid_until < todayISO() && "La date de validité de ce devis est dépassée.",
    (!establishment?.legal_name || !establishment?.siret) && 'La raison sociale ou le SIRET manque sur le devis. À compléter dans Paramètres › Établissement.',
    kind === 'devis' && quote.status === 'brouillon' && "À l'envoi, le devis sera figé. Pour le changer ensuite, il faudra créer une nouvelle version.",
  ].filter(Boolean) as string[]

  async function preview() {
    const w = window.open('', '_blank')   // ouvert dans le clic, sinon le navigateur le bloque
    setBusy('pdf'); setErr(null)
    try {
      const r = await callSendQuote<{ pdf: string }>({ action: 'preview', quote_id: quote.id })
      const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(r.pdf), (c) => c.charCodeAt(0))], { type: 'application/pdf' }))
      if (w) w.location.href = url; else window.location.assign(url)
    } catch (e) { w?.close(); setErr((e as Error).message) }
    setBusy('')
  }
  async function send() {
    if (!f) return
    setBusy('send'); setErr(null)
    try {
      const r = await callSendQuote<{ number: string }>({ action: 'send', kind, quote_id: quote.id, ...f })
      onSent(`${kind === 'relance' ? 'Relance envoyée' : `Devis ${r.number} envoyé`} à ${f.to}.`)
    } catch (e) { setErr((e as Error).message); setBusy('') }
  }

  return (
    <Modal open wide onClose={() => { if (busy !== 'send') onClose() }} title={kind === 'relance' ? 'Relancer le client' : 'Envoyer le devis par e-mail'}
      footer={<><Button variant="ghost" busy={busy === 'pdf'} disabled={busy !== ''} onClick={() => void preview()}><FileText size={15} /> Voir le PDF joint</Button>
        <Button variant="secondary" disabled={busy === 'send'} onClick={onClose}>Annuler</Button>
        <Button busy={busy === 'send'} disabled={!f?.to.trim() || busy !== ''} onClick={() => void send()}>{kind === 'relance' ? 'Envoyer la relance' : 'Envoyer le devis'}</Button></>}>
      <ErrorBox message={err ?? d.error} />
      {!f ? (!d.error && <Loading />) : (
        <div className="space-y-3">
          {warnings.length > 0 && <ul className="space-y-1 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{warnings.map((w) => <li key={w} className="flex gap-2"><AlertTriangle size={15} className="mt-0.5 shrink-0" />{w}</li>)}</ul>}
          <p className="text-sm text-nuit/70">De : <strong>{d.data?.sender?.adresse ?? 'adresse non réglée'}</strong></p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="À"><input className="input" type="text" inputMode="email" autoComplete="off" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} placeholder="adresse du client" /></Field>
            <Field label="Copie (facultatif)"><input className="input" type="text" inputMode="email" autoComplete="off" value={f.cc} onChange={(e) => setF({ ...f, cc: e.target.value })} /></Field>
          </div>
          <Field label="Objet"><input className="input" maxLength={200} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
          <Field label="Message"><textarea className="input min-h-[280px] leading-relaxed" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
        </div>
      )}
    </Modal>
  )
}

/** Historique des e-mails d'un devis. */
export function QuoteEmails({ quoteId, tick }: { quoteId: string; tick: number }) {
  const d = useData(async () => must(await supabase.from('email_messages').select('id, kind, recipients, status, error, created_at').eq('quote_id', quoteId).order('created_at', { ascending: false })), [quoteId, tick])
  if (!d.data?.length) return null
  return (
    <section>
      <h3 className="mb-1 font-semibold">E-mails</h3>
      <ul className="divide-y divide-beige-200 text-sm">
        {d.data.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center gap-2 py-1.5">
            <Badge className={m.status === 'envoye' ? 'bg-emerald-100 text-emerald-800' : m.status === 'echec' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}>{m.status === 'envoye' ? 'Parti' : m.status === 'echec' ? 'Échec' : 'En cours'}</Badge>
            <span>{m.kind === 'relance' ? 'Relance' : 'Devis'} à {m.recipients.join(', ')} · {fmtDateTime(m.created_at)}</span>{m.error && <span className="w-full text-rose-700">{m.error}</span>}
          </li>))}
      </ul>
    </section>
  )
}
