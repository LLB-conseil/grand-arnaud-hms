import { useEffect, useState } from 'react'
import { Mail, Printer, Sparkles, Trash2 } from 'lucide-react'
import { callAssistant, useAiAvailable } from '../lib/ai'
import { supabase, type Enums, type Tables } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { fmtDate, fmtEur, todayISO } from '../lib/format'
import { QUOTE_STATUS, UNIT_LABEL } from '../lib/events'
import { Badge, Button, ErrorBox, Field, Loading, Modal } from './ui'
import SendQuote, { OnlineAcceptance, QuoteEmails } from './SendQuote'
import type { MailKind } from '../lib/mail'

type Quote = Tables<'quotes'>
type Item = Tables<'quote_items'>
type Nature = Enums<'revenue_nature'>

export const NATURES: [Nature, string][] = [
  ['location_espace', 'Location espace'], ['privatisation', 'Privatisation'], ['restauration', 'Restauration'], ['boissons', 'Boissons'],
  ['petit_dejeuner', 'Petit-déjeuner'], ['hebergement', 'Hébergement'], ['materiel', 'Matériel'], ['activite', 'Activité'],
  ['prestation', 'Prestation'], ['taxe_sejour', 'Taxe de séjour'], ['frais', 'Frais'], ['autre', 'Autre'],
]

interface CatalogItem { id: string; name: string; reference: string; unit: string; vat_rate: number; catalog_categories: { name: string; revenue_nature: string } | null }

