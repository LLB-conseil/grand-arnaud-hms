import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, ImagePlus, Trash2, X } from 'lucide-react'
import { supabase, type Enums, type Tables } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { fmtEur } from '../lib/format'
import { ACTIVITY_LABEL, shrinkPhoto } from '../lib/templates'
import { NATURES } from './QuoteEditor'
import { Badge, Button, Card, Empty, ErrorBox, Field, Loading, Modal } from './ui'

type Tpl = Tables<'quote_templates'>
type Item = { section: string; label: string; description: string; nature: Enums<'revenue_nature'>; per_person: boolean; quantity: string; unit_price_ht: string; vat_rate: string }
const num = (s: string) => Number(s.trim().replace(/\s/g, '').replace(',', '.'))
const show = (n: number) => String(Number(n)).replace('.', ',')
const blank = (): Item => ({ section: '', label: '', description: '', nature: 'prestation', per_person: false, quantity: '1', unit_price_ht: '', vat_rate: '20' })

export default function QuoteTemplates() {
  const [open, setOpen] = useState<string | 'new' | null>(null)
  const d = useData(async () => must(await supabase.from('quote_templates').select('*, quote_template_items(quantity, unit_price_ht, per_person)').order('sort_order').order('name')), [])
  return (
    <Card title="Modèles de devis" actions={<Button onClick={() => setOpen('new')}>Nouveau modèle</Button>}>
      <p className="mb-3 text-sm text-nuit/60">Un modèle remplit d'un coup les prestations, les textes et les photos du devis. Le modifier ne change pas les devis déjà créés.</p>
      <ErrorBox message={d.error} />
      {d.loading && !d.data ? <Loading /> : d.data?.length === 0 ? <Empty>Aucun modèle.</Empty> : (
        <ul className="divide-y divide-beige-200">
          {d.data?.map((t) => {
            const sum = (pp: boolean) => t.quote_template_items.filter((i) => i.per_person === pp).reduce((a, i) => a + Number(i.quantity) * Number(i.unit_price_ht), 0)
            const parts = [sum(false) > 0 && fmtEur(sum(false)), sum(true) > 0 && `${fmtEur(sum(true))} par personne`].filter(Boolean)
            return (
              <li key={t.id}><button className="flex w-full flex-wrap items-center gap-3 py-3 text-left hover:text-or-dark" onClick={() => setOpen(t.id)}>
                <span className="min-w-0 flex-1"><span className="block font-medium">{t.name}</span><span className="block text-sm text-nuit/65">{t.quote_template_items.length} ligne{t.quote_template_items.length > 1 ? 's' : ''}{parts.length ? ` · ${parts.join(' + ')} HT` : ''}{t.photo_paths.length ? ` · ${t.photo_paths.length} photo${t.photo_paths.length > 1 ? 's' : ''}` : ''}</span></span>
                <Badge className="bg-beige-200 text-nuit">{ACTIVITY_LABEL[t.activity]}</Badge>{!t.active && <Badge className="bg-slate-100 text-slate-700">Désactivé</Badge>}
              </button></li>)
          })}
        </ul>
      )}
      {open && <TemplateEditor id={open === 'new' ? null : open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); void d.reload() }} />}
    </Card>
  )
}

export function StoredPhoto({ path, className = '' }: { path: string; className?: string }) {
  const [url, setUrl] = useState('')
  useEffect(() => { let on = true; void supabase.storage.from('branding').createSignedUrl(path, 3600).then(({ data }) => { if (on) setUrl(data?.signedUrl ?? '') }); return () => { on = false } }, [path])
  return url ? <img src={url} alt="" className={className} /> : <div className={`bg-beige-200 ${className}`} />
}

