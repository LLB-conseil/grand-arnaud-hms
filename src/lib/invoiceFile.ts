// Facture client : PDF lisible (PDF/A-3) et, pour une société française, fichier XML Factur-X (EN 16931 + règles françaises) à l'intérieur.
// Fichier sans dépendance directe : pdf-lib, fontkit et les polices sont fournis par l'appelant.
// deno-lint-ignore-file no-explicit-any
export interface InvoiceDoc {
  brand: { name: string; phone?: string | null; email?: string | null }
  seller: Record<string, any>            // instantané figé à l'émission
  buyer: Record<string, any>
  inv: { number: string; kind: string; issue_date: string; due_date?: string | null; total_ht: number; total_vat: number; total_ttc: number; vat_breakdown: { rate: number; base_ht: number; vat: number }[]; payment_terms?: string | null; notes?: string | null }
  items: { label: string; nature?: string | null; service_date?: string | null; quantity: number; unit_price_ht: number; discount_pct?: number | null; vat_rate: number; line_ht: number; source_invoice_id?: string | null }[]
  context?: string | null                 // « Séjour RES-… du … au … »
  origin?: { number: string; issue_date: string }[]   // facture annulée par l'avoir, ou acomptes déduits
}

export const siren = (s?: string | null) => String(s ?? '').replace(/\D/g, '').slice(0, 9)
export const isFrenchCompany = (b: Record<string, any>) => (b.type === 'societe' || !!b.siret) && String(b.pays ?? 'FR').toUpperCase() === 'FR'
/** Facture électronique au sens de la réforme : société française identifiée par son SIREN. */
export const isElectronic = (d: InvoiceDoc) => isFrenchCompany(d.buyer) && siren(d.buyer.siret).length === 9 && siren(d.seller.siret).length === 9 && d.inv.kind !== 'proforma'

export const LEGAL_NOTES = {
  PMT: 'En cas de retard de paiement, indemnité forfaitaire pour frais de recouvrement : 40 €.',
  PMD: 'Pénalités de retard : taux directeur de la Banque centrale européenne majoré de 10 points, dues dès le lendemain de l\'échéance.',
  AAB: 'Pas d\'escompte pour paiement anticipé.',
}
export const KIND_TITLE: Record<string, string> = { facture: 'FACTURE', acompte: "FACTURE D'ACOMPTE", intermediaire: 'FACTURE INTERMÉDIAIRE', finale: 'FACTURE', avoir: 'AVOIR', proforma: 'PRO FORMA' }
const NO_VAT = (nature?: string | null) => (nature === 'taxe_sejour' ? 'Taxe de séjour collectée pour la commune, hors base de TVA' : 'Opération non soumise à la TVA')

const eurF = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' })
const eur = (n: unknown) => eurF.format(Number(n ?? 0))
const day = (s?: string | null) => (s ? s.slice(0, 10).split('-').reverse().join('/') : '')
const r2 = (n: number) => Math.round((n + (n < 0 ? -1e-9 : 1e-9)) * 100) / 100
const x = (s: unknown) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const dt = (s: string) => `<udt:DateTimeString format="102">${s.slice(0, 10).replace(/-/g, '')}</udt:DateTimeString>`

