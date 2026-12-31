import { supabase } from './supabase'
import { must } from './useData'
import { fmtDate } from './format'
import { fmtDateTime } from './events'
import { isElectronic, type InvoiceDoc } from './invoiceFile'

/** Prépare la facture émise telle qu'elle a été figée : rien n'est relu dans les fiches actuelles. */
export async function invoiceDoc(id: string): Promise<InvoiceDoc> {
  const res = await supabase.from('invoices').select('*, establishments(name, phone, email), reservations(number, arrival_date, departure_date), events(reference, title, start_at)').eq('id', id).single()
  if (res.error) throw res.error
  const inv = res.data
  if (inv.status !== 'emise' || !inv.number || !inv.issue_date) throw new Error("La facture n'est pas encore émise.")
  const items = must(await supabase.from('invoice_items').select('*').eq('invoice_id', id).order('sort_order'))
  const refs = [...new Set([inv.kind === 'avoir' ? inv.credited_invoice_id : null, ...items.map((i) => i.source_invoice_id)].filter((x): x is string => !!x))]
  const origin = refs.length ? must(await supabase.from('invoices').select('number, issue_date').in('id', refs).order('issue_date')) : []
  const r = inv.reservations, e = inv.events, est = inv.establishments
  const buyer = (inv.customer_snapshot ?? {}) as Record<string, unknown>
  return {
    brand: { name: est?.name ?? 'Château Grand Arnaud', phone: est?.phone, email: est?.email },
    seller: (inv.seller_snapshot ?? {}) as Record<string, unknown>, buyer: inv.company_id ? { type: 'societe', ...buyer } : buyer,
    inv: { number: inv.number, kind: inv.kind, issue_date: inv.issue_date, due_date: inv.due_date, total_ht: Number(inv.total_ht), total_vat: Number(inv.total_vat), total_ttc: Number(inv.total_ttc),
      vat_breakdown: (inv.vat_breakdown ?? []) as InvoiceDoc['inv']['vat_breakdown'], payment_terms: inv.payment_terms, notes: inv.notes },
    items: items.map((i) => ({ ...i, line_ht: Number(i.line_ht ?? 0) })),
    context: r ? `Séjour ${r.number} du ${fmtDate(r.arrival_date)} au ${fmtDate(r.departure_date)}` : e ? `${e.title} · ${fmtDateTime(e.start_at)} · dossier ${e.reference}` : null,
    origin: origin.map((o) => ({ number: o.number ?? '', issue_date: o.issue_date ?? '' })),
  }
}

/** PDF de la facture ; électronique (Factur-X) si le client est une société française. Les outils ne sont chargés qu'au premier clic. */
export async function downloadInvoice(id: string): Promise<{ electronic: boolean }> {
  const doc = await invoiceDoc(id)
  const font = async (n: string) => { const r = await fetch(`/fonts/facture-${n}.ttf`); if (!r.ok) throw new Error('Police introuvable'); return r.arrayBuffer() }
  const [lib, fontkit, file, regular, bold] = await Promise.all([import('pdf-lib'), import('@pdf-lib/fontkit'), import('./invoiceFile'), font('Regular'), font('Bold')])
  const bytes = await file.invoicePdf({ lib, fontkit: fontkit.default, regular, bold }, doc)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
  a.download = `${doc.inv.number}.pdf`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  return { electronic: isElectronic(doc) }
}

/** Avant l'émission : prévient de ce qui manque, car une facture émise ne se modifie plus. */
export async function confirmIssue(id: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('invoice_missing', { p_invoice: id })
  const miss = error ? [] : (data ?? [])
  return confirm(miss.length
    ? `Il manque ${miss.join(' et ')}. Une facture émise ne se modifie plus : mieux vaut compléter la fiche avant.\n\nÉmettre quand même ?`
    : 'Émettre la facture ? Elle recevra son numéro définitif et ne pourra plus être modifiée.')
}
