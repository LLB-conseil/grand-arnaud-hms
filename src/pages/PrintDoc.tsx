import type { ReactNode } from 'react'
import { useParams } from 'react-router-dom'
import { supabase, type Tables } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { must, useData } from '../lib/useData'
import { fmtDate, fmtEur } from '../lib/format'
import { INVOICE_KIND, SPACE_USAGE, contactName, fmtDateTime } from '../lib/events'
import { guestName } from '../lib/refdata'
import { LEGAL_NOTES } from '../lib/invoiceFile'
import { ErrorBox, Loading } from '../components/ui'
import { ReportView, type DayReport } from './DayClose'

type Line = { label: string; section?: string | null; quantity: number; unit_price_ht: number; discount_pct: number; vat_rate: number; line_ht: number | null; line_ttc?: number | null; service_date?: string | null }
type Party = Record<string, string | null | undefined>

/** Documents imprimables (Imprimer → Enregistrer au format PDF dans le navigateur). */
export default function PrintDoc() {
  const { kind, id } = useParams<{ kind: string; id: string }>()
  const { establishment } = useAuth()
  const d = useData(async () => {
    if (kind === 'devis') {
      const q = must(await supabase.from('quotes').select('*, contacts(*), companies(*), events(reference, title, start_at, guests_count)').eq('id', id!).single())
      const items = must(await supabase.from('quote_items').select('*').eq('quote_id', id!).order('sort_order'))
      return { kind: 'devis' as const, q, items }
    }
    if (kind === 'facture') {
      const inv = must(await supabase.from('invoices').select('*, guests(*), contacts(*), companies(*), reservations(number, arrival_date, departure_date), events(reference, title, start_at)').eq('id', id!).single())
      const items = must(await supabase.from('invoice_items').select('*').eq('invoice_id', id!).order('sort_order'))
      return { kind: 'facture' as const, inv, items }
    }
    if (kind === 'rooming') {
      const group = must(await supabase.from('groups').select('*').eq('id', id!).single())
      const rows = must(await supabase.from('v_rooming_list').select('*').eq('group_id', id!).neq('status', 'annulee').order('room_number'))
      return { kind: 'rooming' as const, group, rows }
    }
    if (kind === 'cloture') {
      const c = must(await supabase.from('day_closures').select('*').eq('id', id!).single())
      return { kind: 'cloture' as const, c }
    }
    const sheet = must(await supabase.from('event_function_sheets').select('*').eq('event_id', id!).order('version', { ascending: false }).limit(1).maybeSingle())
    return { kind: 'fiche' as const, sheet }
  }, [kind, id])

  if (d.loading && !d.data) return <div className="p-8"><Loading /></div>
  if (d.error) return <div className="p-8"><ErrorBox message={d.error} /></div>
  const x = d.data!
  const est = establishment

  const seller: Party = x.kind === 'facture' && x.inv.seller_snapshot ? x.inv.seller_snapshot as Party : {
    raison_sociale: est?.legal_name ?? est?.name, adresse: est?.address_line, cp: est?.postal_code, ville: est?.city,
    siret: est?.siret, tva: est?.vat_number, mentions: est?.invoice_legal_mentions,
  }

  return (
    <div className="min-h-screen bg-casse print:bg-white">
      <style>{'@page { size: A4; margin: 14mm } @media print { .no-print { display: none !important } body { background: white } }'}</style>
      <div className="no-print sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-beige-200 bg-ivoire px-6 py-3">
        <span className="text-sm text-nuit/70">Aperçu avant impression. Pour un PDF : Imprimer, puis « Enregistrer au format PDF ».</span>
        <button onClick={() => window.print()} className="rounded-md bg-nuit px-4 py-2 text-sm font-medium text-ivoire">Imprimer / PDF</button>
      </div>
      <article className="mx-auto my-6 max-w-[210mm] bg-white p-10 text-[12.5px] leading-relaxed text-nuit shadow print:my-0 print:p-0 print:shadow-none">
        <header className="mb-8 flex items-start justify-between border-b-2 border-or pb-5">
          <div>
            <div className="font-serif text-3xl font-semibold tracking-wide">{est?.name?.toUpperCase() ?? 'CHÂTEAU GRAND ARNAUD'}</div>
            <div className="mt-1 text-xs text-nuit/70">
              {[seller.raison_sociale !== est?.name ? seller.raison_sociale : null, seller.adresse, [seller.cp, seller.ville].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}
              {est?.phone && <> · {est.phone}</>}{est?.email && <> · {est.email}</>}
            </div>
            {(seller.siret || seller.tva) && <div className="text-xs text-nuit/60">{seller.siret && `SIRET ${seller.siret}`}{seller.tva && ` · TVA ${seller.tva}`}</div>}
          </div>
          {(x.kind === 'devis' || x.kind === 'facture') && <DocTitle x={x} />}
          {x.kind === 'rooming' && <div className="text-right"><div className="font-serif text-2xl font-semibold">Rooming list</div><div className="text-xs text-nuit/60">éditée le {fmtDate(new Date().toISOString())}</div></div>}
        </header>

        {x.kind === 'devis' && <QuoteBody q={x.q} items={x.items as Line[]} />}
        {x.kind === 'facture' && <InvoiceBody inv={x.inv} items={x.items as Line[]} seller={seller} />}
        {x.kind === 'rooming' && (
          <section>
            <h2 className="mb-1 font-serif text-xl font-semibold">{x.group.name}</h2>
            <p className="mb-4 text-nuit/70">Du {fmtDate(x.group.arrival_date)} au {fmtDate(x.group.departure_date)} · {x.rows.length} suite(s) nominative(s) sur {x.group.rooms_blocked} bloquée(s){x.group.cutoff_date ? ` · noms attendus avant le ${fmtDate(x.group.cutoff_date)}` : ''}</p>
            <table className="w-full border-collapse text-left">
              <thead><tr className="border-b-2 border-nuit/70 text-xs uppercase tracking-wide"><th className="py-1.5">Suite</th><th>Occupants</th><th>Arrivée</th><th>Départ</th><th>Pers.</th><th>Remarques</th></tr></thead>
              <tbody>
                {x.rows.map((r) => <tr key={r.reservation_room_id} className="border-b border-beige-200 align-top"><td className="py-1.5 font-medium">{r.room_name ?? r.room_number ?? 'à attribuer'}</td>
                  <td>{r.occupant_name ?? [r.first_name, r.last_name].filter(Boolean).join(' ')}</td><td>{fmtDate(r.arrival_date)}{r.eta ? ` ${r.eta.slice(0, 5)}` : ''}</td><td>{fmtDate(r.departure_date)}</td>
                  <td>{(r.adults ?? 0) + (r.children ?? 0)}</td><td className="text-xs">{r.special_requests}</td></tr>)}
              </tbody>
            </table>
            {x.group.notes && <p className="mt-4 text-xs text-nuit/70">{x.group.notes}</p>}
          </section>
        )}
        {x.kind === 'cloture' && (
          <section>
            <h2 className="mb-1 font-serif text-2xl font-semibold">Clôture du {fmtDate(x.c.business_date)}</h2>
            <p className="mb-4 text-xs text-nuit/60">{x.c.automatic ? 'Clôture automatique' : 'Clôturée'} le {fmtDateTime(x.c.closed_at)}{x.c.status === 'rouverte' ? ` · ROUVERTE le ${fmtDateTime(x.c.reopened_at)} (${x.c.reopen_reason ?? ''})` : ''}</p>
            <ReportView r={x.c.report as unknown as DayReport} />
            <table className="mt-5 w-full text-sm"><tbody>
              <tr><td className="py-1">Espèces : fond de caisse / compté / attendu / écart</td><td className="text-right">{fmtEur(x.c.cash_float)} / {fmtEur(x.c.cash_counted)} / {fmtEur(x.c.cash_expected)} / {fmtEur(x.c.cash_gap)}</td></tr>
              <tr><td className="py-1">Carte : terminal / attendu / écart</td><td className="text-right">{fmtEur(x.c.card_terminal)} / {fmtEur(x.c.card_expected)} / {fmtEur(x.c.card_gap)}</td></tr>
            </tbody></table>
            {(x.c.checks as { label: string; detail: string | null }[]).length > 0 && <div className="mt-4 text-sm"><b>Points relevés :</b><ul className="list-disc pl-5">{(x.c.checks as { label: string; detail: string | null }[]).map((k, i) => <li key={i}>{k.label}{k.detail ? ` — ${k.detail}` : ''}</li>)}</ul></div>}
            {x.c.notes && <p className="mt-3 text-sm">Commentaire : {x.c.notes}</p>}
          </section>
        )}
        {x.kind === 'fiche' && (x.sheet ? <SheetBody sheet={x.sheet} /> : <p>Aucune fiche de fonction générée pour ce dossier.</p>)}
      </article>
    </div>
  )
}

function DocTitle({ x }: { x: { kind: 'devis'; q: Tables<'quotes'> } | { kind: 'facture'; inv: Tables<'invoices'> } }) {
  if (x.kind === 'devis') return (
    <div className="text-right">
      <div className="font-serif text-2xl font-semibold">DEVIS</div>
      <div>N° {x.q.number ?? 'brouillon (non envoyé)'} · version {x.q.version}</div>
      <div>Date : {fmtDate(x.q.sent_at ?? x.q.created_at)}</div>
      {x.q.valid_until && <div>Valable jusqu'au {fmtDate(x.q.valid_until)}</div>}
    </div>
  )
  return (
    <div className="text-right">
      <div className="font-serif text-2xl font-semibold uppercase">{INVOICE_KIND[x.inv.kind]}</div>
      <div>N° {x.inv.number ?? 'BROUILLON – non émise'}</div>
      <div>Date d'émission : {fmtDate(x.inv.issue_date)}</div>
      {x.inv.due_date && <div>Échéance : {fmtDate(x.inv.due_date)}</div>}
    </div>
  )
}

function CustomerBlock({ p }: { p: Party }) {
  return (
    <div className="mb-6 ml-auto w-1/2 rounded border border-beige-200 p-3">
      <div className="text-[10px] uppercase tracking-wide text-nuit/50">Client</div>
      <div className="font-semibold">{p.nom}</div>
      {p.adresse && <div>{p.adresse}</div>}
      {(p.cp || p.ville) && <div>{[p.cp, p.ville].filter(Boolean).join(' ')}</div>}
      {p.siret && <div className="text-xs">SIRET {p.siret}</div>}
      {p.tva && <div className="text-xs">TVA {p.tva}</div>}
      {p.email && <div className="text-xs">{p.email}</div>}
    </div>
  )
}

function Lines({ items }: { items: Line[] }) {
  // Prix exprimés TTC (hébergement, extras) : affichage TTC, la TVA par taux figure dans le récapitulatif
  const ttc = items.length > 0 && items.every((i) => i.line_ttc != null)
  const sections = Array.from(new Set(items.map((i) => i.section ?? '')))
  return (
    <table className="mb-4 w-full border-collapse">
      <thead><tr className="border-b border-nuit text-left text-[11px] uppercase tracking-wide">
        <th className="py-1.5">Désignation</th><th className="py-1.5 text-right">Qté</th><th className="py-1.5 text-right">{ttc ? 'PU TTC' : 'PU HT'}</th>
        {!ttc && <th className="py-1.5 text-right">Remise</th>}<th className="py-1.5 text-right">TVA</th><th className="py-1.5 text-right">{ttc ? 'Total TTC' : 'Total HT'}</th>
      </tr></thead>
      {sections.map((s) => (
        <tbody key={s}>
          {s && <tr><td colSpan={ttc ? 5 : 6} className="pt-3 font-semibold uppercase tracking-wide text-or-dark">{s}</td></tr>}
          {items.filter((i) => (i.section ?? '') === s).map((i, k) => (
            <tr key={k} className="border-b border-beige-200 align-top">
              <td className="py-1.5 pr-2">{i.label}{i.service_date && !ttc && <span className="text-nuit/55"> · {fmtDate(i.service_date)}</span>}</td>
              <td className="py-1.5 text-right">{Number(i.quantity).toLocaleString('fr-FR')}</td>
              <td className="py-1.5 text-right">{ttc ? fmtEur(Number(i.line_ttc) / Number(i.quantity || 1)) : fmtEur(i.unit_price_ht)}</td>
              {!ttc && <td className="py-1.5 text-right">{Number(i.discount_pct) ? `${Number(i.discount_pct)} %` : ''}</td>}
              <td className="py-1.5 text-right">{Number(i.vat_rate)} %</td>
              <td className="py-1.5 text-right">{fmtEur(ttc ? i.line_ttc : i.line_ht)}</td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  )
}

function Totals({ ht, vat, ttc, breakdown, extra }: { ht: number; vat: number; ttc: number; breakdown?: { rate: number; base_ht: number; vat: number }[] | null; extra?: ReactNode }) {
  return (
    <div className="mb-6 ml-auto w-1/2 space-y-0.5">
      {breakdown?.map((b) => <div key={b.rate} className="flex justify-between text-xs text-nuit/65"><span>TVA {Number(b.rate)} % sur {fmtEur(b.base_ht)}</span><span>{fmtEur(b.vat)}</span></div>)}
      <div className="flex justify-between"><span>Total HT</span><span>{fmtEur(ht)}</span></div>
      <div className="flex justify-between"><span>Total TVA</span><span>{fmtEur(vat)}</span></div>
      <div className="flex justify-between border-t-2 border-nuit pt-1 text-base font-semibold"><span>Total TTC</span><span>{fmtEur(ttc)}</span></div>
      {extra}
    </div>
  )
}

function QuoteBody({ q, items }: { q: Tables<'quotes'> & { contacts: Tables<'contacts'> | null; companies: Tables<'companies'> | null; events: { reference: string; title: string; start_at: string; guests_count: number | null } | null }; items: Line[] }) {
  const c = q.companies
  // Contact figé à l'envoi du devis (sinon fiche actuelle)
  const snap = (q.customer_snapshot as Partial<Tables<'contacts'>> | null) ?? q.contacts
  const cust: Party = c
    ? { nom: c.name, adresse: c.address_line, cp: c.postal_code, ville: c.city, siret: c.siret, tva: c.vat_number, email: snap ? `À l'attention de ${contactName(snap)}` : null }
    : { nom: contactName(snap), adresse: snap?.address_line, cp: snap?.postal_code, ville: snap?.city, email: snap?.email }
  const rates = Object.entries(items.reduce<Record<string, number>>((a, i) => { a[i.vat_rate] = (a[i.vat_rate] ?? 0) + Number(i.line_ht ?? 0); return a }, {}))
    .map(([rate, base]) => { const b = base * (1 - Number(q.global_discount_pct) / 100); return { rate: Number(rate), base_ht: b, vat: Math.round(b * Number(rate)) / 100 } })
  const deposit = Math.round(Number(q.total_ttc) * Number(q.deposit_pct)) / 100
  return (
    <>
      <CustomerBlock p={cust} />
      {q.title && <h1 className="mb-1 font-serif text-xl font-semibold">{q.title}</h1>}
      {q.events && <p className="mb-3 text-nuit/70">Événement du {fmtDateTime(q.events.start_at)}{q.events.guests_count ? ` · ${q.events.guests_count} personnes` : ''} · dossier {q.events.reference}</p>}
      {q.intro_text && <p className="mb-4 whitespace-pre-line">{q.intro_text}</p>}
      <Lines items={items} />
      <Totals ht={Number(q.total_ht)} vat={Number(q.total_vat)} ttc={Number(q.total_ttc)} breakdown={rates}
        extra={<>
          {Number(q.global_discount_pct) > 0 && <div className="text-xs text-nuit/60">Remise globale de {Number(q.global_discount_pct)} % incluse</div>}
          {Number(q.deposit_pct) > 0 && <div className="flex justify-between pt-1 text-sm"><span>Acompte à la signature ({Number(q.deposit_pct)} %)</span><span>{fmtEur(deposit)}</span></div>}
        </>} />
      <Terms title="Conditions commerciales" text={q.commercial_terms} />
      <Terms title="Conditions d'annulation" text={q.cancellation_terms} />
      <Terms title="Modalités de paiement" text={q.payment_terms} />
      <div className="mt-8 grid grid-cols-2 gap-6 text-xs">
        <div className="rounded border border-beige-400 p-3">Pour le Château Grand Arnaud<div className="h-16" /></div>
        <div className="rounded border border-beige-400 p-3">Bon pour accord, date et signature du client<div className="h-16" /></div>
      </div>
    </>
  )
}

function InvoiceBody({ inv, items, seller }: { inv: Tables<'invoices'> & { guests: Tables<'guests'> | null; contacts: Tables<'contacts'> | null; companies: Tables<'companies'> | null; reservations: { number: string; arrival_date: string; departure_date: string } | null; events: { reference: string; title: string; start_at: string } | null }; items: Line[]; seller: Party }) {
  const cust: Party = (inv.customer_snapshot as Party | null) ?? (inv.companies ? { nom: inv.companies.name, adresse: inv.companies.address_line, cp: inv.companies.postal_code, ville: inv.companies.city, siret: inv.companies.siret, tva: inv.companies.vat_number }
    : inv.guests ? { nom: guestName(inv.guests), adresse: inv.guests.address_line, cp: inv.guests.postal_code, ville: inv.guests.city }
      : { nom: contactName(inv.contacts), adresse: inv.contacts?.address_line, cp: inv.contacts?.postal_code, ville: inv.contacts?.city })
  return (
    <>
      {inv.status === 'brouillon' && <div className="mb-4 rounded border-2 border-rose-400 p-2 text-center font-semibold text-rose-700">BROUILLON – document sans valeur tant que la facture n'est pas émise</div>}
      <CustomerBlock p={cust} />
      {inv.reservations && <p className="mb-3 text-nuit/70">Séjour {inv.reservations.number} du {fmtDate(inv.reservations.arrival_date)} au {fmtDate(inv.reservations.departure_date)}</p>}
      {inv.events && <p className="mb-3 text-nuit/70">{inv.events.title} · {fmtDateTime(inv.events.start_at)} · dossier {inv.events.reference}</p>}
      {inv.notes && <p className="mb-3">{inv.notes}</p>}
      <Lines items={items} />
      <Totals ht={Number(inv.total_ht)} vat={Number(inv.total_vat)} ttc={Number(inv.total_ttc)} breakdown={inv.vat_breakdown as { rate: number; base_ht: number; vat: number }[] | null} />
      <Terms title="Conditions de règlement" text={inv.payment_terms} />
      <footer className="mt-8 border-t border-beige-200 pt-3 text-[10.5px] text-nuit/65">
        {inv.company_id && inv.kind !== 'avoir' && <p>{[LEGAL_NOTES.PMD, LEGAL_NOTES.PMT, LEGAL_NOTES.AAB].join(' ')}</p>}
        <p>Catégorie de l'opération : prestation de services.{(inv.seller_snapshot as { debits?: boolean } | null)?.debits ? " Option pour le paiement de la taxe d'après les débits." : ''}</p>
        {seller.mentions ? <p className="whitespace-pre-line">{seller.mentions}</p>
          : <p className="no-print rounded bg-amber-50 p-2 text-amber-800">Mentions légales non renseignées (forme juridique, capital, siège social, RCS) : complétez-les dans Paramètres › Établissement.</p>}
        {(!seller.siret || !seller.tva) && <p className="no-print mt-1 rounded bg-amber-50 p-2 text-amber-800">SIRET et/ou numéro de TVA de l'établissement manquants : à renseigner dans Paramètres avant d'émettre des factures.</p>}
      </footer>
    </>
  )
}

function Terms({ title, text }: { title: string; text?: string | null }) {
  if (!text) return null
  return <section className="mb-3"><h3 className="font-semibold">{title}</h3><p className="whitespace-pre-line text-nuit/80">{text}</p></section>
}

type SheetContent = {
  reference?: string; titre?: string; type?: string; statut?: string; client?: string; societe?: string; debut?: string; fin?: string; installation?: string; demontage?: string
  participants?: number; couchages?: number; referent?: string; consignes?: string; details?: Record<string, string | null>
  espaces?: { espace: string; usage: string; debut: string; fin: string; configuration?: string; personnes?: number }[]
  prestations?: { libelle: string; date?: string; heure?: string; quantite: number; notes?: string }[]
  prestataires?: { nom: string; type: string; role?: string; arrivee?: string; telephone?: string }[]
  hebergement?: { groupe: string; arrivee: string; depart: string; chambres: number }[]
  checklist?: { tache: string; echeance?: string; statut: string }[]
}

function SheetBody({ sheet }: { sheet: Tables<'event_function_sheets'> }) {
  const c = sheet.content as SheetContent
  const det = c.details ?? {}
  return (
    <>
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="font-serif text-2xl font-semibold">Fiche de fonction · {c.titre}</h1>
        <span className="text-xs text-nuit/60">{c.reference} · version {sheet.version} du {fmtDateTime(sheet.generated_at)}</span>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-x-6 gap-y-1">
        <div><b>Client :</b> {c.client}{c.societe ? ` (${c.societe})` : ''}</div><div><b>Type :</b> {c.type}</div>
        <div><b>Début :</b> {fmtDateTime(c.debut)}</div><div><b>Fin :</b> {fmtDateTime(c.fin)}</div>
        <div><b>Installation :</b> {fmtDateTime(c.installation)}</div><div><b>Démontage :</b> {fmtDateTime(c.demontage)}</div>
        <div><b>Participants :</b> {c.participants ?? '—'}</div><div><b>Couchages :</b> {c.couchages ?? '—'}</div>
        <div><b>Référent :</b> {c.referent ?? '—'}</div><div><b>Statut :</b> {c.statut}</div>
      </div>
      {c.consignes && <Block title="Consignes particulières"><p className="whitespace-pre-line">{c.consignes}</p></Block>}
      <Block title="Espaces">{(c.espaces ?? []).map((s, i) => <div key={i}>{s.espace} · {SPACE_USAGE[s.usage] ?? s.usage} · {fmtDateTime(s.debut)} → {fmtDateTime(s.fin)}{s.configuration ? ` · ${s.configuration}` : ''}{s.personnes ? ` · ${s.personnes} pers.` : ''}</div>)}</Block>
      <Block title="Prestations">{(c.prestations ?? []).map((p, i) => <div key={i}>{p.date ? fmtDate(p.date) : ''}{p.heure ? ` ${p.heure.slice(0, 5)}` : ''} · {p.libelle} × {p.quantite}{p.notes ? ` — ${p.notes}` : ''}</div>)}</Block>
      {(det.restauration || det.materiel || det.activites) && <Block title="Restauration, matériel, activités">
        {det.restauration && <p><b>Restauration :</b> {det.restauration}</p>}{det.materiel && <p><b>Matériel :</b> {det.materiel}</p>}{det.activites && <p><b>Activités :</b> {det.activites}</p>}
      </Block>}
      <Block title="Prestataires">{(c.prestataires ?? []).map((p, i) => <div key={i}>{p.nom} ({p.type}){p.role ? ` · ${p.role}` : ''}{p.arrivee ? ` · arrivée ${fmtDateTime(p.arrivee)}` : ''}{p.telephone ? ` · ${p.telephone}` : ''}</div>)}</Block>
      <Block title="Hébergement">{(c.hebergement ?? []).map((h, i) => <div key={i}>{h.groupe} · {fmtDate(h.arrivee)} → {fmtDate(h.depart)} · {h.chambres} chambres</div>)}</Block>
      <Block title="Checklist">{(c.checklist ?? []).map((t, i) => <div key={i}>☐ {t.tache}{t.echeance ? ` · ${fmtDate(t.echeance)}` : ''}{t.statut === 'fait' ? ' (fait)' : ''}</div>)}</Block>
    </>
  )
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  const empty = Array.isArray(children) && children.length === 0
  return (
    <section className="mb-4 break-inside-avoid">
      <h2 className="mb-1 border-b border-or pb-0.5 font-serif text-lg font-semibold">{title}</h2>
      {empty ? <p className="text-nuit/50">—</p> : children}
    </section>
  )
}