/** XML « CrossIndustryInvoice » : une facture d'avoir porte des montants positifs, son type (381) dit qu'elle est à déduire. */
export function invoiceXml(d: InvoiceDoc): string {
  const { inv, seller: s, buyer: b } = d, credit = inv.kind === 'avoir', k = credit ? -1 : 1
  const amt = (n: number) => (r2(n) === 0 ? 0 : r2(n)).toFixed(2)
  const type = credit ? '381' : inv.kind === 'acompte' ? '386' : '380'
  const deducted = !credit && d.items.some((i) => i.source_invoice_id)
  const zero = d.items.filter((i) => Number(i.vat_rate) === 0), zeroReason = NO_VAT(zero.length && zero.every((i) => i.nature === 'taxe_sejour') ? 'taxe_sejour' : null)
  const cat = (rate: number) => (rate > 0 ? 'S' : 'E')
  const party = (p: Record<string, any>, name: string) => `${String(p.siret ?? '').replace(/\D/g, '').length === 14 ? `<ram:GlobalID schemeID="0009">${String(p.siret).replace(/\D/g, '')}</ram:GlobalID>` : ''}<ram:Name>${x(name)}</ram:Name>
<ram:SpecifiedLegalOrganization><ram:ID schemeID="0002">${siren(p.siret)}</ram:ID></ram:SpecifiedLegalOrganization>
<ram:PostalTradeAddress>${p.cp ? `<ram:PostcodeCode>${x(p.cp)}</ram:PostcodeCode>` : ''}${p.adresse ? `<ram:LineOne>${x(p.adresse)}</ram:LineOne>` : ''}${p.ville ? `<ram:CityName>${x(p.ville)}</ram:CityName>` : ''}<ram:CountryID>${x(String(p.pays ?? 'FR').toUpperCase())}</ram:CountryID></ram:PostalTradeAddress>
<ram:URIUniversalCommunication><ram:URIID schemeID="0225">${siren(p.siret)}</ram:URIID></ram:URIUniversalCommunication>${p.tva ? `\n<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${x(p.tva)}</ram:ID></ram:SpecifiedTaxRegistration>` : ''}`
  const lines = d.items.map((i, n) => {
    // le prix unitaire ne peut pas être négatif : une déduction d'acompte devient une quantité négative
    let qty = Number(i.quantity) * k, price = Number(i.unit_price_ht) * (1 - Number(i.discount_pct ?? 0) / 100)
    if (price < 0) { price = -price; qty = -qty }
    return `<ram:IncludedSupplyChainTradeLineItem><ram:AssociatedDocumentLineDocument><ram:LineID>${n + 1}</ram:LineID></ram:AssociatedDocumentLineDocument>
<ram:SpecifiedTradeProduct><ram:Name>${x(i.label)}</ram:Name></ram:SpecifiedTradeProduct>
<ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>${price.toFixed(4)}</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>
<ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">${+qty.toFixed(4)}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
<ram:SpecifiedLineTradeSettlement><ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>${cat(Number(i.vat_rate))}</ram:CategoryCode><ram:RateApplicablePercent>${Number(i.vat_rate)}</ram:RateApplicablePercent></ram:ApplicableTradeTax><ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${amt(Number(i.line_ht) * k)}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement></ram:IncludedSupplyChainTradeLineItem>`
  }).join('\n')
  const lineSum = r2(d.items.reduce((t, i) => t + Number(i.line_ht), 0)) * k, base = Number(inv.total_ht) * k
  // Prix saisis TTC : la somme des lignes HT peut différer de la base de quelques centimes, on l'écrit au lieu de la cacher
  const gaps = inv.vat_breakdown.map((v) => ({ rate: Number(v.rate), v: r2(Number(v.base_ht) * k - r2(d.items.filter((i) => Number(i.vat_rate) === Number(v.rate)).reduce((t, i) => t + Number(i.line_ht), 0)) * k) })).filter((g) => g.v !== 0)
  const plus = r2(gaps.filter((g) => g.v > 0).reduce((t, g) => t + g.v, 0)), minus = r2(-gaps.filter((g) => g.v < 0).reduce((t, g) => t + g.v, 0))
  const service = d.items.map((i) => i.service_date).filter(Boolean).sort().slice(-1)[0]
  return `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100">
<rsm:ExchangedDocumentContext><ram:BusinessProcessSpecifiedDocumentContextParameter><ram:ID>${deducted ? 'S4' : 'S1'}</ram:ID></ram:BusinessProcessSpecifiedDocumentContextParameter><ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:cen.eu:en16931:2017</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter></rsm:ExchangedDocumentContext>
<rsm:ExchangedDocument><ram:ID>${x(inv.number)}</ram:ID><ram:TypeCode>${type}</ram:TypeCode><ram:IssueDateTime>${dt(inv.issue_date)}</ram:IssueDateTime>
${(['PMT', 'PMD', 'AAB'] as const).map((c) => `<ram:IncludedNote><ram:Content>${x(LEGAL_NOTES[c])}</ram:Content><ram:SubjectCode>${c}</ram:SubjectCode></ram:IncludedNote>`).join('\n')}
<ram:IncludedNote><ram:Content>B2B</ram:Content><ram:SubjectCode>BAR</ram:SubjectCode></ram:IncludedNote>${s.debits === true ? '\n<ram:IncludedNote><ram:Content>Option pour le paiement de la taxe d\'après les débits</ram:Content></ram:IncludedNote>' : ''}${s.mentions ? `\n<ram:IncludedNote><ram:Content>${x(s.mentions)}</ram:Content><ram:SubjectCode>REG</ram:SubjectCode></ram:IncludedNote>` : ''}${d.context ? `\n<ram:IncludedNote><ram:Content>${x(d.context)}</ram:Content></ram:IncludedNote>` : ''}</rsm:ExchangedDocument>
<rsm:SupplyChainTradeTransaction>
${lines}
<ram:ApplicableHeaderTradeAgreement><ram:SellerTradeParty>${party(s, s.raison_sociale)}</ram:SellerTradeParty><ram:BuyerTradeParty>${party(b, b.nom)}</ram:BuyerTradeParty></ram:ApplicableHeaderTradeAgreement>
<ram:ApplicableHeaderTradeDelivery>${service ? `<ram:ActualDeliverySupplyChainEvent><ram:OccurrenceDateTime>${dt(service)}</ram:OccurrenceDateTime></ram:ActualDeliverySupplyChainEvent>` : ''}</ram:ApplicableHeaderTradeDelivery>
<ram:ApplicableHeaderTradeSettlement><ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
${inv.vat_breakdown.map((v) => `<ram:ApplicableTradeTax><ram:CalculatedAmount>${amt(Number(v.vat) * k)}</ram:CalculatedAmount><ram:TypeCode>VAT</ram:TypeCode>${Number(v.rate) > 0 ? '' : `<ram:ExemptionReason>${x(zeroReason)}</ram:ExemptionReason>`}<ram:BasisAmount>${amt(Number(v.base_ht) * k)}</ram:BasisAmount><ram:CategoryCode>${cat(Number(v.rate))}</ram:CategoryCode>${Number(v.rate) > 0 ? `<ram:DueDateTypeCode>${s.debits === true ? '5' : '72'}</ram:DueDateTypeCode>` : ''}<ram:RateApplicablePercent>${Number(v.rate)}</ram:RateApplicablePercent></ram:ApplicableTradeTax>`).join('\n')}
${gaps.map((g) => `<ram:SpecifiedTradeAllowanceCharge><ram:ChargeIndicator><udt:Indicator>${g.v > 0}</udt:Indicator></ram:ChargeIndicator><ram:ActualAmount>${amt(Math.abs(g.v))}</ram:ActualAmount><ram:Reason>Arrondi des prix TTC</ram:Reason><ram:CategoryTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>${cat(g.rate)}</ram:CategoryCode><ram:RateApplicablePercent>${g.rate}</ram:RateApplicablePercent></ram:CategoryTradeTax></ram:SpecifiedTradeAllowanceCharge>`).join('\n')}
<ram:SpecifiedTradePaymentTerms>${inv.payment_terms ? `<ram:Description>${x(inv.payment_terms)}</ram:Description>` : ''}<ram:DueDateDateTime>${dt(inv.due_date ?? inv.issue_date)}</ram:DueDateDateTime></ram:SpecifiedTradePaymentTerms>
<ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:LineTotalAmount>${amt(lineSum)}</ram:LineTotalAmount>${plus ? `<ram:ChargeTotalAmount>${amt(plus)}</ram:ChargeTotalAmount>` : ''}${minus ? `<ram:AllowanceTotalAmount>${amt(minus)}</ram:AllowanceTotalAmount>` : ''}<ram:TaxBasisTotalAmount>${amt(base)}</ram:TaxBasisTotalAmount><ram:TaxTotalAmount currencyID="EUR">${amt(Number(inv.total_vat) * k)}</ram:TaxTotalAmount><ram:GrandTotalAmount>${amt(Number(inv.total_ttc) * k)}</ram:GrandTotalAmount><ram:DuePayableAmount>${amt(Number(inv.total_ttc) * k)}</ram:DuePayableAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation>
${(d.origin ?? []).map((o) => `<ram:InvoiceReferencedDocument><ram:IssuerAssignedID>${x(o.number)}</ram:IssuerAssignedID><ram:FormattedIssueDateTime><qdt:DateTimeString format="102">${o.issue_date.slice(0, 10).replace(/-/g, '')}</qdt:DateTimeString></ram:FormattedIssueDateTime></ram:InvoiceReferencedDocument>`).join('\n')}
</ram:ApplicableHeaderTradeSettlement></rsm:SupplyChainTradeTransaction></rsm:CrossIndustryInvoice>`.replace(/\n{2,}/g, '\n')
}

