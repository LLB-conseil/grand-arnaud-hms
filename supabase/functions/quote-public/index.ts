// Page publique d'un devis : lecture, PDF et acceptation par le client, avec le jeton de son lien.
// - Pas de connexion : le jeton (244 bits aléatoires) fait office de clé ; la base n'en garde que l'empreinte.
// - Ne renvoie que ce qui figure sur le devis. Aucune liste, aucune recherche.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import * as PDFLib from 'npm:pdf-lib@1.17.1'
import { encodeBase64 } from 'jsr:@std/encoding@1/base64'
import { person, quotePdf } from './pdf.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
const hex = async (d: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', d))).map((b) => b.toString(16).padStart(2, '0')).join('')
const REASONS: Record<string, [number, string]> = {
  inconnu: [404, "Ce lien n'est pas valable. Demandez-en un nouveau au château."],
  deja_accepte: [409, 'Ce devis est déjà accepté.'],
  indisponible: [409, "Ce devis n'est plus d'actualité. Contactez le château pour recevoir la dernière version."],
  expire: [409, 'La date de validité de ce devis est dépassée. Contactez le château pour le renouveler.'],
  nom: [400, 'Indiquez votre nom et votre prénom.'],
  conflit: [409, "Le devis n'a pas pu être confirmé en ligne. Rien n'est engagé : le château est prévenu et va vous recontacter."],
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    if (req.method !== 'POST') return json({ error: 'Méthode non admise.' }, 405)
    const body = await req.json().catch(() => ({}))
    const token = String(body.token ?? '')
    if (!/^[0-9a-f]{64}$/.test(token)) return json({ error: REASONS.inconnu[1], reason: 'inconnu' }, 404)
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
    const hash = await hex(new TextEncoder().encode(token))
    const link = await db.from('quote_links').select('quote_id').eq('token_hash', hash).is('revoked_at', null).maybeSingle()
    if (link.error) throw link.error
    if (!link.data) return json({ error: REASONS.inconnu[1], reason: 'inconnu' }, 404)
    const id = link.data.quote_id

    const load = async () => {
      const [q, items, est, acc] = await Promise.all([
        db.from('quotes').select('*, contacts(*), companies(*), events(reference, title, start_at, guests_count, status)').eq('id', id).single(),
        db.from('quote_items').select('*').eq('quote_id', id).order('sort_order').order('id'),
        db.from('establishments').select('*').order('created_at').limit(1).single(),
        db.from('quote_acceptances').select('signer_name, signer_role, accepted_at').eq('quote_id', id).maybeSingle(),
      ])
      for (const r of [q, items, est, acc]) if (r.error) throw r.error
      return { q: q.data, items: items.data ?? [], est: est.data, acc: acc.data }
    }
    const photosOf = async (paths: string[]) => {
      const out: { bytes: Uint8Array; png: boolean }[] = []
      for (const path of (paths ?? []).filter((p) => /^devis\/[\w.-]+\.(jpe?g|png)$/i.test(p)).slice(0, 6)) {
        const f = await db.storage.from('branding').download(path)
        if (!f.error && f.data) out.push({ bytes: new Uint8Array(await f.data.arrayBuffer()), png: /png$/i.test(path) })
      }
      return out
    }
    const pdfOf = async (d: Awaited<ReturnType<typeof load>>) => quotePdf(PDFLib, d, await photosOf(d.q.photo_paths), d.acc ? { name: d.acc.signer_name, role: d.acc.signer_role, at: d.acc.accepted_at, ref: d.q.signature_ref } : undefined)
    const d = await load()
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date())
    const closed = ['perdu', 'annule', 'termine'].includes(d.q.events?.status ?? '')
    const state = d.q.status === 'accepte' ? 'accepte' : d.q.status !== 'envoye' || closed ? 'indisponible' : d.q.valid_until && d.q.valid_until < today ? 'expire' : 'ouvert'
    const contact = { name: d.est.name, phone: d.est.phone, email: d.est.email }

    if (body.action === 'view') {
      if (state === 'indisponible') return json({ state, contact })   // devis remplacé ou refusé : son contenu n'est plus montré
      const { q } = d
      return json({
        state, contact, number: q.number, version: q.version, title: q.title, valid_until: q.valid_until, intro: q.intro_text,
        customer: q.companies?.name ?? person(q.customer_snapshot ?? q.contacts), signer: person(q.customer_snapshot ?? q.contacts), company: !!q.companies,
        event: q.events ? { date: q.events.start_at, guests: q.events.guests_count } : null,
        items: d.items.map((i) => ({ section: i.section, label: i.label, description: i.description, quantity: i.quantity, line_ht: i.line_ht })),
        total_ht: q.total_ht, total_vat: q.total_vat, total_ttc: q.total_ttc, discount_pct: q.global_discount_pct, deposit_pct: q.deposit_pct,
        terms: [['Conditions commerciales', q.commercial_terms], ["Conditions d'annulation", q.cancellation_terms], ['Modalités de paiement', q.payment_terms]].filter(([, t]) => t),
        accepted: d.acc ? { name: d.acc.signer_name, at: d.acc.accepted_at } : q.accepted_at ? { name: null, at: q.accepted_at } : null,
      })
    }
    if (body.action === 'pdf') {
      if (state === 'indisponible') return json({ error: REASONS.indisponible[1], reason: state }, 409)
      if (d.acc && d.q.pdf_path) {   // devis accepté : on rend le document conservé, à l'identique
        const f = await db.storage.from('generated-documents').download(d.q.pdf_path)
        if (!f.error && f.data) return json({ pdf: encodeBase64(new Uint8Array(await f.data.arrayBuffer())), number: d.q.number })
      }
      return json({ pdf: encodeBase64(await pdfOf(d)), number: d.q.number })
    }
    if (body.action === 'accept') {
      if (body.agree !== true) return json({ error: "Cochez la case d'accord avant d'accepter.", reason: 'accord' }, 400)
      // Le client accepte le montant qu'il a sous les yeux
      if (Number(body.total_ttc) !== Number(d.q.total_ttc)) return json({ error: 'Le devis a changé. Rechargez la page.', reason: 'change' }, 409)
      const r = await db.rpc('accept_quote_online', {
        p_token_hash: hash, p_name: String(body.name ?? '').slice(0, 120), p_role: String(body.role ?? '').slice(0, 120),
        p_ip: (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || null, p_user_agent: req.headers.get('user-agent'),
      })
      if (r.error) throw r.error
      if (!r.data.ok) { const [s, m] = REASONS[r.data.reason] ?? REASONS.conflit; return json({ error: m, reason: r.data.reason }, s) }
      // Exemplaire accepté : conservé avec son empreinte. Un souci ici n'annule pas l'acceptation, déjà enregistrée.
      try {
        const pdf = await pdfOf(await load()), path = `devis/${id}.pdf`
        const up = await db.storage.from('generated-documents').upload(path, pdf, { contentType: 'application/pdf', upsert: true })
        if (up.error) throw up.error
        await db.from('quotes').update({ pdf_path: path }).eq('id', id)
        await db.from('quote_acceptances').update({ pdf_sha256: await hex(pdf) }).eq('quote_id', id)
      } catch (e) { console.error('PDF accepté non conservé', e) }
      return json({ ok: true })
    }
    return json({ error: 'Action inconnue.' }, 400)
  } catch (e) {
    console.error(e)
    return json({ error: "La page ne répond pas pour l'instant. Réessayez dans quelques minutes." }, 500)
  }
})