export default function QuoteEditor({ quoteId, onClose, onChanged, onOpenQuote }:
  { quoteId: string | null; onClose: () => void; onChanged: () => void; onOpenQuote: (id: string) => void }) {
  const { can } = useAuth()
  const [q, setQ] = useState<Quote | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [catalog, setCatalog] = useState<CatalogItem[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [add, setAdd] = useState({ item: '', label: '', qty: '1', price: '', vat: '20', nature: 'prestation' as Nature, section: '' })
  const canWrite = can('quotes.write')
  const draft = q?.status === 'brouillon'
  const ai = useAiAvailable() && canWrite && draft
  const [drafting, setDrafting] = useState(false)
  const [mail, setMail] = useState<MailKind | null>(null)
  const [sent, setSent] = useState<string | null>(null)
  const [mailTick, setMailTick] = useState(0)

  async function draftIntro() {
    if (!q) return
    if (q.intro_text && !confirm('Remplacer la présentation actuelle par une proposition de l\'IA ?')) return
    setDrafting(true); setError(null)
    try {
      const r = await callAssistant<{ text: string }>('draft_quote_intro', { id: q.id })
      if (r.text) saveHeader({ intro_text: r.text })
    } catch (e) { setError((e as Error).message) }
    setDrafting(false)
  }

  async function load(id: string) {
    const [qq, it, cat] = await Promise.all([
      supabase.from('quotes').select('*').eq('id', id).single(),
      supabase.from('quote_items').select('*').eq('quote_id', id).order('sort_order').order('id'),
      supabase.from('catalog_items').select('id, name, reference, unit, vat_rate, catalog_categories(name, revenue_nature)').eq('active', true).order('name'),
    ])
    if (qq.error) { setError(humanError(qq.error)); return }
    setQ(qq.data); setItems(it.data ?? []); setCatalog((cat.data ?? []) as CatalogItem[])
  }
  useEffect(() => { setError(null); setSent(null); setMail(null); setQ(null); if (quoteId) void load(quoteId) }, [quoteId])

  async function run<T>(p: PromiseLike<{ data: T; error: unknown }>, after?: (d: T) => void) {
    setBusy(true); setError(null)
    const { data, error } = await p
    setBusy(false)
    if (error) { setError(humanError(error)); return }
    after?.(data)
    if (quoteId) await load(quoteId)
    onChanged()
  }

  async function pickCatalog(id: string) {
    const it = catalog.find((c) => c.id === id)
    if (!it) { setAdd({ ...add, item: '' }); return }
    const { data } = await supabase.rpc('catalog_price', { p_item: id, p_price_list_code: q?.price_list_code ?? 'standard', p_date: todayISO() })
    setAdd({ item: id, label: it.name, qty: '1', price: data != null ? String(data) : '', vat: String(it.vat_rate),
      nature: (it.catalog_categories?.revenue_nature ?? 'prestation') as Nature, section: it.catalog_categories?.name ?? '' })
  }

  function addLine() {
    if (!q || !add.label.trim() || add.price === '') { setError('Indiquez au moins un libellé et un prix HT.'); return }
    void run(supabase.from('quote_items').insert({
      quote_id: q.id, item_id: add.item || null, label: add.label.trim(), section: add.section || null, nature: add.nature,
      quantity: Number(add.qty.replace(',', '.')) || 0, unit_price_ht: Number(add.price.replace(',', '.')) || 0,
      vat_rate: Number(add.vat.replace(',', '.')) || 0, sort_order: items.length + 1,
      unit: catalog.find((c) => c.id === add.item)?.unit ?? null,
    }), () => setAdd({ item: '', label: '', qty: '1', price: '', vat: add.vat, nature: add.nature, section: add.section }))
  }

  function updateItem(it: Item, patch: Partial<Item>) {
    void run(supabase.from('quote_items').update(patch).eq('id', it.id))
  }

  function saveHeader(patch: Partial<Quote>) {
    if (!q) return
    void run(supabase.from('quotes').update(patch).eq('id', q.id))
  }

  const sections = Array.from(new Set(items.map((i) => i.section ?? 'Prestations')))
  const vatBreakdown = Object.entries(items.reduce<Record<string, number>>((acc, i) => {
    acc[i.vat_rate] = (acc[i.vat_rate] ?? 0) + Number(i.line_ht ?? 0); return acc
  }, {}))

  return (<>
    <Modal open={!!quoteId} onClose={mail ? () => {} : onClose} wide title={q ? `Devis ${q.number ?? '(brouillon)'} · v${q.version}` : 'Devis'}
      footer={q && <>
        <a href={`/imprimer/devis/${q.id}`} target="_blank" rel="noreferrer"><Button variant="ghost"><Printer size={15} /> Imprimer / PDF</Button></a>
        {canWrite && draft && q.origin !== 'labevent' && <Button variant="gold" disabled={busy || items.length === 0} onClick={() => setMail('devis')}><Mail size={15} /> Envoyer par e-mail</Button>}
        {canWrite && draft && <Button variant="secondary" busy={busy} disabled={items.length === 0}
          onClick={() => { if (confirm("Vous avez envoyé ce devis autrement (courrier, remise en main propre) ? Il recevra son numéro définitif et ne pourra plus être modifié (une nouvelle version restera possible).")) void run(supabase.rpc('mark_quote_sent', { p_quote: q.id })) }}>Déjà transmis</Button>}
        {canWrite && q.status === 'envoye' && <>
          {q.origin !== 'labevent' && <Button variant="gold" disabled={busy} onClick={() => setMail('relance')}><Mail size={15} /> Relancer</Button>}
          <Button variant="secondary" busy={busy} onClick={() => void run(supabase.rpc('revise_quote', { p_quote: q.id }), (id) => onOpenQuote(id as string))}>Nouvelle version</Button>
          <Button variant="secondary" busy={busy} onClick={() => { if (confirm('Le client refuse ce devis ?')) void run(supabase.from('quotes').update({ status: 'refuse' }).eq('id', q.id)) }}>Refusé</Button>
          <Button busy={busy} onClick={() => { if (confirm("Le client accepte le devis ? Le dossier passera en « confirmé », les espaces seront bloqués, la checklist et l'échéancier seront créés.")) void run(supabase.rpc('accept_quote', { p_quote: q.id, p_signature_provider: 'manuel' })) }}>Accepté par le client</Button>
        </>}
        <Button variant="secondary" onClick={onClose}>Fermer</Button>
      </>}>
      {!q ? (error ? <ErrorBox message={error} /> : <Loading />) : (
        <div className="space-y-5">
          <ErrorBox message={error} />
          {q.origin === 'labevent' && <p className="rounded-md bg-sky-50 px-3 py-2 text-sm text-sky-900">Ce devis vient de LabEvent. Envoyez-le et modifiez-le dans LabEvent ; mettez seulement son statut à jour ici.</p>}
          {sent && <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{sent}</p>}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge className={QUOTE_STATUS[q.status].cls}>{QUOTE_STATUS[q.status].label}</Badge>
            {q.sent_at && <span className="text-nuit/60">Envoyé le {fmtDate(q.sent_at)}</span>}
            {q.accepted_at && <span className="text-nuit/60">· Accepté le {fmtDate(q.accepted_at)}</span>}
            {!draft && <span className="text-nuit/60">· Document figé : toute modification passe par une nouvelle version.</span>}
          </div>

          <fieldset disabled={!draft || !canWrite} className="grid gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2"><Field label="Titre"><input className="input" defaultValue={q.title ?? ''} onBlur={(e) => e.target.value !== (q.title ?? '') && saveHeader({ title: e.target.value || null })} /></Field></div>
            <Field label="Valable jusqu'au"><input className="input" type="date" defaultValue={q.valid_until ?? ''} onBlur={(e) => e.target.value !== (q.valid_until ?? '') && saveHeader({ valid_until: e.target.value || null })} /></Field>
            <Field label="Grille tarifaire" hint="Pour les prochaines lignes du catalogue">
              <select className="input" value={q.price_list_code} onChange={(e) => saveHeader({ price_list_code: e.target.value })}>
                {['standard', 'mariage', 'seminaire', 'pro', 'particulier', 'haute_saison', 'basse_saison', 'weekend', 'semaine'].map((c) => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}
              </select>
            </Field>
            <Field label="Remise globale (%)"><input className="input" inputMode="decimal" defaultValue={q.global_discount_pct} onBlur={(e) => Number(e.target.value.replace(',', '.')) !== Number(q.global_discount_pct) && saveHeader({ global_discount_pct: Number(e.target.value.replace(',', '.')) || 0 })} /></Field>
            <Field label="Acompte à la signature (%)"><input className="input" inputMode="decimal" defaultValue={q.deposit_pct} onBlur={(e) => Number(e.target.value.replace(',', '.')) !== Number(q.deposit_pct) && saveHeader({ deposit_pct: Number(e.target.value.replace(',', '.')) || 0 })} /></Field>
            <div className="sm:col-span-4"><Field label="Présentation (en tête du devis)">
              <textarea key={q.intro_text ?? ''} className="input min-h-[60px]" defaultValue={q.intro_text ?? ''} onBlur={(e) => e.target.value !== (q.intro_text ?? '') && saveHeader({ intro_text: e.target.value || null })} />
              {ai && <div className="mt-1 flex items-center gap-2 text-xs">
                <button type="button" disabled={drafting} className="flex items-center gap-1 font-medium text-or-dark hover:underline disabled:opacity-50" onClick={() => void draftIntro()}><Sparkles size={13} /> {drafting ? 'Rédaction…' : 'Proposer une présentation (IA)'}</button>
                <span className="text-nuit/50">Le texte proposé remplace l'actuel ; modifiez-le librement.</span>
              </div>}
            </Field></div>
          </fieldset>

          {/* Lignes */}
          <div className="overflow-x-auto rounded-md border border-beige-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-ivoire text-left text-xs uppercase tracking-wide text-nuit/55">
                <tr><th className="px-2 py-2">Prestation</th><th className="px-2 py-2 w-20 text-right">Qté</th><th className="px-2 py-2 w-28 text-right">PU HT</th><th className="px-2 py-2 w-20 text-right">Remise %</th><th className="px-2 py-2 w-20 text-right">TVA %</th><th className="px-2 py-2 w-28 text-right">Total HT</th><th className="w-8" /></tr>
              </thead>
              {sections.map((sec) => (
                <tbody key={sec} className="divide-y divide-beige-200">
                  <tr><td colSpan={7} className="bg-casse px-2 py-1 text-xs font-semibold uppercase tracking-wide text-nuit/60">{sec}</td></tr>
                  {items.filter((i) => (i.section ?? 'Prestations') === sec).map((i) => (
                    <tr key={i.id}>
                      <td className="px-2 py-1.5">{draft && canWrite
                        ? <input className="input py-1" defaultValue={i.label} onBlur={(e) => e.target.value !== i.label && e.target.value.trim() && updateItem(i, { label: e.target.value.trim() })} />
                        : <>{i.label}{i.unit && <span className="text-xs text-nuit/50"> / {UNIT_LABEL[i.unit] ?? i.unit}</span>}</>}</td>
                      {(['quantity', 'unit_price_ht', 'discount_pct', 'vat_rate'] as const).map((col) => (
                        <td key={col} className="px-2 py-1.5 text-right">{draft && canWrite
                          ? <input className="input py-1 text-right" inputMode="decimal" defaultValue={i[col]} onBlur={(e) => Number(e.target.value.replace(',', '.')) !== Number(i[col]) && updateItem(i, { [col]: Number(e.target.value.replace(',', '.')) || 0 })} />
                          : col === 'unit_price_ht' ? fmtEur(i[col]) : Number(i[col])}</td>
                      ))}
                      <td className="px-2 py-1.5 text-right font-medium">{fmtEur(i.line_ht)}</td>
                      <td className="px-1">{draft && canWrite && <button aria-label="Supprimer la ligne" className="rounded p-1 text-rose-700 hover:bg-rose-50" onClick={() => void run(supabase.from('quote_items').delete().eq('id', i.id))}><Trash2 size={14} /></button>}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
            {items.length === 0 && <p className="py-4 text-center text-sm text-nuit/50">Aucune ligne. Ajoutez des prestations ci-dessous.</p>}
          </div>

          {draft && canWrite && (
            <div className="rounded-md border border-dashed border-beige-400 p-3">
              <div className="grid gap-2 sm:grid-cols-6">
                <select className="input sm:col-span-2" value={add.item} onChange={(e) => void pickCatalog(e.target.value)}>
                  <option value="">— Ligne libre ou choisir au catalogue —</option>
                  {catalog.map((c) => <option key={c.id} value={c.id}>{c.catalog_categories?.name} · {c.name}</option>)}
                </select>
                <input className="input sm:col-span-2" placeholder="Libellé *" value={add.label} onChange={(e) => setAdd({ ...add, label: e.target.value })} />
                <input className="input" placeholder="Rubrique" value={add.section} onChange={(e) => setAdd({ ...add, section: e.target.value })} />
                <select className="input" value={add.nature} onChange={(e) => setAdd({ ...add, nature: e.target.value as Nature })}>
                  {NATURES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
                <input className="input" placeholder="Qté" inputMode="decimal" value={add.qty} onChange={(e) => setAdd({ ...add, qty: e.target.value })} />
                <input className="input" placeholder="PU HT *" inputMode="decimal" value={add.price} onChange={(e) => setAdd({ ...add, price: e.target.value })} />
                <input className="input" placeholder="TVA %" inputMode="decimal" value={add.vat} onChange={(e) => setAdd({ ...add, vat: e.target.value })} />
                <Button className="sm:col-span-3" variant="secondary" busy={busy} onClick={addLine}>Ajouter la ligne</Button>
              </div>
              {add.item && add.price === '' && <p className="mt-1 text-xs text-amber-700">Aucun prix enregistré au catalogue pour cette grille : saisissez-le.</p>}
            </div>
          )}

          {/* Totaux */}
          <div className="ml-auto w-full max-w-xs space-y-1 text-sm">
            {Number(q.global_discount_pct) > 0 && <div className="flex justify-between text-nuit/60"><span>Remise globale</span><span>{Number(q.global_discount_pct)} %</span></div>}
            <div className="flex justify-between"><span>Total HT</span><span>{fmtEur(q.total_ht)}</span></div>
            {vatBreakdown.map(([rate, base]) => <div key={rate} className="flex justify-between text-xs text-nuit/60"><span>Base TVA {Number(rate)} % (avant remise)</span><span>{fmtEur(base)}</span></div>)}
            <div className="flex justify-between"><span>TVA</span><span>{fmtEur(q.total_vat)}</span></div>
            <div className="flex justify-between border-t border-beige-200 pt-1 text-base font-semibold"><span>Total TTC</span><span>{fmtEur(q.total_ttc)}</span></div>
            {Number(q.deposit_pct) > 0 && <div className="flex justify-between text-nuit/60"><span>Acompte {Number(q.deposit_pct)} %</span><span>{fmtEur(Math.round(Number(q.total_ttc) * Number(q.deposit_pct)) / 100)}</span></div>}
          </div>

          <fieldset disabled={!draft || !canWrite} className="grid gap-3 sm:grid-cols-3">
            <Field label="Conditions commerciales"><textarea className="input min-h-[80px]" defaultValue={q.commercial_terms ?? ''} onBlur={(e) => e.target.value !== (q.commercial_terms ?? '') && saveHeader({ commercial_terms: e.target.value || null })} /></Field>
            <Field label="Conditions d'annulation"><textarea className="input min-h-[80px]" defaultValue={q.cancellation_terms ?? ''} onBlur={(e) => e.target.value !== (q.cancellation_terms ?? '') && saveHeader({ cancellation_terms: e.target.value || null })} /></Field>
            <Field label="Modalités de paiement"><textarea className="input min-h-[80px]" defaultValue={q.payment_terms ?? ''} onBlur={(e) => e.target.value !== (q.payment_terms ?? '') && saveHeader({ payment_terms: e.target.value || null })} /></Field>
          </fieldset>
          <OnlineAcceptance quote={q} canWrite={canWrite} onError={setError} />
          <QuoteEmails quoteId={q.id} tick={mailTick} />
        </div>
      )}
    </Modal>
    {q && mail && <SendQuote quote={q} kind={mail} onClose={() => { setMail(null); setMailTick((t) => t + 1); void load(q.id); onChanged() }}
      onSent={(m) => { setMail(null); setSent(m); setMailTick((t) => t + 1); void load(q.id); onChanged() }} />}
  </>)
}