export interface PdfAssets { lib: any; fontkit: any; regular: Uint8Array | ArrayBuffer; bold: Uint8Array | ArrayBuffer }

export async function invoicePdf(a: PdfAssets, d: InvoiceDoc): Promise<Uint8Array> {
  const { PDFDocument, PDFName, PDFString, PDFHexString, rgb } = a.lib
  const { inv, seller: s, buyer: b, items } = d
  const doc = await PDFDocument.create(); doc.registerFontkit(a.fontkit)
  const F = await doc.embedFont(a.regular, { subset: false }), B = await doc.embedFont(a.bold, { subset: false })
  const known = new Set<number>(F.getCharacterSet())
  const navy = rgb(.106, .165, .255), gold = rgb(.557, .443, .251), grey = rgb(.4, .44, .5), line = rgb(.9, .86, .78)
  const W = 595.28, H = 841.89, M = 42, R = W - M
  // Lettre absente de la police (ł, ő…) : on garde la lettre de base plutôt que de la perdre
  const clean = (t: unknown) => Array.from(String(t ?? '').replace(/[\u202f\u00a0\u2009\t]/g, ' ').replace(/\u2212/g, '-').replace(/\r/g, '')).map((c) => {
    if (c === '\n' || known.has(c.codePointAt(0)!)) return c
    const y = ({ ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ı: 'i' } as Record<string, string>)[c] ?? c.normalize('NFD')[0]
    return known.has(y.codePointAt(0)!) ? y : ''
  }).join('')
  let page = doc.addPage([W, H]), y = H - M
  const need = (h: number, onBreak?: () => void) => { if (y - h < M + 24) { page = doc.addPage([W, H]); y = H - M; onBreak?.() } }
  const put = (t: unknown, px: number, o: any = {}) => { const v = clean(t).replace(/\n/g, ' '); if (v) page.drawText(v, { x: px, y: o.y ?? y, size: o.size ?? 9, font: o.font ?? F, color: o.color ?? navy }) }
  const right = (t: unknown, px: number, o: any = {}) => { const v = clean(t).replace(/\n/g, ' '); put(v, px - (o.font ?? F).widthOfTextAtSize(v, o.size ?? 9), o) }
  const wrap = (t: unknown, width: number, font = F, size = 9): string[] => clean(t).split('\n').flatMap((p) => {
    const out: string[] = []; let cur = ''
    for (let w of p.split(/ +/)) {
      while (font.widthOfTextAtSize(w, size) > width) { let n = w.length - 1; while (n > 1 && font.widthOfTextAtSize(w.slice(0, n), size) > width) n--; if (cur) { out.push(cur); cur = '' } out.push(w.slice(0, n)); w = w.slice(n) }
      const v = cur ? `${cur} ${w}` : w
      if (font.widthOfTextAtSize(v, size) <= width) cur = v; else { out.push(cur); cur = w }
    }
    return [...out, cur]
  })
  const rule = (color = line, h = .7, x1 = M, x2 = R) => page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: h, color })
  const para = (t: unknown, o: any = {}) => { for (const l of wrap(t, R - M, o.font ?? F, o.size ?? 9)) { need(12); put(l, M, o); y -= o.step ?? 12 } }

  // En-tête
  y -= 12
  put(d.brand.name.toUpperCase(), M, { font: B, size: 15 }); right(KIND_TITLE[inv.kind] ?? 'FACTURE', R, { font: B, size: 15 })
  const left = [[s.raison_sociale !== d.brand.name ? s.raison_sociale : null, s.adresse, [s.cp, s.ville].filter(Boolean).join(' ')].filter(Boolean).join(' · '), [d.brand.phone, d.brand.email].filter(Boolean).join(' · '),
    [s.siret && `SIRET ${s.siret}`, s.tva && `TVA ${s.tva}`].filter(Boolean).join(' · ')].filter(Boolean)
  const info = [`N° ${inv.number}`, `Émise le ${day(inv.issue_date)}`, inv.kind !== 'avoir' && inv.due_date ? `À régler avant le ${day(inv.due_date)}` : ''].filter(Boolean)
  y -= 17
  for (let i = 0; i < Math.max(left.length, info.length); i++) { if (left[i]) put(left[i], M, { size: 8, color: grey }); if (info[i]) right(info[i], R, { size: 9, font: i ? F : B }); y -= 12 }
  y -= 2; rule(gold, 1.6); y -= 20

  // Client
  const cx = W / 2 + 10
  const rows = [b.nom, b.adresse, [b.cp, b.ville].filter(Boolean).join(' '), b.pays && String(b.pays).toUpperCase() !== 'FR' ? b.pays : null, b.siret && `SIRET ${b.siret}`, b.tva && `TVA ${b.tva}`].filter(Boolean).flatMap((l, i) => wrap(l, R - cx - 20, i ? F : B, 9).map((t) => [t, i] as [string, number]))
  const top = y; y -= 13; put('CLIENT', cx + 10, { size: 6.5, color: grey }); y -= 13
  for (const [t, i] of rows) { put(t, cx + 10, { font: i ? F : B }); y -= 12 }
  page.drawRectangle({ x: cx, y: y + 3, width: R - cx, height: top - y - 3, borderColor: line, borderWidth: .8 })
  y -= 18
  if (d.context) para(d.context, { color: grey })
  for (const o of d.origin ?? []) para(`${inv.kind === 'avoir' ? 'Annule la facture' : 'Acompte déduit : facture'} ${o.number} du ${day(o.issue_date)}`, { color: grey })
  if (inv.notes && inv.kind !== 'avoir') para(inv.notes)
  y -= 8

  // Lignes
  const col = { q: 352, pu: 424, tva: 466, tot: R }
  const head = () => { y -= 4; put('Désignation', M, { font: B, size: 8 }); right('Qté', col.q, { font: B, size: 8 }); right('PU HT', col.pu, { font: B, size: 8 }); right('TVA', col.tva, { font: B, size: 8 }); right('Total HT', col.tot, { font: B, size: 8 }); y -= 6; rule(navy, .9); y -= 13 }
  need(60); head()
  for (const i of items) {
    const names = wrap(`${i.label}${i.service_date && !/\d{2}\/\d{2}\/\d{4}/.test(i.label) ? ` · ${day(i.service_date)}` : ''}${Number(i.discount_pct) ? ` (remise ${Number(i.discount_pct).toLocaleString('fr-FR')} %)` : ''}`, 272)
    need(Math.min(names.length * 11.5 + 8, 300), head)
    right(Number(i.quantity).toLocaleString('fr-FR'), col.q); right(eur(i.unit_price_ht), col.pu); right(`${Number(i.vat_rate).toLocaleString('fr-FR')} %`, col.tva); right(eur(i.line_ht), col.tot)
    for (const l of names) { need(11.5, head); put(l, M); y -= 11.5 }
    y += 3; rule(); y -= 13
  }

  // Totaux
  need(74 + inv.vat_breakdown.length * 12); y -= 4
  const tot = (l: string, v: string, o: any = {}) => { put(l, cx, o); right(v, R, o); y -= o.step ?? 14 }
  for (const v of inv.vat_breakdown) tot(Number(v.rate) > 0 ? `TVA ${Number(v.rate).toLocaleString('fr-FR')} % sur ${eur(v.base_ht)}` : `Non soumis à la TVA : ${eur(v.base_ht)}`, Number(v.rate) > 0 ? eur(v.vat) : '', { size: 8, color: grey, step: 12 })
  tot('Total HT', eur(inv.total_ht)); tot('Total TVA', eur(inv.total_vat)); y += 6; rule(navy, 1.2, cx); y -= 15
  tot(inv.kind === 'avoir' ? 'Total TTC de l\'avoir' : 'Total TTC', eur(inv.total_ttc), { font: B, size: 11.5, step: 20 })

  // Mentions
  const pro = isFrenchCompany(b) || b.type === 'societe'
  const zero = items.filter((i) => Number(i.vat_rate) === 0 && Number(i.line_ht) !== 0)
  const legal = [
    'Catégorie de l\'opération : prestation de services.', s.debits === true ? 'Option pour le paiement de la taxe d\'après les débits.' : '',
    zero.length ? `${NO_VAT(zero.every((i) => i.nature === 'taxe_sejour') ? 'taxe_sejour' : null)}.` : '',
    inv.payment_terms ? `Conditions de règlement : ${inv.payment_terms}` : '', ...(pro && inv.kind !== 'avoir' ? [LEGAL_NOTES.PMD, LEGAL_NOTES.PMT, LEGAL_NOTES.AAB] : []), s.mentions ?? ''].filter(Boolean)
  need(20 + legal.length * 11); rule(); y -= 13
  for (const l of legal) para(l, { size: 7.5, color: grey, step: 10.5 })

  const title = `${KIND_TITLE[inv.kind] ?? 'FACTURE'} ${inv.number}`, pages = doc.getPages()
  pages.forEach((p: any, i: number) => { const t = clean(`${inv.number} · page ${i + 1} / ${pages.length}`); p.drawText(t, { x: R - F.widthOfTextAtSize(t, 7), y: 26, size: 7, font: F, color: grey }) })

  // --- PDF/A-3 : métadonnées, profil de couleur, identifiant, et XML joint ---
  const ctx = doc.context, now = new Date(`${inv.issue_date.slice(0, 10)}T12:00:00Z`), iso = now.toISOString().slice(0, 19) + 'Z', electronic = isElectronic(d)
  doc.setTitle(title); doc.setAuthor(String(s.raison_sociale ?? d.brand.name)); doc.setProducer('Grand Arnaud HMS'); doc.setCreator('Grand Arnaud HMS'); doc.setCreationDate(now); doc.setModificationDate(now); doc.setLanguage('fr-FR')
  if (electronic) {
    const xml = new TextEncoder().encode(invoiceXml(d))
    const file = ctx.register(ctx.stream(xml, { Type: 'EmbeddedFile', Subtype: PDFName.of('text/xml'), Params: ctx.obj({ Size: xml.length, ModDate: PDFString.fromDate(now) }) }))
    const spec = ctx.register(ctx.obj({ Type: 'Filespec', F: PDFString.of('factur-x.xml'), UF: PDFHexString.fromText('factur-x.xml'), AFRelationship: PDFName.of('Alternative'), Desc: PDFHexString.fromText('Données de la facture (Factur-X)'), EF: ctx.obj({ F: file, UF: file }) }))
    doc.catalog.set(PDFName.of('Names'), ctx.obj({ EmbeddedFiles: ctx.obj({ Names: [PDFString.of('factur-x.xml'), spec] }) }))
    doc.catalog.set(PDFName.of('AF'), ctx.obj([spec]))
  }
  const icc = Uint8Array.from(atob(SRGB), (c) => c.charCodeAt(0))
  const profile = ctx.register(ctx.stream(icc, { N: 3 }))
  doc.catalog.set(PDFName.of('OutputIntents'), ctx.obj([ctx.obj({ Type: 'OutputIntent', S: PDFName.of('GTS_PDFA1'), OutputConditionIdentifier: PDFString.of('sRGB'), Info: PDFString.of('sRGB'), DestOutputProfile: profile })]))
  const xmp = `<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"><pdfaid:part>3</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance></rdf:Description>
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${x(title)}</rdf:li></rdf:Alt></dc:title><dc:creator><rdf:Seq><rdf:li>${x(s.raison_sociale ?? d.brand.name)}</rdf:li></rdf:Seq></dc:creator></rdf:Description>
<rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/"><pdf:Producer>Grand Arnaud HMS</pdf:Producer></rdf:Description>
<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/"><xmp:CreatorTool>Grand Arnaud HMS</xmp:CreatorTool><xmp:CreateDate>${iso}</xmp:CreateDate><xmp:ModifyDate>${iso}</xmp:ModifyDate></rdf:Description>${electronic ? `
<rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#"><pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource"><pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema><pdfaSchema:namespaceURI>urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#</pdfaSchema:namespaceURI><pdfaSchema:prefix>fx</pdfaSchema:prefix><pdfaSchema:property><rdf:Seq>${[['DocumentFileName', 'The name of the embedded XML document'], ['DocumentType', 'The type of the hybrid document in capital letters, e.g. INVOICE or ORDER'], ['Version', 'The actual version of the standard applying to the embedded XML document'], ['ConformanceLevel', 'The conformance level of the embedded XML document']].map(([n, t]) => `<rdf:li rdf:parseType="Resource"><pdfaProperty:name>${n}</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>${t}</pdfaProperty:description></rdf:li>`).join('')}</rdf:Seq></pdfaSchema:property></rdf:li></rdf:Bag></pdfaExtension:schemas></rdf:Description>
<rdf:Description rdf:about="" xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#"><fx:DocumentType>INVOICE</fx:DocumentType><fx:DocumentFileName>factur-x.xml</fx:DocumentFileName><fx:Version>1.0</fx:Version><fx:ConformanceLevel>EN 16931</fx:ConformanceLevel></rdf:Description>` : ''}
</rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`
  const bytes = new TextEncoder().encode(xmp)
  doc.catalog.set(PDFName.of('Metadata'), ctx.register(ctx.stream(bytes, { Type: 'Metadata', Subtype: 'XML', Length: bytes.length })))
  const id = PDFHexString.of(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${s.siret}|${inv.number}|${inv.issue_date}|${inv.total_ttc}`)))).slice(0, 16).map((n) => n.toString(16).padStart(2, '0')).join(''))
  ctx.trailerInfo.ID = ctx.obj([id, id])
  return doc.save({ useObjectStreams: false })
}

