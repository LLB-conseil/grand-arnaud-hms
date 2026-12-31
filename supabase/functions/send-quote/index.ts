// Envoi des devis et des relances par e-mail, depuis la boîte Microsoft 365 du château (Microsoft Graph).
// - Les droits de la personne connectée s'appliquent (quotes.write) ; un envoi = une action humaine, jamais automatique.
// - Les accès Microsoft (MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET) sont des secrets du serveur, jamais envoyés au navigateur.
// - L'expéditeur vient des réglages (settings « email_expediteur ») : le navigateur ne peut pas le choisir.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import * as PDFLib from 'npm:pdf-lib@1.17.1'
import { encodeBase64 } from 'jsr:@std/encoding@1/base64'
import { quotePdf } from './pdf.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
class HttpError extends Error { constructor(public status: number, message: string) { super(message) } }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
const isMail = (s: string) => s.length <= 254 && /^[^\s@<>,;"']+@[^\s@<>,;"']+\.[^\s@<>,;"']+$/.test(s)
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const list = (v: unknown) => [...new Set(String(v ?? '').split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean))]

async function graphToken(): Promise<string> {
  const [tenant, id, secret] = ['MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET'].map((k) => Deno.env.get(k)?.trim())
  if (!tenant || !id || !secret) throw new HttpError(503, "L'envoi d'e-mails n'est pas encore relié à Microsoft 365. Rien n'a été envoyé.")
  const r = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: id, client_secret: secret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.access_token) {
    console.error('Microsoft token', r.status, j.error, j.error_codes)
    throw new HttpError(502, "Microsoft 365 refuse la connexion (accès expiré ou incorrect). Rien n'a été envoyé.")
  }
  return j.access_token
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    const auth = req.headers.get('Authorization')
    if (!auth) throw new HttpError(401, 'Non connecté')
    const url = Deno.env.get('SUPABASE_URL')!, service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!service) throw new HttpError(500, 'Configuration serveur incomplète.')
    const anon = req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY') || ''
    const me = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
    const { data: u } = await me.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
    if (!u?.user) throw new HttpError(401, 'Session expirée : reconnectez-vous.')
    const { data: allowed } = await me.rpc('has_perm', { p_code: 'quotes.write' })
    if (!allowed) throw new HttpError(403, "Votre profil ne permet pas d'envoyer des devis.")
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } })
    const body = await req.json().catch(() => ({}))
    const id = String(body.quote_id ?? '')

    const load = async () => {
      const [q, items, est] = await Promise.all([
        me.from('quotes').select('*, contacts(*), companies(*), events(reference, title, start_at, guests_count, status)').eq('id', id).maybeSingle(),
        me.from('quote_items').select('*').eq('quote_id', id).order('sort_order').order('id'),
        me.from('establishments').select('*').order('created_at').limit(1).single(),
      ])
      if (q.error || !q.data) throw new HttpError(404, 'Devis introuvable.')
      if (items.error || est.error) throw new HttpError(500, 'Lecture du devis impossible.')
      if (!items.data.length) throw new HttpError(400, 'Ce devis est vide : ajoutez au moins une ligne.')
      return { q: q.data, items: items.data, est: est.data }
    }
    let d = await load()
    // Photos choisies dans le modèle (dossier « devis/ » uniquement) ; une photo illisible n'empêche pas l'envoi
    const photos: { bytes: Uint8Array; png: boolean }[] = []
    let weight = 0
    for (const path of ((d.q.photo_paths ?? []) as string[]).filter((p) => /^devis\/[\w.-]+\.(jpe?g|png)$/i.test(p)).slice(0, 6)) {
      const f = await admin.storage.from('branding').download(path)
      if (f.error || !f.data || weight + f.data.size > 2_000_000) { console.warn('photo ignorée', path); continue }
      weight += f.data.size; photos.push({ bytes: new Uint8Array(await f.data.arrayBuffer()), png: /png$/i.test(path) })
    }

    if (body.action === 'preview') return json({ pdf: encodeBase64(await quotePdf(PDFLib, d, photos)) })
    if (body.action !== 'send') throw new HttpError(400, 'Action inconnue.')

    if (d.q.origin === 'labevent') throw new HttpError(409, "Ce devis vient de LabEvent : envoyez-le ou relancez-le depuis LabEvent.")
    const kind = body.kind === 'relance' ? 'relance' : 'devis'
    const to = list(body.to), cc = list(body.cc), subject = String(body.subject ?? '').replace(/[\r\n]+/g, ' ').trim(), text = String(body.body ?? '').trim()
    if (!to.length) throw new HttpError(400, "Indiquez l'adresse du client.")
    if (to.length + cc.length > 10) throw new HttpError(400, '10 destinataires au maximum.')
    const bad = [...to, ...cc].find((x) => !isMail(x)); if (bad) throw new HttpError(400, `Adresse invalide : ${bad}`)
    if (!subject || subject.length > 200) throw new HttpError(400, "L'objet est obligatoire (200 caractères au plus).")
    if (!text || text.length > 10000) throw new HttpError(400, 'Le message est obligatoire (10 000 caractères au plus).')
    if (kind === 'relance' ? d.q.status !== 'envoye' : !['brouillon', 'envoye'].includes(d.q.status)) throw new HttpError(409, 'Ce devis ne peut plus être envoyé (accepté, refusé ou remplacé).')

    const site = body.with_link === true ? await admin.from('settings').select('value').eq('key', 'adresse_du_site').eq('establishment_id', d.q.establishment_id).maybeSingle() : null
    const base = String((site?.data?.value as { url?: string } | null)?.url ?? '').replace(/\/+$/, '')
    if (body.with_link === true && !/^https:\/\/[\w.-]+$/.test(base)) throw new HttpError(503, "L'adresse du site n'est pas réglée : retirez le lien d'acceptation. Rien n'a été envoyé.")
    const { data: s } = await admin.from('settings').select('value').eq('key', 'email_expediteur').eq('establishment_id', d.q.establishment_id).maybeSingle()
    const sender = String((s?.value as { adresse?: string } | null)?.adresse ?? '')
    if (!isMail(sender)) throw new HttpError(503, "L'adresse d'expédition n'est pas réglée. Rien n'a été envoyé.")
    // Connexion à Microsoft vérifiée AVANT de numéroter et figer le devis
    const token = await graphToken()

    // Réservation de l'envoi : refuse le double clic (index unique sur les envois en cours)
    // Un envoi resté « en cours » plus de 5 minutes a été interrompu : on le clôt pour ne pas bloquer le devis
    await admin.from('email_messages').update({ status: 'echec', error: 'Envoi interrompu : vérifiez les éléments envoyés.', finished_at: new Date().toISOString() }).eq('quote_id', id).eq('status', 'en_cours').lt('created_at', new Date(Date.now() - 300_000).toISOString())
    const log = await admin.from('email_messages').insert({ establishment_id: d.q.establishment_id, kind, quote_id: id, contact_id: d.q.contact_id, sender, recipients: to, cc, subject, body: text, sent_by: u.user.id }).select('id').single()
    if (log.error) throw log.error.code === '23505' ? new HttpError(409, "Un envoi de ce devis est déjà en cours. Patientez quelques secondes.") : new HttpError(500, "L'envoi n'a pas pu être enregistré. Rien n'est parti.")
    const finish = (status: string, error?: string) => admin.from('email_messages').update({ status, error: error ?? null, finished_at: new Date().toISOString() }).eq('id', log.data.id)

    try {
      if (d.q.status === 'brouillon') {
        const m = await me.rpc('mark_quote_sent', { p_quote: id })
        if (m.error) throw new HttpError(400, m.error.message)
        d = await load()
      }
      const pdf = encodeBase64(await quotePdf(PDFLib, d, photos))
      let button = ''
      if (base) {
        const l = await me.rpc('create_quote_link', { p_quote: id })
        if (l.error) throw new HttpError(500, "Le lien d'acceptation n'a pas pu être créé. L'e-mail n'est pas parti.")
        button = `<p style="margin:24px 0"><a href="${base}/votre-devis#${l.data}" style="background:#1B2A41;color:#ffffff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:bold">Consulter et accepter le devis en ligne</a></p>`
      }
      const html = `<div style="font-family:Calibri,Arial,sans-serif;font-size:15px;color:#1B2A41">${text.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}${button}</div>`
      const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sender)}/sendMail`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: {
            subject, body: { contentType: 'HTML', content: html },
            toRecipients: to.map((address) => ({ emailAddress: { address } })), ccRecipients: cc.map((address) => ({ emailAddress: { address } })),
            attachments: [{ '@odata.type': '#microsoft.graph.fileAttachment', name: `Devis ${String(d.q.number ?? '').replace(/[^\w.-]/g, '-')}.pdf`, contentType: 'application/pdf', contentBytes: pdf }],
          }, saveToSentItems: true,
        }),
      })
      if (r.status !== 202) {
        const e = await r.json().catch(() => ({})); console.error('Graph sendMail', r.status, e?.error?.code)
        throw new HttpError(502, `Microsoft 365 a refusé l'envoi (${e?.error?.code ?? r.status}). L'e-mail n'est pas parti.`)
      }
    } catch (e) {
      const msg = e instanceof HttpError ? e.message : "L'envoi a échoué. Vérifiez les éléments envoyés avant de recommencer."
      await finish('echec', msg)
      if (!(e instanceof HttpError)) console.error(e)
      throw new HttpError(e instanceof HttpError ? e.status : 500, msg)
    }
    await finish('envoye')
    if (d.q.contact_id) await admin.from('interactions').insert({ establishment_id: d.q.establishment_id, contact_id: d.q.contact_id, lead_id: d.q.lead_id, kind: 'email', subject, body: text, created_by: u.user.id })
    return json({ ok: true, number: d.q.number })
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status)
    console.error(e); return json({ error: 'Erreur inattendue du service.' }, 500)
  }
})