function TemplateEditor({ id, onClose, onSaved }: { id: string | null; onClose: () => void; onSaved: () => void }) {
  const { establishment } = useAuth()
  const [f, setF] = useState<Pick<Tpl, 'name' | 'activity' | 'active' | 'photo_paths'> & Record<'intro_text' | 'commercial_terms' | 'cancellation_terms' | 'payment_terms' | 'deposit_pct' | 'validity_days', string> | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    const empty = { name: '', activity: 'seminaire' as const, active: true, photo_paths: [], intro_text: '', commercial_terms: '', cancellation_terms: '', payment_terms: '', deposit_pct: '30', validity_days: '30' }
    if (!id) { setF(empty); setItems([blank()]); return }
    void (async () => {
      const [t, i] = await Promise.all([supabase.from('quote_templates').select('*').eq('id', id).single(), supabase.from('quote_template_items').select('*').eq('template_id', id).order('sort_order')])
      if (t.error || i.error) { setErr(humanError(t.error ?? i.error)); return }
      const x = t.data
      setF({ name: x.name, activity: x.activity, active: x.active, photo_paths: x.photo_paths, intro_text: x.intro_text ?? '', commercial_terms: x.commercial_terms ?? '', cancellation_terms: x.cancellation_terms ?? '', payment_terms: x.payment_terms ?? '', deposit_pct: show(x.deposit_pct), validity_days: String(x.validity_days) })
      setItems(i.data.map((l) => ({ section: l.section ?? '', label: l.label, description: l.description ?? '', nature: l.nature, per_person: l.per_person, quantity: show(l.quantity), unit_price_ht: show(l.unit_price_ht), vat_rate: show(l.vat_rate) })))
    })()
  }, [id])

  const line = (k: number, v: Partial<Item>) => setItems(items.map((x, i) => (i === k ? { ...x, ...v } : x)))
  const move = (k: number, by: number) => { const a = [...items]; const [x] = a.splice(k, 1); a.splice(k + by, 0, x); setItems(a) }

  async function addPhotos(files: FileList | null) {
    if (!files?.length || !f) return
    setBusy(true); setErr(null)
    const paths = [...f.photo_paths]
    try {
      for (const file of Array.from(files).slice(0, 6 - paths.length)) {
        const path = `devis/${crypto.randomUUID()}.jpg`
        const { error } = await supabase.storage.from('branding').upload(path, await shrinkPhoto(file), { contentType: 'image/jpeg' })
        if (error) throw error
        paths.push(path)
      }
    } catch { setErr("Une photo n'a pas pu être ajoutée. Utilisez une image JPEG ou PNG.") }
    setF({ ...f, photo_paths: paths }); setBusy(false)
  }

  async function save() {
    if (!f || !establishment) return
    const lines = items.filter((i) => i.label.trim() || i.unit_price_ht.trim())
    if (!f.name.trim()) { setErr('Donnez un nom au modèle.'); return }
    if (!lines.length) { setErr('Ajoutez au moins une prestation.'); return }
    const bad = lines.findIndex((i) => !i.label.trim() || i.unit_price_ht.trim() === '' || i.quantity.trim() === '' || i.vat_rate.trim() === '' || [i.unit_price_ht, i.quantity, i.vat_rate].some((x) => !Number.isFinite(num(x)) || num(x) < 0))
    if (bad >= 0) { setErr(`Ligne ${bad + 1} : le libellé, la quantité, le prix HT et la TVA sont obligatoires.`); return }
    if (!(num(f.deposit_pct) >= 0 && num(f.deposit_pct) <= 100) || !(Number.isInteger(num(f.validity_days)) && num(f.validity_days) >= 1 && num(f.validity_days) <= 365)) { setErr("Vérifiez l'acompte (0 à 100 %) et la durée de validité (1 à 365 jours)."); return }
    setBusy(true); setErr(null)
    const { data, error } = await supabase.rpc('save_quote_template', { p: {
      id, establishment_id: establishment.id, name: f.name.trim(), activity: f.activity, active: f.active, photo_paths: f.photo_paths, intro_text: f.intro_text, commercial_terms: f.commercial_terms, cancellation_terms: f.cancellation_terms, payment_terms: f.payment_terms,
      deposit_pct: num(f.deposit_pct), validity_days: num(f.validity_days),
      items: lines.map((i) => ({ section: i.section, label: i.label.trim(), description: i.description, nature: i.nature, per_person: i.per_person, quantity: num(i.quantity), unit_price_ht: num(i.unit_price_ht), vat_rate: num(i.vat_rate) })),
    } })
    setBusy(false)
    if (error || !data) setErr(humanError(error)); else onSaved()
  }

  return (
    <Modal open wide onClose={onClose} title={id ? 'Modifier le modèle' : 'Nouveau modèle'} footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button busy={busy} disabled={!f} onClick={() => void save()}>Enregistrer</Button></>}>
      <ErrorBox message={err} />
      {!f ? (!err && <Loading />) : (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2"><Field label="Nom du modèle"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field></div>
            <Field label="Activité"><select className="input" value={f.activity} onChange={(e) => setF({ ...f, activity: e.target.value as Tpl['activity'] })}>{Object.entries(ACTIVITY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Proposé à l'équipe</label>
          </div>

          <section>
            <h3 className="mb-2 text-lg font-semibold">Prestations</h3>
            <ul className="space-y-3">
              {items.map((i, k) => (
                <li key={k} className="rounded-md border border-beige-200 bg-white p-3">
                  <div className="grid gap-2 sm:grid-cols-6">
                    <div className="sm:col-span-4"><Field label="Libellé"><input className="input" value={i.label} onChange={(e) => line(k, { label: e.target.value })} /></Field></div>
                    <div className="sm:col-span-2"><Field label="Rubrique"><input className="input" value={i.section} onChange={(e) => line(k, { section: e.target.value })} /></Field></div>
                    <div className="sm:col-span-4"><Field label="Détail (facultatif)"><input className="input" value={i.description} onChange={(e) => line(k, { description: e.target.value })} /></Field></div>
                    <div className="sm:col-span-2"><Field label="Type de chiffre d'affaires"><select className="input" value={i.nature} onChange={(e) => line(k, { nature: e.target.value as Item['nature'] })}>{NATURES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field></div>
                    <Field label="Quantité"><input className="input" inputMode="decimal" value={i.quantity} onChange={(e) => line(k, { quantity: e.target.value })} /></Field>
                    <Field label="Prix HT (€)"><input className="input" inputMode="decimal" value={i.unit_price_ht} onChange={(e) => line(k, { unit_price_ht: e.target.value })} /></Field>
                    <Field label="TVA (%)"><input className="input" inputMode="decimal" value={i.vat_rate} onChange={(e) => line(k, { vat_rate: e.target.value })} /></Field>
                    <label className="flex items-end gap-2 pb-2 text-sm sm:col-span-2"><input type="checkbox" checked={i.per_person} onChange={(e) => line(k, { per_person: e.target.checked })} /> Par participant</label>
                    <div className="flex items-end justify-end gap-1">
                      <button type="button" className="rounded p-2 hover:bg-casse disabled:opacity-30" aria-label={`Monter la ligne ${k + 1}`} disabled={k === 0} onClick={() => move(k, -1)}><ArrowUp size={15} /></button>
                      <button type="button" className="rounded p-2 hover:bg-casse disabled:opacity-30" aria-label={`Descendre la ligne ${k + 1}`} disabled={k === items.length - 1} onClick={() => move(k, 1)}><ArrowDown size={15} /></button>
                      <button type="button" className="rounded p-2 text-rose-700 hover:bg-rose-50" aria-label={`Supprimer la ligne ${k + 1}`} onClick={() => setItems(items.filter((_, z) => z !== k))}><Trash2 size={15} /></button>
                    </div>
                  </div>
                </li>))}
            </ul>
            <Button className="mt-3" variant="secondary" onClick={() => setItems([...items, { ...blank(), section: items[items.length - 1]?.section ?? '' }])}>Ajouter une ligne</Button>
          </section>

          <section className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field label="Présentation (en tête du devis)"><textarea className="input min-h-[90px]" value={f.intro_text} onChange={(e) => setF({ ...f, intro_text: e.target.value })} /></Field></div>
            <Field label="Acompte à la signature (%)"><input className="input" inputMode="decimal" value={f.deposit_pct} onChange={(e) => setF({ ...f, deposit_pct: e.target.value })} /></Field>
            <Field label="Validité du devis (jours)"><input className="input" inputMode="numeric" value={f.validity_days} onChange={(e) => setF({ ...f, validity_days: e.target.value })} /></Field>
            {([['commercial_terms', 'Conditions commerciales'], ['cancellation_terms', "Conditions d'annulation"], ['payment_terms', 'Modalités de paiement']] as const).map(([k, l]) => <Field key={k} label={l}><textarea className="input min-h-[80px]" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>)}
          </section>

          <section>
            <h3 className="mb-1 text-lg font-semibold">Photos ({f.photo_paths.length} sur 6)</h3>
            <p className="mb-2 text-sm text-nuit/60">Elles forment une page à la fin du PDF.</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {f.photo_paths.map((p) => (
                <div key={p} className="relative"><StoredPhoto path={p} className="aspect-[4/3] w-full rounded-md object-cover" />
                  <button type="button" aria-label="Retirer la photo" className="absolute right-1 top-1 rounded-full bg-white p-1 shadow" onClick={() => setF({ ...f, photo_paths: f.photo_paths.filter((x) => x !== p) })}><X size={14} /></button></div>))}
              {f.photo_paths.length < 6 && <label className="flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-dashed border-beige-600 text-sm hover:bg-casse"><ImagePlus size={20} /> Ajouter
                <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" disabled={busy} onChange={(e) => { void addPhotos(e.target.files); e.target.value = '' }} /></label>}
            </div>
          </section>
        </div>
      )}
    </Modal>
  )
}
