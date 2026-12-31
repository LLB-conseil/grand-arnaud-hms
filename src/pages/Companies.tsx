import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, Search } from 'lucide-react'
import { supabase, type Tables } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { must, useData } from '../lib/useData'
import { frVat, searchCompanies, validSiret, type Found } from '../lib/companies'
import { Badge, Button, Empty, ErrorBox, Field, Loading, Modal, PageHeader } from '../components/ui'

type Company = Tables<'companies'>
const missing = (c: Company) => [c.country === 'FR' && !c.siret && 'SIRET', c.country !== 'FR' && !c.vat_number && 'n° de TVA', !(c.address_line && c.postal_code && c.city) && 'adresse'].filter(Boolean) as string[]

/** Sociétés clientes : identité nécessaire aux devis et aux factures électroniques. */
export default function Companies() {
  const { can, establishment } = useAuth()
  const write = can('crm.write') || can('guests.write')
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState('')
  const [only, setOnly] = useState(false)
  const [edit, setEdit] = useState<{ open: boolean; c?: Company }>({ open: false })
  const d = useData(async () => must(await supabase.from('companies').select('*').order('name')) as Company[], [])
  const wanted = params.get('id')
  useEffect(() => { const c = wanted && d.data?.find((x) => x.id === wanted); if (c) { setEdit({ open: true, c }); setParams({}, { replace: true }) } }, [wanted, d.data, setParams])
  const todo = (d.data ?? []).filter((c) => missing(c).length).length
  const rows = (d.data ?? []).filter((c) => (!only || missing(c).length) && `${c.name} ${c.siret ?? ''} ${c.city ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <>
      <PageHeader title="Sociétés" subtitle="Clients professionnels : identité utilisée sur les devis et les factures"
        actions={write && <Button onClick={() => setEdit({ open: true })}><Plus size={16} /> Nouvelle société</Button>} />
      <ErrorBox message={d.error} />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1"><Search size={15} className="absolute left-3 top-2.5 text-nuit/40" /><input className="input pl-9" placeholder="Nom, SIRET ou ville…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> À compléter ({todo})</label>
      </div>
      {d.loading && !d.data ? <Loading /> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-beige-200 bg-ivoire text-left text-xs uppercase tracking-wide text-nuit/55"><tr><th className="px-3 py-2">Société</th><th className="px-3 py-2">SIRET</th><th className="px-3 py-2">Ville</th><th className="px-3 py-2">E-mail de facturation</th><th className="px-3 py-2" /></tr></thead>
            <tbody className="divide-y divide-beige-200">
              {rows.map((c) => (
                <tr key={c.id} className="cursor-pointer hover:bg-casse" onClick={() => setEdit({ open: true, c })}>
                  <td className="px-3 py-2"><button type="button" className="text-left font-medium">{c.name}</button></td>
                  <td className="px-3 py-2 font-mono text-xs">{c.siret ?? '—'}</td>
                  <td className="px-3 py-2">{c.city ?? '—'}{c.country !== 'FR' ? ` (${c.country})` : ''}</td>
                  <td className="px-3 py-2">{c.billing_email ?? '—'}</td>
                  <td className="px-3 py-2 text-right">{missing(c).length > 0 && <Badge className="bg-amber-100 text-amber-900">manque : {missing(c).join(', ')}</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <Empty>Aucune société.</Empty>}
        </div>
      )}
      {establishment && edit.open && <CompanyEditor key={edit.c?.id ?? 'new'} company={edit.c} establishmentId={establishment.id} canWrite={write} onClose={() => setEdit({ open: false })} onSaved={() => { setEdit({ open: false }); void d.reload() }} />}
    </>
  )
}

function CompanyEditor({ company, establishmentId, canWrite, onClose, onSaved }: { company?: Company; establishmentId: string; canWrite: boolean; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: company?.name ?? '', siret: company?.siret ?? '', vat_number: company?.vat_number ?? '', address_line: company?.address_line ?? '', postal_code: company?.postal_code ?? '', city: company?.city ?? '',
    country: company?.country ?? 'FR', billing_email: company?.billing_email ?? '', phone: company?.phone ?? '', notes: company?.notes ?? '' })
  const [q, setQ] = useState(company && !company.siret ? company.name : '')
  const [found, setFound] = useState<Found[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const fr = f.country.trim().toUpperCase() === 'FR' || !f.country.trim()
  const bad = fr && f.siret.trim() !== '' && !validSiret(f.siret)

  async function search() {
    if (q.trim().length < 3) { setNote('Tapez au moins 3 lettres.'); return }
    setSearching(true); setNote(null); setFound(null)
    try { const r = await searchCompanies(q); setFound(r); if (!r.length) setNote("Aucune entreprise trouvée : essayez le nom exact ou le SIRET.") } catch { setNote("L'annuaire officiel ne répond pas. Vous pouvez saisir les informations à la main.") }
    setSearching(false)
  }
  function take(x: Found) {
    setF({ ...f, name: f.name.trim() || x.name, siret: x.siret, vat_number: frVat(x.siren), address_line: x.address, postal_code: x.postal, city: x.city, country: 'FR' })
    setFound(null); setNote(`Rempli avec ${x.name}. Vérifiez avant d'enregistrer.`)
  }
  async function save() {
    if (!f.name.trim()) { setError('Le nom est obligatoire.'); return }
    if (bad) { setError("Ce SIRET n'est pas valide : vérifiez les 14 chiffres."); return }
    setBusy(true); setError(null)
    const row = { ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim() || null])), name: f.name.trim(), country: f.country.trim().toUpperCase() || 'FR' }
    const { error: e } = company ? await supabase.from('companies').update(row).eq('id', company.id) : await supabase.from('companies').insert({ ...row, establishment_id: establishmentId, kind: 'entreprise' })
    setBusy(false)
    if (e) setError(humanError(e)); else onSaved()
  }

  return (
    <Modal open wide onClose={onClose} title={company ? company.name : 'Nouvelle société'}
      footer={<><Button variant="secondary" onClick={onClose}>Fermer</Button>{canWrite && <Button busy={busy} onClick={() => void save()}>Enregistrer</Button>}</>}>
      <fieldset disabled={!canWrite} className="space-y-4">
        <ErrorBox message={error} />
        {canWrite && (
          <div className="rounded-md bg-white p-3">
            <Field label="Rechercher dans l'annuaire officiel des entreprises françaises">
              <div className="flex gap-2"><input className="input" placeholder="Nom ou SIRET" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void search() } }} />
                <Button type="button" variant="secondary" busy={searching} onClick={() => void search()}>Rechercher</Button></div>
            </Field>
            {note && <p role="status" className="mt-2 text-sm text-nuit/70">{note}</p>}
            {found && found.length > 0 && (
              <ul className="mt-2 max-h-60 divide-y divide-beige-200 overflow-y-auto rounded border border-beige-200 text-sm">
                {found.map((x) => (
                  <li key={x.siret}><button type="button" disabled={!x.active} className="w-full px-3 py-2 text-left hover:bg-casse disabled:opacity-50" onClick={() => take(x)}>
                    <span className="font-medium">{x.name}</span>{x.seat && <span className="ml-2 text-xs text-nuit/55">siège</span>}{!x.active && <span className="ml-2 text-xs text-rose-700">fermée</span>}
                    <span className="block text-xs text-nuit/60">{x.siret} · {[x.address, `${x.postal} ${x.city}`].filter(Boolean).join(', ')}</span>
                  </button></li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nom *"><input className="input" value={f.name} onChange={set('name')} /></Field>
          <Field label={fr ? 'SIRET (ou SIREN)' : 'N° d\'enregistrement'}><input className={`input ${bad ? 'border-rose-400' : ''}`} value={f.siret} onChange={(e) => { const v = e.target.value; setF({ ...f, siret: v, vat_number: fr && validSiret(v) && !f.vat_number ? frVat(v) : f.vat_number }) }} />{bad && <span className="mt-1 block text-xs text-rose-700">Numéro incomplet ou erroné.</span>}</Field>
          <Field label="N° TVA"><input className="input" value={f.vat_number} onChange={set('vat_number')} /></Field>
          <Field label="E-mail de facturation"><input className="input" type="email" value={f.billing_email} onChange={set('billing_email')} /></Field>
          <div className="sm:col-span-2"><Field label="Adresse de facturation"><input className="input" value={f.address_line} onChange={set('address_line')} /></Field></div>
          <Field label="Code postal"><input className="input" value={f.postal_code} onChange={set('postal_code')} /></Field>
          <Field label="Ville"><input className="input" value={f.city} onChange={set('city')} /></Field>
          <Field label="Pays" hint="Deux lettres : FR, BE, DE…"><input className="input" maxLength={2} value={f.country} onChange={set('country')} /></Field>
          <Field label="Téléphone"><input className="input" value={f.phone} onChange={set('phone')} /></Field>
        </div>
      </fieldset>
    </Modal>
  )
}
