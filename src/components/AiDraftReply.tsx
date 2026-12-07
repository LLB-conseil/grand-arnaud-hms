import { useState } from 'react'
import { Copy, Mail, Sparkles } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { callAssistant } from '../lib/ai'
import { Button, ErrorBox, Field, Modal } from './ui'

/** Brouillon de réponse rédigé par l'IA : jamais envoyé automatiquement, toujours relu et modifiable. */
export default function AiDraftReply({ open, onClose, leadId, contactId, email, onLogged }: {
  open: boolean; onClose: () => void; leadId: string; contactId: string | null; email: string | null; onLogged: () => void
}) {
  const { establishment } = useAuth()
  const [instructions, setInstructions] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  async function generate() {
    setBusy(true); setErr(null)
    try {
      const r = await callAssistant<{ subject: string; body: string }>('draft_reply', { id: leadId, instructions })
      setSubject(r.subject); setBody(r.body)
    } catch (e) { setErr((e as Error).message) }
    setBusy(false)
  }
  async function copy() {
    await navigator.clipboard.writeText(`${subject}\n\n${body}`)
    setCopied(true); setTimeout(() => setCopied(false), 2000)
  }
  async function logIt() {
    if (!establishment) return
    const { error } = await supabase.from('interactions').insert({ establishment_id: establishment.id, lead_id: leadId, contact_id: contactId, kind: 'email', subject: subject || 'E-mail envoyé', body })
    if (error) setErr(humanError(error)); else { onLogged(); onClose() }
  }
  const mailto = email ? `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : null

  return (
    <Modal open={open} onClose={onClose} wide title="Brouillon de réponse (IA)"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Fermer</Button>
        {body && <Button variant="secondary" onClick={() => void copy()}><Copy size={15} /> {copied ? 'Copié' : 'Copier'}</Button>}
        {body && mailto && <a href={mailto}><Button variant="secondary"><Mail size={15} /> Ouvrir dans ma messagerie</Button></a>}
        {body && <Button onClick={() => void logIt()}>J'ai envoyé : noter dans l'historique</Button>}
      </>}>
      <div className="space-y-3">
        <ErrorBox message={err} />
        <div className="flex gap-2">
          <input className="input flex-1" placeholder="Consignes (facultatif) : proposer une visite un samedi, rappeler le forfait week-end…" value={instructions} onChange={(e) => setInstructions(e.target.value)} />
          <Button variant="gold" busy={busy} onClick={() => void generate()}><Sparkles size={15} /> {body ? 'Proposer une autre version' : 'Rédiger'}</Button>
        </div>
        {body && <>
          <Field label="Objet"><input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
          <Field label="Message (modifiable)"><textarea className="input min-h-[320px] leading-relaxed" value={body} onChange={(e) => setBody(e.target.value)} /></Field>
        </>}
        <p className="text-xs text-nuit/55">Brouillon proposé par l'IA à partir de la demande, de vos espaces et de votre catalogue. Relisez-le avant envoi : il n'est jamais envoyé automatiquement. Les e-mails et téléphones des clients ne sont pas transmis à l'IA.</p>
      </div>
    </Modal>
  )
}