// Profil de couleur sRGB (exigé par le format PDF/A)
const SRGB = 'AAACTGxjbXMEQAAAbW50clJHQiBYWVogB+oADAAfAA8AMgA1YWNzcEFQUEwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPbWAAEAAAAA0y1sY21zAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAALZGVzYwAAAQgAAAA2Y3BydAAAAUAAAABMd3RwdAAAAYwAAAAUY2hhZAAAAaAAAAAsclhZWgAAAcwAAAAUYlhZWgAAAeAAAAAUZ1hZWgAAAfQAAAAUclRSQwAAAggAAAAgZ1RSQwAAAggAAAAgYlRSQwAAAggAAAAgY2hybQAAAigAAAAkbWx1YwAAAAAAAAABAAAADGVuVVMAAAAaAAAAHABzAFIARwBCACAAYgB1AGkAbAB0AC0AaQBuAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAADAAAAAcAE4AbwAgAGMAbwBwAHkAcgBpAGcAaAB0ACwAIAB1AHMAZQAgAGYAcgBlAGUAbAB5WFlaIAAAAAAAAPbWAAEAAAAA0y1zZjMyAAAAAAABDEIAAAXe///zJQAAB5MAAP2Q///7of///aIAAAPcAADAblhZWiAAAAAAAABvoAAAOPUAAAOQWFlaIAAAAAAAACSfAAAPhAAAtsNYWVogAAAAAAAAYpcAALeHAAAY2XBhcmEAAAAAAAMAAAACZmYAAPKnAAANWQAAE9AAAApbY2hybQAAAAAAAwAAAACj1wAAVHsAAEzNAACZmgAAJmYAAA9c'
