// Devis en PDF (A4), même contenu que l'aperçu imprimable. Aucune dépendance directe : la bibliothèque pdf-lib est fournie par l'appelant.
// deno-lint-ignore-file no-explicit-any
export type QuoteDoc = {
  est: Record<string, any>; q: Record<string, any>; items: Record<string, any>[]
}
const eurF = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' })
export const eur = (n: unknown) => eurF.format(Number(n ?? 0))
export const day = (s?: string | null) => (s ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(s.length === 10 ? `${s}T12:00:00Z` : s)) : '')
export const person = (c: any) => {
  if (!c) return ''
  const a = [c.first_name, c.last_name].filter(Boolean).join(' '), b = [c.partner_first_name, c.partner_last_name].filter(Boolean).join(' ')
  return b ? `${a} & ${b}` : a
}

export async function quotePdf(lib: any, { est, q, items }: QuoteDoc, photos: { bytes: Uint8Array; png: boolean }[] = [], accepted?: { name: string; role?: string | null; at: string; ref?: string | null }): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = lib
  const doc = await PDFDocument.create()
  const F = await doc.embedFont(StandardFonts.Helvetica), B = await doc.embedFont(StandardFonts.HelveticaBold), T = await doc.embedFont(StandardFonts.TimesRomanBold)
  const navy = rgb(.106, .165, .255), gold = rgb(.557, .443, .251), grey = rgb(.4, .44, .5), line = rgb(.9, .86, .78)
  const W = 595.28, H = 841.89, M = 42, R = W - M
  // Les polices standard ne connaissent que le jeu latin : on remplace ou on retire le reste
  const okChar = new Map<string, boolean>()
  const clean = (s: unknown) => Array.from(String(s ?? '').replace(/[\u202f\u00a0\u2009]/g, ' ').replace(/\u2212/g, '-').replace(/\t/g, ' ').replace(/\r/g, '')).filter((c) => {
    if (c === '\n') return true
    if (!okChar.has(c)) { try { F.encodeText(c); okChar.set(c, true) } catch { okChar.set(c, false) } }
    return okChar.get(c)
  }).join('')
  let page = doc.addPage([W, H]), y = H - M
  const need = (h: number, onBreak?: () => void) => { if (y - h < M + 22) { page = doc.addPage([W, H]); y = H - M; onBreak?.() } }
  const put = (s: unknown, x: number, o: any = {}) => page.drawText(clean(s).replace(/\n/g, ' '), { x, y, size: o.size ?? 9.5, font: o.font ?? F, color: o.color ?? navy })
  const right = (s: unknown, x: number, o: any = {}) => { const t = clean(s); put(t, x - (o.font ?? F).widthOfTextAtSize(t, o.size ?? 9.5), o) }
  const wrap = (s: unknown, width: number, font = F, size = 9.5): string[] => clean(s).split('\n').flatMap((p) => {
    const out: string[] = []; let cur = ''
    for (let w of p.split(/ +/)) {
      while (font.widthOfTextAtSize(w, size) > width) {   // mot plus long que la colonne
        let k = w.length - 1; while (k > 1 && font.widthOfTextAtSize(w.slice(0, k), size) > width) k--
        if (cur) { out.push(cur); cur = '' }
        out.push(w.slice(0, k)); w = w.slice(k)
      }
      const t = cur ? `${cur} ${w}` : w
      if (font.widthOfTextAtSize(t, size) <= width) cur = t; else { out.push(cur); cur = w }
    }
    return [...out, cur]
  })
  const rule = (color = line, h = .7, x1 = M, x2 = R) => page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: h, color })
  const para = (s: unknown, o: any = {}) => { for (const l of wrap(s, R - M, o.font ?? F, o.size ?? 9.5)) { need(13); put(l, M, o); y -= 13 } }

  // En-tête
  y -= 14
  put((est.name ?? 'Château Grand Arnaud').toUpperCase(), M, { font: T, size: 19 }); right('DEVIS', R, { font: T, size: 17 })
  const left = [[est.legal_name !== est.name ? est.legal_name : null, est.address_line, [est.postal_code, est.city].filter(Boolean).join(' ')].filter(Boolean).join(' · '),
    [est.phone, est.email].filter(Boolean).join(' · '), [est.siret && `SIRET ${est.siret}`, est.vat_number && `TVA ${est.vat_number}`].filter(Boolean).join(' · ')].filter(Boolean)
  const rt = [`N° ${q.number ?? 'brouillon (non envoyé)'} · version ${q.version}`, `Date : ${day(q.sent_at ?? q.created_at)}`, q.valid_until ? `Valable jusqu'au ${day(q.valid_until)}` : ''].filter(Boolean)
  y -= 16
  for (let i = 0; i < Math.max(left.length, rt.length); i++) { if (left[i]) put(left[i], M, { size: 8.5, color: grey }); if (rt[i]) right(rt[i], R, { size: 9 }); y -= 12 }
  y -= 2; rule(gold, 1.6); y -= 22

  // Client (figé à l'envoi, sinon fiche actuelle)
  const snap = q.customer_snapshot ?? q.contacts, c = q.companies
  const cust = c ? [c.name, c.address_line, [c.postal_code, c.city].filter(Boolean).join(' '), c.siret && `SIRET ${c.siret}`, c.vat_number && `TVA ${c.vat_number}`, snap && `À l'attention de ${person(snap)}`]
    : [person(snap), snap?.address_line, [snap?.postal_code, snap?.city].filter(Boolean).join(' '), snap?.email]
  const cx = W / 2 + 10; const rows = cust.filter(Boolean).flatMap((l: string, i: number) => wrap(l, R - cx - 20, i ? F : B, 9.5).map((t) => [t, i] as [string, number]))
  const top = y; y -= 14; put('CLIENT', cx + 10, { size: 7, color: grey }); y -= 13
  for (const [t, i] of rows) { put(t, cx + 10, { font: i ? F : B }); y -= 12.5 }
  page.drawRectangle({ x: cx, y: y + 3, width: R - cx, height: top - y - 3, borderColor: line, borderWidth: .8 })
  y -= 18

  if (q.title) para(q.title, { font: T, size: 13 })
  if (q.events) { const s = day(q.events.start_at); para(`Événement du ${s}${q.events.guests_count ? ` · ${q.events.guests_count} personnes` : ''} · dossier ${q.events.reference}`, { color: grey }) }
  if (q.intro_text) { y -= 5; para(q.intro_text) }
  y -= 8

  // Lignes
  const col = { q: 338, pu: 402, rem: 440, tva: 474, tot: R }
  const head = () => {
    y -= 4; put('Désignation', M, { font: B, size: 8 }); right('Qté', col.q, { font: B, size: 8 }); right('PU HT', col.pu, { font: B, size: 8 }); right('Remise', col.rem, { font: B, size: 8 }); right('TVA', col.tva, { font: B, size: 8 }); right('Total HT', col.tot, { font: B, size: 8 })
    y -= 6; rule(navy, .9); y -= 13
  }
  need(60); head()
  const sections = [...new Set(items.map((i) => i.section ?? ''))]
  for (const s of sections) {
    const list = items.filter((i) => (i.section ?? '') === s)
    if (s) { need(44, head); y -= 3; put(String(s).toUpperCase(), M, { font: B, size: 8.5, color: gold }); y -= 14 }
    for (const i of list) {
      const name = wrap(`${i.label}${i.service_date ? ` · ${day(i.service_date)}` : ''}`, 250)
      const desc = i.description ? wrap(i.description, 250, F, 8) : []
      need(Math.min(name.length * 12 + desc.length * 10 + 8, 400), head)
      right(Number(i.quantity).toLocaleString('fr-FR'), col.q); right(eur(i.unit_price_ht), col.pu); right(Number(i.discount_pct) ? `${Number(i.discount_pct).toLocaleString('fr-FR')} %` : '', col.rem)
      right(`${Number(i.vat_rate).toLocaleString('fr-FR')} %`, col.tva); right(eur(i.line_ht), col.tot)
      for (const l of name) { need(12, head); put(l, M); y -= 12 }
      for (const l of desc) { need(10, head); put(l, M, { size: 8, color: grey }); y -= 10 }
      y += 4; rule(); y -= 13
    }
  }

  // Totaux
  const disc = Number(q.global_discount_pct ?? 0), dep = Number(q.deposit_pct ?? 0)
  const bases = new Map<number, number>()
  for (const i of items) bases.set(Number(i.vat_rate), (bases.get(Number(i.vat_rate)) ?? 0) + Number(i.line_ht ?? 0))
  need(70 + bases.size * 12); y -= 4
  const tot = (l: string, v: string, o: any = {}) => { put(l, cx, o); right(v, R, o); y -= o.step ?? 14 }
  for (const [rate, b0] of [...bases].sort((a, b) => a[0] - b[0])) { const b = b0 * (1 - disc / 100); tot(`TVA ${rate.toLocaleString('fr-FR')} % sur ${eur(b)}`, eur(Math.round(b * rate) / 100), { size: 8, color: grey, step: 12 }) }
  if (disc > 0) tot(`Remise globale de ${disc.toLocaleString('fr-FR')} % incluse`, '', { size: 8, color: grey, step: 12 })
  tot('Total HT', eur(q.total_ht)); tot('Total TVA', eur(q.total_vat)); y += 6; rule(navy, 1.2, cx); y -= 14
  tot('Total TTC', eur(q.total_ttc), { font: B, size: 12, step: 17 })
  if (dep > 0) tot(`Acompte à la signature (${dep.toLocaleString('fr-FR')} %)`, eur(Math.round(Number(q.total_ttc) * dep) / 100))
  y -= 8

  for (const [t, s] of [['Conditions commerciales', q.commercial_terms], ["Conditions d'annulation", q.cancellation_terms], ['Modalités de paiement', q.payment_terms]] as [string, string | null][]) {
    if (!s) continue
    need(30); para(t, { font: B }); para(s, { size: 9 }); y -= 6
  }
  // Signatures : jamais coupées entre deux pages
  need(92); y -= 6
  const w2 = (R - M - 16) / 2
  for (const [x, t] of [[M, `Pour le ${est.name ?? 'Château Grand Arnaud'}`], [M + w2 + 16, 'Bon pour accord, date et signature du client']] as [number, string][]) {
    page.drawRectangle({ x, y: y - 74, width: w2, height: 78, borderColor: line, borderWidth: .9 })
    page.drawText(clean(t), { x: x + 8, y: y - 10, size: 8.5, font: F, color: navy })
    if (accepted && x > M) {
      const when = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'long', timeStyle: 'short' }).format(new Date(accepted.at))
      const l = [['Accepté en ligne par', F], [`${accepted.name}${accepted.role ? `, ${accepted.role}` : ''}`, B], [`le ${when}`, F], [accepted.ref ? `Référence ${accepted.ref}` : '', F]] as [string, any][]
      l.forEach(([s, font], k) => { const t = wrap(s, w2 - 16, font, k === 3 ? 7 : 9)[0]; page.drawText(t, { x: x + 8, y: y - 27 - k * 12.5, size: k === 3 ? 7 : 9, font, color: k === 3 ? grey : navy }) })
    }
  }
  // Photos du château : une page à part, deux par rangée
  const imgs: any[] = []
  for (const p of photos) { try { imgs.push(p.png ? await doc.embedPng(p.bytes) : await doc.embedJpg(p.bytes)) } catch { /* image illisible : ignorée */ } }
  if (imgs.length) {
    page = doc.addPage([W, H]); y = H - M - 14
    put('Le château en images', M, { font: T, size: 15 }); y -= 10; rule(gold, 1.2); y -= 16
    const cols = imgs.length === 1 ? 1 : 2, g = 12, bw = (R - M - g * (cols - 1)) / cols, bh = cols === 1 ? 340 : 205
    imgs.forEach((im, i) => {
      const k = Math.min(bw / im.width, bh / im.height), w = im.width * k, h = im.height * k   // jamais déformée ni coupée
      page.drawImage(im, { x: M + (i % cols) * (bw + g) + (bw - w) / 2, y: y - Math.floor(i / cols) * (bh + g) - bh + (bh - h) / 2, width: w, height: h })
    })
  }
  const pages = doc.getPages()
  pages.forEach((p: any, i: number) => { const t = clean(`${q.number ? `Devis ${q.number}` : 'Devis'} · page ${i + 1} / ${pages.length}`); p.drawText(t, { x: R - F.widthOfTextAtSize(t, 7.5), y: 26, size: 7.5, font: F, color: grey }) })
  doc.setTitle(clean(`Devis ${q.number ?? ''} - ${est.name ?? ''}`)); doc.setLanguage('fr-FR')
  return doc.save()
}
