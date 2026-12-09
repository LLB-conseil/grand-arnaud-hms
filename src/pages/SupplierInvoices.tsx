import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Download, Sparkles, Upload } from 'lucide-react'
import { supabase, type Enums, type Tables } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { fmtDate, fmtEur } from '../lib/format'
import { callAssistant, useAiAvailable } from '../lib/ai'
import { PAYMENT_METHODS, SI_STATUS, amountInput, downloadCsv, parseAmount, sha256Hex } from '../lib/finance'
import { Badge, Button, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Stat } from '../components/ui'

type SI = Tables<'supplier_invoices'> & { suppliers: { name: string } | null; expense_categories: { name: string } | null }
type Filter = 'a_traiter' | 'valide' | 'impayees' | 'rejete' | 'toutes'
const ACCEPT = 'application/pdf,image/jpeg,image/png,application/xml,text/xml'

export default function SupplierInvoices() {
  const { can, establishment } = useAuth()
  const [filter, setFilter] = useState<Filter>('a_traiter')
  const [year, setYear] = useState(new Date().getFullYear())
  const [openId, setOpenId] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const d = useData(async () => {
    let q = supabase.from('supplier_invoices').select('*, suppliers(name), expense_categories(name)').order('created_at', { ascending: false })
    if (filter === 'a_traiter') q = q.in('status', ['depose', 'extrait', 'a_valider'])
    else if (filter === 'valide') q = q.eq('status', 'valide').gte('accounting_month', `${year}-01-01`).lte('accounting_month', `${year}-12-01`)
    else if (filter === 'impayees') q = q.eq('status', 'valide').eq('paid', false)
    else if (filter === 'rejete') q = q.eq('status', 'rejete')
    const rows = must(await q) as SI[]
    const pending = must(await supabase.from('supplier_invoices').select('id, status, paid, amount_ttc, amount_paid, due_date').neq('status', 'rejete'))
    return { rows, pending }
  }, [filter, year], ['supplier_invoices'])

  async function upload(files: FileList | null) {
    if (!files?.length || !establishment) return
    setUploading(true); setErr(null)
    let lastId: string | null = null
    for (const file of Array.from(files)) {
      if (!ACCEPT.split(',').includes(file.type)) { setErr(`${file.name} : format non accepté (PDF, JPG, PNG ou XML).`); continue }
      if (file.size > 15 * 1024 * 1024) { setErr(`${file.name} : fichier trop lourd (15 Mo maximum).`); continue }
      const sha = await sha256Hex(file)
      const dup = await supabase.from('supplier_invoices').select('id').eq('file_sha256', sha).neq('status', 'rejete').limit(1)
      if (dup.data?.length) { setErr(`${file.name} : ce fichier a déjà été déposé.`); lastId = dup.data[0].id; continue }
      const ext = file.name.split('.').pop()?.toLowerCase() ?? 'bin'
      const path = `${establishment.id}/${new Date().getFullYear()}/${crypto.randomUUID()}.${ext}`
      const up = await supabase.storage.from('supplier-invoices').upload(path, file, { contentType: file.type, upsert: false })
      if (up.error) { setErr(`${file.name} : ${humanError(up.error)}`); continue }
      const ins = await supabase.from('supplier_invoices').insert({
        establishment_id: establishment.id, status: 'a_valider', file_path: path, file_sha256: sha, file_mime: file.type,
      }).select('id').single()
      if (ins.error) { await supabase.storage.from('supplier-invoices').remove([path]); setErr(`${file.name} : ${humanError(ins.error)}`); continue }
      lastId = ins.data.id
    }
    setUploading(false)
    if (fileRef.current) fileRef.current.value = ''
    void d.reload()
    if (lastId && files.length === 1) setOpenId(lastId)
  }

  const pending = d.data?.pending ?? []
  const toValidate = pending.filter((p) => p.status !== 'valide').length
  const unpaid = pending.filter((p) => p.status === 'valide' && !p.paid)
  const today = new Date().toISOString().slice(0, 10)
  const late = unpaid.filter((p) => p.due_date && p.due_date < today)

  function exportCsv() {
    downloadCsv(`factures-fournisseurs-${filter}-${year}.csv`, [
      ['Fournisseur', 'N° facture', 'Date', 'Échéance', 'Mois imputé', 'Catégorie', 'HT', 'TVA', 'TTC', 'Statut', 'Payée', 'Payée le', 'Mode'],
      ...(d.data?.rows ?? []).map((r) => [r.suppliers?.name, r.invoice_number, r.invoice_date, r.due_date, r.accounting_month?.slice(0, 7), r.expense_categories?.name,
        r.amount_ht, r.amount_vat, r.amount_ttc, SI_STATUS[r.status].label, r.paid ? 'oui' : 'non', r.paid_on, r.payment_method]),
    ])
  }

  return (
    <>
      <PageHeader title="Factures fournisseurs" subtitle="Dépôt, vérification et validation humaine avant intégration aux charges"
        actions={<>
          <Button variant="secondary" onClick={exportCsv} disabled={!d.data?.rows.length}><Download size={15} /> Export CSV</Button>
          {can('finance.write') && <>
            <input ref={fileRef} type="file" accept={ACCEPT} multiple className="hidden" onChange={(e) => void upload(e.target.files)} />
            <Button busy={uploading} onClick={() => fileRef.current?.click()}><Upload size={15} /> Déposer des factures</Button>
          </>}
        </>} />
      <ErrorBox message={err ?? d.error} />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Stat label="À valider" value={toValidate} tone={toValidate ? 'warn' : 'default'} onClick={() => setFilter('a_traiter')} />
        <Stat label="Reste à régler" value={fmtEur(unpaid.reduce((s, p) => s + Number(p.amount_ttc ?? 0) - Number(p.amount_paid ?? 0), 0))} sub={`${unpaid.length} facture(s)`} onClick={() => setFilter('impayees')} />
        <Stat label="Échéance dépassée" value={late.length} tone={late.length ? 'alert' : 'good'} sub={late.length ? fmtEur(late.reduce((s, p) => s + Number(p.amount_ttc ?? 0), 0)) : 'Aucun retard'} onClick={() => setFilter('impayees')} />
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex rounded-md border border-beige-400 bg-white p-0.5 text-sm">
          {([['a_traiter', 'À traiter'], ['valide', 'Validées'], ['impayees', 'Non payées'], ['rejete', 'Rejetées'], ['toutes', 'Toutes']] as [Filter, string][]).map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k)} className={`rounded px-3 py-1.5 ${filter === k ? 'bg-nuit text-ivoire' : 'hover:bg-casse'}`}>{l}</button>
          ))}
        </div>
        {filter === 'valide' && <select className="input w-auto" value={year} onChange={(e) => setYear(Number(e.target.value))}>
          {[0, 1, 2, 3].map((i) => new Date().getFullYear() + 1 - i).map((y) => <option key={y}>{y}</option>)}
        </select>}
      </div>
      {d.loading && !d.data ? <Loading /> : d.data?.rows.length === 0 ? <Empty>Aucune facture dans cette liste.</Empty> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivoire text-left text-xs uppercase tracking-wide text-nuit/55">
              <tr><th className="px-3 py-2">Fournisseur</th><th className="px-3">N°</th><th className="px-3">Date</th><th className="px-3">Catégorie</th><th className="px-3 text-right">HT</th><th className="px-3 text-right">TTC</th><th className="px-3">Statut</th><th className="px-3">Paiement</th></tr>
            </thead>
            <tbody className="divide-y divide-beige-200">
              {d.data?.rows.map((r) => (
                <tr key={r.id} className="cursor-pointer hover:bg-casse" onClick={() => setOpenId(r.id)}>
                  <td className="px-3 py-2 font-medium">{r.suppliers?.name ?? <span className="text-nuit/45">À compléter</span>}</td>
                  <td className="px-3 font-mono text-xs">{r.invoice_number ?? '—'}</td>
                  <td className="px-3">{fmtDate(r.invoice_date)}</td>
                  <td className="px-3">{r.expense_categories?.name ?? '—'}</td>
                  <td className="px-3 text-right">{fmtEur(r.amount_ht)}</td>
                  <td className="px-3 text-right">{fmtEur(r.amount_ttc)}</td>
                  <td className="px-3"><Badge className={SI_STATUS[r.status].cls}>{SI_STATUS[r.status].label}</Badge></td>
                  <td className="px-3">{r.status !== 'valide' ? '' : r.paid ? <span className="text-emerald-700">Payée {fmtDate(r.paid_on)}</span>
                    : <span className={r.due_date && r.due_date < today ? 'font-medium text-rose-700' : 'text-amber-800'}>{r.due_date && r.due_date < today ? 'En retard' : Number(r.amount_paid) > 0 ? 'Partiellement payée' : 'À payer'}{Number(r.amount_paid) > 0 ? ` · reste ${fmtEur(Number(r.amount_ttc ?? 0) - Number(r.amount_paid))}` : ''} {r.due_date ? `· échéance ${fmtDate(r.due_date)}` : ''}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-nuit/50">La lecture automatique des factures (OCR) sera branchée en phase 6. Elle proposera les montants, qui resteront toujours à valider par une personne.</p>
      <InvoiceEditor id={openId} onClose={() => setOpenId(null)} onChanged={() => void d.reload()} />
    </>
  )
}

function InvoiceEditor({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const { can } = useAuth()
  const ai = useAiAvailable()
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [reading, setReading] = useState(false)
  const [aiNotes, setAiNotes] = useState<string[] | null>(null)
  const d = useData(async () => {
    if (!id) return null
    const [si, sup, cats, evs, dups] = await Promise.all([
      supabase.from('supplier_invoices').select('*').eq('id', id).single(),
      supabase.from('suppliers').select('id, name, default_category_id').eq('active', true).order('name'),
      supabase.from('expense_categories').select('id, name, behavior').eq('active', true).order('sort_order'),
      supabase.from('events').select('id, title, reference, start_at').in('status', ['option', 'confirme', 'en_cours', 'termine']).order('start_at', { ascending: false }).limit(200),
      supabase.rpc('supplier_invoice_duplicates', { p_id: id }),
    ])
    const row = must(si) as Tables<'supplier_invoices'>
    const url = await supabase.storage.from('supplier-invoices').createSignedUrl(row.file_path, 600)
    return { si: row, suppliers: must(sup), cats: must(cats), events: evs.data ?? [], dups: (dups.data ?? []) as { id: string; invoice_number: string | null; invoice_date: string | null; amount_ttc: number | null; reason: string }[], url: url.data?.signedUrl ?? null }
  }, [id])

  const si = d.data?.si
  const locked = si?.status === 'valide' || si?.status === 'rejete'
  const empty = { supplier_id: '', invoice_number: '', invoice_date: '', due_date: '', ht: '', vat: '', ttc: '', category_id: '', month: '', description: '', event_id: '', payment_method: '', paid: false, paid_on: '', amount_paid: '' }
  const [f, setF] = useState(empty)
  useEffect(() => {
    if (!si) { setF(empty); return }
    setF({
      supplier_id: si.supplier_id ?? '', invoice_number: si.invoice_number ?? '', invoice_date: si.invoice_date ?? '', due_date: si.due_date ?? '',
      ht: amountInput(si.amount_ht), vat: amountInput(si.amount_vat), ttc: amountInput(si.amount_ttc), category_id: si.category_id ?? '',
      month: si.accounting_month?.slice(0, 7) ?? '', description: si.description ?? '', event_id: si.event_id ?? '',
      payment_method: si.payment_method ?? '', paid: si.paid, paid_on: si.paid_on ?? '', amount_paid: Number(si.amount_paid) ? amountInput(Number(si.amount_paid)) : '',
    })
    setErr(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [si?.id, si?.updated_at])

  const ht = parseAmount(f.ht), vat = parseAmount(f.vat), ttc = parseAmount(f.ttc)
  const mismatch = ht !== null && vat !== null && ttc !== null && Math.abs(ht + vat - ttc) > 0.02

  function setSupplier(v: string) {
    const s = d.data?.suppliers.find((x) => x.id === v)
    setF({ ...f, supplier_id: v, category_id: f.category_id || s?.default_category_id || '' })
  }
  function setAmount(k: 'ht' | 'vat' | 'ttc', v: string) {
    const n = { ...f, [k]: v }
    const a = parseAmount(n.ht), b = parseAmount(n.vat), c = parseAmount(n.ttc)
    if (k !== 'ttc' && a !== null && b !== null) n.ttc = amountInput(Math.round((a + b) * 100) / 100)
    else if (k === 'ttc' && a !== null && c !== null && f.vat === '') n.vat = amountInput(Math.round((c - a) * 100) / 100)
    setF(n)
  }

  async function save(): Promise<boolean> {
    if (!si) return false
    if (mismatch) { setErr('HT + TVA ne correspond pas au TTC.'); return false }
    setBusy(true); setErr(null)
    const ttcNow = locked ? Number(si.amount_ttc ?? 0) : Number(ttc ?? 0)
    const paidAmount = f.paid ? ttcNow : Math.min(parseAmount(f.amount_paid) ?? 0, ttcNow || Infinity)
    const patch = locked
      ? { payment_method: f.payment_method || null, paid: f.paid, amount_paid: paidAmount, paid_on: f.paid || paidAmount > 0 ? (f.paid_on || new Date().toISOString().slice(0, 10)) : null }
      : {
        supplier_id: f.supplier_id || null, invoice_number: f.invoice_number.trim() || null, invoice_date: f.invoice_date || null, due_date: f.due_date || null,
        amount_ht: ht, amount_vat: vat, amount_ttc: ttc, category_id: f.category_id || null, accounting_month: f.month ? `${f.month}-01` : null,
        description: f.description || null, event_id: f.event_id || null, payment_method: f.payment_method || null, paid: f.paid, amount_paid: paidAmount,
        paid_on: f.paid || paidAmount > 0 ? (f.paid_on || new Date().toISOString().slice(0, 10)) : null, status: 'a_valider' as Enums<'supplier_invoice_status'>,
      }
    const { error } = await supabase.from('supplier_invoices').update(patch).eq('id', si.id)
    setBusy(false)
    if (error) { setErr(humanError(error)); return false }
    onChanged(); void d.reload(); return true
  }
  async function readWithAi() {
    if (!si) return
    setReading(true); setErr(null); setAiNotes(null)
    try {
      const r = await callAssistant<{ warnings: string[] }>('extract_invoice', { id: si.id })
      setAiNotes(r.warnings)
      onChanged(); await d.reload()
    } catch (e) { setErr((e as Error).message) }
    setReading(false)
  }
  async function validate() {
    if (!si || !(await save())) return
    setBusy(true)
    const { error } = await supabase.rpc('validate_supplier_invoice', { p_id: si.id })
    setBusy(false)
    if (error) setErr(humanError(error)); else { onChanged(); onClose() }
  }
  async function reject() {
    if (!si) return
    const reason = prompt('Motif du rejet (doublon, facture erronée, pas pour nous…)')
    if (!reason) return
    setBusy(true)
    const { error } = await supabase.from('supplier_invoices').update({ status: 'rejete', rejection_reason: reason }).eq('id', si.id)
    setBusy(false)
    if (error) setErr(humanError(error)); else { onChanged(); onClose() }
  }
  async function remove() {
    if (!si || !confirm('Supprimer ce dépôt et son fichier ?')) return
    setBusy(true)
    const { error } = await supabase.from('supplier_invoices').delete().eq('id', si.id)
    if (!error) await supabase.storage.from('supplier-invoices').remove([si.file_path])
    setBusy(false)
    if (error) setErr(humanError(error)); else { onChanged(); onClose() }
  }

  const dis = locked || !can('finance.write')
  return (
    <Modal open={!!id} onClose={onClose} wide title={si ? (si.invoice_number ? `Facture ${si.invoice_number}` : 'Facture à compléter') : 'Facture'}
      footer={si && <>
        {!locked && can('finance.write') && <Button variant="ghost" className="mr-auto text-rose-700" onClick={() => void remove()}>Supprimer</Button>}
        {!locked && can('finance.write') && <Button variant="secondary" busy={busy} onClick={() => void reject()}>Rejeter</Button>}
        {can('finance.write') && si.status !== 'rejete' && <Button variant="secondary" busy={busy} onClick={() => void save()}>{locked ? 'Enregistrer le paiement' : 'Enregistrer'}</Button>}
        {!locked && can('finance.validate') && <Button busy={busy} onClick={() => void validate()}>Valider la facture</Button>}
      </>}>
      {d.loading && !d.data ? <Loading /> : si && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="min-h-[420px] overflow-hidden rounded border border-beige-200 bg-casse">
            {!d.data?.url ? <p className="p-4 text-sm">Fichier indisponible.</p>
              : si.file_mime === 'application/pdf' ? <iframe title="Facture" src={d.data.url} className="h-[70vh] w-full" />
              : si.file_mime.startsWith('image/') ? <img alt="Facture" src={d.data.url} className="w-full" />
              : <a className="block p-4 text-sm underline" href={d.data.url} target="_blank" rel="noreferrer">Ouvrir le fichier XML (Factur-X / UBL)</a>}
          </div>
          <div className="space-y-3">
            <ErrorBox message={err ?? d.error} />
            {ai && !locked && can('finance.write') && (
              <div className="flex flex-wrap items-center gap-2 rounded border border-or/40 bg-or/10 p-2 text-sm">
                <Button variant="gold" busy={reading} onClick={() => void readWithAi()}><Sparkles size={15} /> Lire la facture avec l'IA</Button>
                <span className="text-xs text-nuit/65">Remplit les champs vides ; rien n'est validé sans vous.</span>
              </div>
            )}
            {aiNotes && <div className="rounded border border-beige-400 bg-ivoire p-2 text-sm">{aiNotes.length ? <><b>À vérifier :</b><ul className="ml-4 list-disc">{aiNotes.map((w) => <li key={w}>{w}</li>)}</ul></> : 'Lecture terminée : vérifiez chaque champ avant de valider.'}</div>}
            <div className="flex flex-wrap items-center gap-2"><Badge className={SI_STATUS[si.status].cls}>{SI_STATUS[si.status].label}</Badge>{si.extraction_engine && <span className="text-xs text-nuit/50">pré-rempli par l'IA</span>}
              {si.validated_at && <span className="text-xs text-nuit/55">le {fmtDate(si.validated_at)}</span>}
              {si.rejection_reason && <span className="text-sm text-rose-800">Motif : {si.rejection_reason}</span>}</div>
            {d.data!.dups.length > 0 && (
              <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                <div className="flex items-center gap-1.5 font-medium"><AlertTriangle size={15} /> Doublon possible</div>
                {d.data!.dups.map((x) => <div key={x.id}>{x.reason} : n° {x.invoice_number ?? '—'} du {fmtDate(x.invoice_date)}, {fmtEur(x.amount_ttc)}</div>)}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Fournisseur *" hint="Nouveau fournisseur : CRM › Prestataires">
                <select className="input" disabled={dis} value={f.supplier_id} onChange={(e) => setSupplier(e.target.value)}><option value="">—</option>{d.data?.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
              </Field>
              <Field label="N° de facture *"><input className="input" disabled={dis} value={f.invoice_number} onChange={(e) => setF({ ...f, invoice_number: e.target.value })} /></Field>
              <Field label="Date de facture *"><input className="input" type="date" disabled={dis} value={f.invoice_date} onChange={(e) => setF({ ...f, invoice_date: e.target.value, month: f.month || e.target.value.slice(0, 7) })} /></Field>
              <Field label="Échéance"><input className="input" type="date" disabled={dis} value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></Field>
              <Field label="Montant HT *"><input className="input" inputMode="decimal" disabled={dis} value={f.ht} onChange={(e) => setAmount('ht', e.target.value)} /></Field>
              <Field label="TVA *"><input className="input" inputMode="decimal" disabled={dis} value={f.vat} onChange={(e) => setAmount('vat', e.target.value)} /></Field>
              <Field label="Montant TTC *"><input className={`input ${mismatch ? 'border-rose-500' : ''}`} inputMode="decimal" disabled={dis} value={f.ttc} onChange={(e) => setAmount('ttc', e.target.value)} /></Field>
              <Field label="Catégorie de charge *">
                <select className="input" disabled={dis} value={f.category_id} onChange={(e) => setF({ ...f, category_id: e.target.value })}><option value="">—</option>{d.data?.cats.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.behavior})</option>)}</select>
              </Field>
              <Field label="Mois d'imputation" hint="Par défaut : mois de la facture"><input className="input" type="month" disabled={dis} value={f.month} onChange={(e) => setF({ ...f, month: e.target.value })} /></Field>
              <Field label="Dossier événement (coût affecté)">
                <select className="input" disabled={dis} value={f.event_id} onChange={(e) => setF({ ...f, event_id: e.target.value })}><option value="">Aucun</option>{d.data?.events.map((e) => <option key={e.id} value={e.id}>{e.reference} · {e.title}</option>)}</select>
              </Field>
              <div className="sm:col-span-2"><Field label="Description"><input className="input" disabled={dis} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
            </div>
            {si.status !== 'rejete' && (
              <div className="grid gap-3 border-t border-beige-200 pt-3 sm:grid-cols-3">
                <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" disabled={!can('finance.write')} checked={f.paid} onChange={(e) => setF({ ...f, paid: e.target.checked })} /> Payée</label>
                <Field label="Montant déjà réglé (€ TTC)" hint="Pour un paiement partiel"><input className="input" inputMode="decimal" disabled={!can('finance.write') || f.paid} value={f.paid ? amountInput(Number(si?.amount_ttc ?? 0)) : f.amount_paid} onChange={(e) => setF({ ...f, amount_paid: e.target.value })} /></Field>
                <Field label="Payée le"><input className="input" type="date" disabled={!can('finance.write') || !f.paid} value={f.paid_on} onChange={(e) => setF({ ...f, paid_on: e.target.value })} /></Field>
                <Field label="Mode de paiement"><select className="input" disabled={!can('finance.write')} value={f.payment_method} onChange={(e) => setF({ ...f, payment_method: e.target.value })}><option value="">—</option>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select></Field>
              </div>
            )}
            {locked && si.status === 'valide' && <p className="text-xs text-nuit/55">Facture validée : seuls le paiement et son mode sont modifiables.</p>}
          </div>
        </div>
      )}
    </Modal>
  )
}
