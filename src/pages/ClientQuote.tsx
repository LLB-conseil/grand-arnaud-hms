import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, FileText } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { fmtDate, fmtEur, toISO } from '../lib/format'
import { Button, ErrorBox, Loading } from '../components/ui'

type View = {
  state: 'ouvert' | 'accepte' | 'expire' | 'indisponible'; contact: { name: string; phone: string | null; email: string | null }
  number: string; version: number; title: string | null; valid_until: string | null; intro: string | null; customer: string; signer: string; company: boolean
  event: { date: string; guests: number | null } | null; items: { section: string | null; label: string; description: string | null; quantity: number; line_ht: number }[]
  total_ht: number; total_vat: number; total_ttc: number; discount_pct: number; deposit_pct: number; terms: [string, string][]; accepted: { name: string | null; at: string } | null
}

async function call<T>(payload: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('quote-public', { body: payload })
  if (error) {
    let msg = "La page ne répond pas pour l'instant. Vérifiez votre connexion, puis réessayez."
    try { const c = (error as { context?: Response }).context; const j = c && typeof c.json === 'function' ? await c.json() : null; if (j?.error) msg = j.error } catch { /* réponse non JSON */ }
    throw new Error(msg)
  }
  return data as T
}

/** Page du client : lit son devis, ouvre le PDF et l'accepte. Aucune connexion, aucun accès au logiciel. */
export default function ClientQuote() {
  // Le jeton est après le « # » : il n'est jamais transmis à l'hébergeur du site
  const [token] = useState(() => window.location.hash.replace(/^#/, ''))
  const [v, setV] = useState<View | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [actErr, setActErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<'' | 'pdf' | 'accept'>('')
  const [f, setF] = useState({ name: '', role: '', agree: false })

  const load = useCallback(async () => {
    try { const x = await call<View>({ action: 'view', token }); setV(x); setErr(null); setF((p) => ({ ...p, name: p.name || x.signer || '' })) } catch (e) { setErr((e as Error).message) }
  }, [token])
  useEffect(() => { document.title = 'Votre devis – Château Grand Arnaud'; void load() }, [load])

  async function pdf() {
    const w = window.open('', '_blank'); setBusy('pdf'); setActErr(null)
    try {
      const r = await call<{ pdf: string }>({ action: 'pdf', token })
      const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(r.pdf), (c) => c.charCodeAt(0))], { type: 'application/pdf' }))
      if (w) w.location.href = url; else window.location.assign(url)
    } catch (e) { w?.close(); setActErr((e as Error).message) }
    setBusy('')
  }
  async function accept() {
    if (!v) return
    if (f.name.trim().length < 3) { setActErr('Indiquez votre nom et votre prénom.'); return }
    if (!f.agree) { setActErr("Cochez la case d'accord avant d'accepter."); return }
    setBusy('accept'); setActErr(null)
    try { await call({ action: 'accept', token, name: f.name.trim(), role: f.role.trim(), agree: true, total_ttc: v.total_ttc }); await load(); window.scrollTo({ top: 0 }) }
    catch (e) { const m = (e as Error).message; await load(); setActErr(m) }
    setBusy('')
  }

  const help = v?.contact && <p className="text-sm text-nuit/70">Une question ? {v.contact.phone && <a className="underline" href={`tel:${v.contact.phone.replace(/\s/g, '')}`}>{v.contact.phone}</a>}{v.contact.phone && v.contact.email && ' ou '}{v.contact.email && <a className="underline" href={`mailto:${v.contact.email}`}>{v.contact.email}</a>}</p>
  const sections = v?.items ? [...new Set(v.items.map((i) => i.section ?? ''))] : []
  const deposit = v ? Math.round(Number(v.total_ttc) * Number(v.deposit_pct)) / 100 : 0

  return (
    <div className="min-h-screen bg-casse px-4 py-6 text-nuit sm:py-10">
      <div className="mx-auto max-w-2xl space-y-5">
        <header className="border-b-2 border-or pb-4"><div className="font-serif text-2xl font-semibold tracking-wide sm:text-3xl">CHÂTEAU GRAND ARNAUD</div></header>
        {err ? <div className="card space-y-3 p-5"><p>{err}</p>{help}</div> : !v ? <Loading label="Ouverture de votre devis…" />
          : v.state === 'indisponible' ? <div className="card space-y-3 p-5"><h1 className="text-xl font-semibold">Ce devis n'est plus d'actualité</h1><p>Il a été remplacé ou annulé. Contactez-nous pour recevoir la dernière version.</p>{help}</div> : <>
            {v.state === 'accepte' && <div role="status" className="card flex gap-3 border-emerald-300 bg-emerald-50 p-5"><CheckCircle2 className="mt-0.5 shrink-0 text-emerald-700" size={22} /><div><p className="font-semibold">Devis accepté{v.accepted ? ` le ${fmtDate(toISO(new Date(v.accepted.at)))}` : ''}{v.accepted?.name ? ` par ${v.accepted.name}` : ''}</p><p className="text-sm">Merci de votre confiance. Le château vous recontacte{deposit > 0 ? " pour l'acompte et la suite" : ' pour la suite'}.</p></div></div>}
            {v.state === 'expire' && <div role="status" className="card border-amber-300 bg-amber-50 p-5"><p className="font-semibold">Ce devis n'est plus valable depuis le {fmtDate(v.valid_until)}</p><p className="text-sm">Contactez-nous pour le renouveler.</p></div>}

            <section className="card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><h1 className="text-2xl font-semibold">{v.title ?? 'Votre devis'}</h1>
                  <p className="mt-1 text-sm text-nuit/70">Devis {v.number}{v.version > 1 ? `, version ${v.version}` : ''} pour {v.customer}</p>
                  {v.event && <p className="text-sm text-nuit/70">Événement du {fmtDate(toISO(new Date(v.event.date)))}{v.event.guests ? `, ${v.event.guests} personnes` : ''}</p>}
                  {v.state === 'ouvert' && v.valid_until && <p className="text-sm text-nuit/70">Valable jusqu'au {fmtDate(v.valid_until)}</p>}</div>
                <Button variant="secondary" busy={busy === 'pdf'} disabled={busy !== ''} onClick={() => void pdf()}><FileText size={16} /> Voir le PDF</Button>
              </div>
              {v.intro && <p className="mt-4 whitespace-pre-line">{v.intro}</p>}
              <div className="mt-5 space-y-4">
                {sections.map((s) => (
                  <div key={s}>{s && <h2 className="mb-1 font-sans text-sm font-semibold text-or-dark">{s}</h2>}
                    <ul className="divide-y divide-beige-200">{v.items.filter((i) => (i.section ?? '') === s).map((i, k) => (
                      <li key={k} className="flex justify-between gap-4 py-2"><span>{i.label}{Number(i.quantity) !== 1 && <span className="text-nuit/60"> × {Number(i.quantity).toLocaleString('fr-FR')}</span>}{i.description && <span className="block text-sm text-nuit/60">{i.description}</span>}</span><span className="shrink-0 tabular-nums">{fmtEur(i.line_ht)} HT</span></li>))}</ul></div>))}
              </div>
              <dl className="ml-auto mt-4 max-w-xs space-y-1 border-t border-beige-400 pt-3">
                {Number(v.discount_pct) > 0 && <div className="flex justify-between text-sm text-nuit/70"><dt>Remise incluse</dt><dd>{Number(v.discount_pct).toLocaleString('fr-FR')} %</dd></div>}
                <div className="flex justify-between text-sm"><dt>Total HT</dt><dd className="tabular-nums">{fmtEur(v.total_ht)}</dd></div>
                <div className="flex justify-between text-sm"><dt>TVA</dt><dd className="tabular-nums">{fmtEur(v.total_vat)}</dd></div>
                <div className="flex justify-between text-lg font-semibold"><dt>Total TTC</dt><dd className="tabular-nums">{fmtEur(v.total_ttc)}</dd></div>
                {deposit > 0 && <div className="flex justify-between text-sm"><dt>Acompte à la signature ({Number(v.deposit_pct).toLocaleString('fr-FR')} %)</dt><dd className="tabular-nums">{fmtEur(deposit)}</dd></div>}
              </dl>
              {v.terms.length > 0 && <div className="mt-5 space-y-3 border-t border-beige-200 pt-4 text-sm">{v.terms.map(([t, x]) => <div key={t}><h2 className="font-sans font-semibold">{t}</h2><p className="whitespace-pre-line text-nuit/80">{x}</p></div>)}</div>}
            </section>

            {v.state === 'ouvert' && (
              <section className="card space-y-4 p-5">
                <h2 className="text-xl font-semibold">Accepter ce devis</h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block"><span className="label">Nom et prénom</span><input className="input text-base" autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
                  {v.company && <label className="block"><span className="label">Fonction dans la société</span><input className="input text-base" autoComplete="organization-title" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} /></label>}
                </div>
                <label className="flex gap-3"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={f.agree} onChange={(e) => setF({ ...f, agree: e.target.checked })} />
                  <span>J'ai lu le devis {v.number}{v.terms.length > 0 ? ' et ses conditions' : ''}, et je l'accepte pour un montant de {fmtEur(v.total_ttc)} TTC{v.company ? `, au nom de ${v.customer}` : ''}.</span></label>
                <ErrorBox message={actErr} />
                <Button className="w-full justify-center py-3 text-base" busy={busy === 'accept'} disabled={busy !== ''} onClick={() => void accept()}>Accepter avec obligation de paiement</Button>
                <p className="text-xs text-nuit/60">Votre nom, la date, l'heure et votre adresse IP sont conservés comme preuve de votre accord. Aucun paiement n'est demandé sur cette page.</p>
              </section>)}
            {v.state !== 'ouvert' && <ErrorBox message={actErr} />}
            {help}
          </>}
      </div>
    </div>
  )
}
