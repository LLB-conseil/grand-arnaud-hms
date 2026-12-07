// Assistant IA – Grand Arnaud HMS
// - Agit avec les droits de la personne connectée (son jeton), jamais avec une clé administrateur :
//   les règles de sécurité de la base (RLS) s'appliquent à chaque lecture et écriture.
// - Ne fait que proposer : une facture lue reste « à valider », un brouillon n'est jamais envoyé.
// - La clé du fournisseur IA est un secret de la fonction (ANTHROPIC_API_KEY), jamais exposé au navigateur.
// - Données personnelles minimisées : ni e-mail ni téléphone des clients ne sont transmis.
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const MODEL = Deno.env.get('AI_MODEL') ?? 'claude-sonnet-5-5'

class HttpError extends Error { constructor(public status: number, message: string) { super(message) } }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405)
  try {
    const auth = req.headers.get('Authorization')
    if (!auth) throw new HttpError(401, 'Non connecté')
    const anon = req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY') || ''
    if (!anon) throw new HttpError(500, 'Configuration Supabase incomplète (clé publique).')
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
    const { data: u, error: ue } = await sb.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
    if (ue || !u?.user) throw new HttpError(401, 'Session expirée : reconnectez-vous.')
    const { data: allowed } = await sb.rpc('ai_available')
    if (!allowed) throw new HttpError(403, "L'assistant IA est désactivé (Paramètres › Automatisations) ou votre profil n'y a pas accès.")
    const key = Deno.env.get('ANTHROPIC_API_KEY')
    if (!key) throw new HttpError(503, "La clé du service IA n'est pas encore configurée dans Supabase (Edge Functions › Secrets › ANTHROPIC_API_KEY).")

    const body = await req.json().catch(() => ({}))
    const ctx = { sb, key, userId: u.user.id }
    switch (body.task) {
      case 'extract_invoice': return json(await extractInvoice(ctx, String(body.id ?? '')))
      case 'draft_reply': return json(await draftReply(ctx, String(body.id ?? ''), String(body.instructions ?? '')))
      case 'draft_quote_intro': return json(await draftQuoteIntro(ctx, String(body.id ?? ''), String(body.instructions ?? '')))
      default: throw new HttpError(400, 'Tâche inconnue')
    }
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500
    console.error(e)
    return json({ error: e instanceof Error ? e.message : 'Erreur inattendue' }, status)
  }
})

type Ctx = { sb: SupabaseClient; key: string; userId: string }
type Block = Record<string, unknown>

async function claude(ctx: Ctx, system: string, content: Block[], maxTokens = 1500): Promise<string> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': ctx.key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, system, messages: [{ role: 'user', content }] }),
  })
  if (!res.ok) {
    const t = await res.text()
    console.error('IA', res.status, t.slice(0, 500))
    if (res.status === 401) throw new HttpError(502, 'Clé du service IA refusée : vérifiez le secret ANTHROPIC_API_KEY.')
    if (res.status === 429) throw new HttpError(503, 'Service IA momentanément saturé : réessayez dans une minute.')
    if (res.status === 400 && /credit|billing/i.test(t)) throw new HttpError(503, 'Crédit du compte IA épuisé.')
    throw new HttpError(502, `Le service IA a répondu une erreur (${res.status}).`)
  }
  const data = await res.json()
  return (data.content ?? []).filter((b: Block) => b.type === 'text').map((b: Block) => b.text).join('\n').trim()
}

async function log(ctx: Ctx, question: string, tools: string[], summary: string) {
  await ctx.sb.from('ai_interactions').insert({ user_id: ctx.userId, question, tools_called: tools, answer_summary: summary.slice(0, 300), model: MODEL })
}

async function perm(ctx: Ctx, code: string) {
  const { data } = await ctx.sb.rpc('has_perm', { p_code: code })
  if (!data) throw new HttpError(403, 'Droit insuffisant pour cette action.')
}

function parseJson(t: string): Record<string, unknown> {
  const s = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim()
  const start = s.indexOf('{'), end = s.lastIndexOf('}')
  if (start < 0 || end < 0) throw new HttpError(502, "La réponse de l'IA est illisible : saisissez la facture à la main.")
  return JSON.parse(s.slice(start, end + 1))
}

function b64(buf: ArrayBuffer) {
  const bytes = new Uint8Array(buf); let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\b(sas|sarl|sa|eurl|sasu|sci|ets|etablissements)\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
const money = (v: unknown) => { if (v === null || v === undefined || v === '') return null; const n = Number(String(v).replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) / 100 : null }
const isoDate = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)

/* ----------------------- Lecture de facture fournisseur ----------------------- */
async function extractInvoice(ctx: Ctx, id: string) {
  await perm(ctx, 'finance.write')
  const { data: si, error } = await ctx.sb.from('supplier_invoices').select('*').eq('id', id).single()
  if (error || !si) throw new HttpError(404, 'Facture introuvable.')
  if (si.status === 'valide' || si.status === 'rejete') throw new HttpError(409, 'Facture déjà validée ou rejetée.')
  const file = await ctx.sb.storage.from('supplier-invoices').download(si.file_path)
  if (file.error || !file.data) throw new HttpError(404, 'Fichier introuvable.')
  const buf = await file.data.arrayBuffer()
  if (buf.byteLength > 15 * 1024 * 1024) throw new HttpError(413, 'Fichier trop lourd pour la lecture automatique.')

  const [{ data: cats }, { data: sups }] = await Promise.all([
    ctx.sb.from('expense_categories').select('id, code, name').eq('active', true),
    ctx.sb.from('suppliers').select('id, name, default_category_id').eq('active', true),
  ])
  let doc: Block
  if (si.file_mime === 'application/pdf') doc = { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64(buf) } }
  else if (si.file_mime.startsWith('image/')) doc = { type: 'image', source: { type: 'base64', media_type: si.file_mime, data: b64(buf) } }
  else doc = { type: 'text', text: `Facture électronique (XML) :\n${new TextDecoder().decode(buf).slice(0, 120_000)}` }

  const system = `Tu lis des factures de fournisseurs pour un château-hôtel en France. Tu recopies uniquement ce qui est écrit sur le document.
Si une information est absente ou illisible, mets null : n'invente jamais et ne calcule pas un montant qui n'est pas imprimé.
Réponds uniquement par un objet JSON, sans texte autour.`
  const prompt = `Extrais de cette facture :
{"fournisseur": string|null, "siret_fournisseur": string|null, "numero": string|null, "date_facture": "AAAA-MM-JJ"|null, "date_echeance": "AAAA-MM-JJ"|null,
 "montant_ht": number|null, "montant_tva": number|null, "montant_ttc": number|null, "devise": string|null,
 "objet": "résumé en moins de 12 mots de ce qui est acheté"|null,
 "categorie_suggeree": un des codes ${JSON.stringify((cats ?? []).map((c) => `${c.code} (${c.name})`))} ou null,
 "est_un_avoir": boolean, "remarques": "ce qui est douteux ou illisible"|null}`
  const raw = await claude(ctx, system, [doc, { type: 'text', text: prompt }], 1200)
  const x = parseJson(raw)

  const ht = money(x.montant_ht), vat = money(x.montant_tva), ttc = money(x.montant_ttc)
  const warnings: string[] = []
  const consistent = ht !== null && vat !== null && ttc !== null && Math.abs(ht + vat - ttc) <= 0.02
  if (ht !== null && vat !== null && ttc !== null && !consistent) warnings.push('HT + TVA ne correspond pas au TTC lu : montants non repris, à saisir.')
  if (x.est_un_avoir) warnings.push('Le document semble être un avoir.')
  if (x.devise && String(x.devise).toUpperCase() !== 'EUR' && x.devise !== '€') warnings.push(`Devise : ${x.devise}.`)
  if (x.remarques) warnings.push(String(x.remarques))

  // rapprochement prudent du fournisseur : correspondance de nom uniquement
  const name = typeof x.fournisseur === 'string' ? norm(x.fournisseur) : ''
  const sup = name ? (sups ?? []).find((s) => { const n = norm(s.name); return n && (n === name || name.includes(n) || n.includes(name)) }) : undefined
  if (x.fournisseur && !sup) warnings.push(`Fournisseur « ${x.fournisseur} » absent de vos prestataires : à créer dans CRM › Prestataires puis à choisir.`)
  const cat = sup?.default_category_id ?? (cats ?? []).find((c) => c.code === x.categorie_suggeree)?.id ?? null

  // on ne remplace jamais ce qu'une personne a déjà saisi
  const date = isoDate(x.date_facture)
  const patch: Record<string, unknown> = { status: 'extrait', extracted: x, extraction_engine: MODEL, extraction_confidence: consistent && x.numero && date ? 0.8 : 0.5 }
  const fill = (k: string, v: unknown) => { if (v !== null && v !== undefined && (si[k] === null || si[k] === undefined)) patch[k] = v }
  fill('supplier_id', sup?.id ?? null)
  fill('invoice_number', typeof x.numero === 'string' ? x.numero.trim() : null)
  fill('invoice_date', date)
  fill('due_date', isoDate(x.date_echeance))
  if (consistent) { fill('amount_ht', ht); fill('amount_vat', vat); fill('amount_ttc', ttc) }
  fill('category_id', cat)
  fill('accounting_month', date ? `${date.slice(0, 7)}-01` : null)
  fill('description', typeof x.objet === 'string' ? x.objet : null)
  const up = await ctx.sb.from('supplier_invoices').update(patch).eq('id', id)
  if (up.error) throw new HttpError(400, up.error.message)

  await log(ctx, 'Lecture automatique d\'une facture fournisseur', ['supplier_invoices', 'storage:supplier-invoices'], `n° ${x.numero ?? '?'} – TTC ${ttc ?? '?'}`)
  return { extracted: x, warnings }
}

/* ------------------------ Contexte commun de l'établissement ------------------------ */
async function venueContext(ctx: Ctx) {
  const today = new Date().toISOString().slice(0, 10)
  const [{ data: est }, { data: spaces }, { data: items }, { data: prices }] = await Promise.all([
    ctx.sb.from('establishments').select('name, address_line, postal_code, city, phone, email, website').limit(1).single(),
    ctx.sb.from('event_spaces').select('name, surface_m2, capacities, indoor').eq('active', true).order('sort_order'),
    ctx.sb.from('catalog_items').select('id, name, unit, vat_rate, description').eq('active', true),
    ctx.sb.from('catalog_prices').select('item_id, price_ht, valid_from, valid_to, price_lists(code)').lte('valid_from', today),
  ])
  const cur = (prices ?? []).filter((p) => !p.valid_to || p.valid_to > today)
  const catalogue = (items ?? []).map((i) => {
    const p = cur.find((x) => x.item_id === i.id && (x.price_lists as { code?: string } | null)?.code === 'standard')
    return `- ${i.name}${i.description ? ` (${i.description})` : ''} : ${p ? `${Number(p.price_ht)} € HT / ${i.unit}` : 'prix sur devis'}`
  }).join('\n')
  const salles = (spaces ?? []).map((s) => `- ${s.name}${s.surface_m2 ? ` ${Number(s.surface_m2)} m²` : ''}${s.indoor === false ? ' (extérieur)' : ''} : ${Object.entries(s.capacities ?? {}).map(([k, v]) => `${k} ${v}`).join(', ') || 'capacité non renseignée'}`).join('\n')
  return `Établissement : ${est?.name ?? 'Château Grand Arnaud'}, ${[est?.address_line, est?.postal_code, est?.city].filter(Boolean).join(' ')}. Téléphone ${est?.phone ?? '—'}, ${est?.email ?? ''}, ${est?.website ?? ''}.
9 suites (hébergement exclusif).
Espaces :
${salles || '(non renseignés)'}
Catalogue (prix HT indicatifs) :
${catalogue || '(non renseigné)'}`
}

const WRITING_RULES = `Règles impératives :
- Français soigné, vouvoiement, ton chaleureux et haut de gamme, sans superlatifs creux ni emojis.
- N'utilise QUE les informations fournies. N'invente aucun prix, aucune prestation, aucune disponibilité, aucun nom.
- Si une information manque (prix, disponibilité, détail), écris que l'équipe la confirmera, ou mets [à compléter].
- Ne confirme jamais une réservation ou une option : propose un échange, une visite ou un devis.
- Signature : « L'équipe du Château Grand Arnaud » suivie des coordonnées fournies.`

/* ------------------------ Brouillon de réponse à une demande ------------------------ */
async function draftReply(ctx: Ctx, leadId: string, instructions: string) {
  await perm(ctx, 'crm.read')
  const { data: lead, error } = await ctx.sb.from('leads')
    .select('title, stage, desired_date, desired_date_alt, guests_count, budget_estimate, needs, contacts(first_name, last_name, partner_first_name, partner_last_name, category), event_types(name, activity)')
    .eq('id', leadId).single()
  if (error || !lead) throw new HttpError(404, 'Demande introuvable.')
  const { data: hist } = await ctx.sb.from('interactions').select('kind, subject, body, occurred_at').eq('lead_id', leadId).order('occurred_at', { ascending: false }).limit(6)

  // disponibilité factuelle de la date souhaitée (espaces fermement réservés), sans nommer les autres clients
  let dispo = 'Date souhaitée non précisée.'
  if (lead.desired_date) {
    const d = lead.desired_date
    const { data: busy } = await ctx.sb.from('event_space_bookings').select('event_spaces(name)').eq('firm', true)
      .overlaps('slot', `[${d}T00:00:00+01:00,${d}T23:59:59+01:00)`)
    dispo = busy?.length
      ? `Le ${d}, espaces déjà réservés : ${[...new Set(busy.map((b) => (b.event_spaces as { name?: string } | null)?.name))].join(', ')}. Ne promets pas la date : propose de vérifier ensemble ou une date alternative.`
      : `Le ${d}, aucun espace n'est réservé ferme dans le planning (disponibilité à confirmer par l'équipe, ne pas la garantir).`
  }
  const c = lead.contacts as Record<string, string | null> | null
  const client = c ? [c.first_name, c.last_name].filter(Boolean).join(' ') + (c.partner_first_name ? ` et ${[c.partner_first_name, c.partner_last_name].filter(Boolean).join(' ')}` : '') : 'le client'
  const facts = `Demande : ${lead.title}
Type : ${(lead.event_types as { name?: string } | null)?.name ?? 'non précisé'}
Client : ${client}
Date souhaitée : ${lead.desired_date ?? 'non précisée'}${lead.desired_date_alt ? ` (ou ${lead.desired_date_alt})` : ''}
Nombre de personnes : ${lead.guests_count ?? 'non précisé'}
Budget indiqué : ${lead.budget_estimate ?? 'non précisé'}
Besoins exprimés : ${lead.needs ?? '—'}
${dispo}
Derniers échanges :
${(hist ?? []).map((h) => `- ${h.occurred_at?.slice(0, 10)} ${h.kind} : ${h.subject ?? ''} ${(h.body ?? '').slice(0, 400)}`).join('\n') || '(aucun)'}`

  const raw = await claude(ctx, `Tu aides l'équipe commerciale du Château Grand Arnaud (mariages, séminaires, événements privés, près de Bordeaux) à rédiger des e-mails.\n${WRITING_RULES}\nRéponds uniquement par un JSON {"objet": string, "message": string}.`,
    [{ type: 'text', text: `${await venueContext(ctx)}\n\n${facts}\n\nConsignes de la personne qui rédige : ${instructions || 'réponse de premier contact'}\n\nRédige le brouillon de l'e-mail de réponse.` }], 1500)
  const x = parseJson(raw)
  await log(ctx, 'Brouillon de réponse à une demande commerciale', ['leads', 'interactions', 'event_spaces', 'catalog'], String(x.objet ?? ''))
  return { subject: String(x.objet ?? ''), body: String(x.message ?? '') }
}

/* ------------------------- Texte d'introduction d'un devis ------------------------- */
async function draftQuoteIntro(ctx: Ctx, quoteId: string, instructions: string) {
  await perm(ctx, 'quotes.write')
  const { data: q, error } = await ctx.sb.from('quotes')
    .select('status, title, activity, contacts(first_name, last_name, partner_first_name, partner_last_name), events(title, start_at, end_at, guests_count, seminar_format, event_types(name))')
    .eq('id', quoteId).single()
  if (error || !q) throw new HttpError(404, 'Devis introuvable.')
  if (q.status !== 'brouillon') throw new HttpError(409, 'Seul un devis en brouillon peut être modifié.')
  const { data: lines } = await ctx.sb.from('quote_items').select('label, quantity, unit, section').eq('quote_id', quoteId).order('sort_order')
  const ev = q.events as Record<string, unknown> | null
  const c = q.contacts as Record<string, string | null> | null
  const facts = `Devis : ${q.title ?? ''} (${q.activity ?? ''})
Client : ${c ? [c.first_name, c.last_name].filter(Boolean).join(' ') + (c.partner_first_name ? ` et ${c.partner_first_name}` : '') : '—'}
Événement : ${ev ? `${ev.title}, du ${String(ev.start_at ?? '').slice(0, 10)} au ${String(ev.end_at ?? '').slice(0, 10)}, ${ev.guests_count ?? '?'} personnes` : '—'}
Prestations du devis : ${(lines ?? []).map((l) => `${l.label} (${Number(l.quantity)} ${l.unit ?? ''})`).join(' ; ') || '—'}`
  const text = await claude(ctx, `Tu rédiges le paragraphe d'introduction des devis du Château Grand Arnaud.\n${WRITING_RULES}\nPas de montant dans l'introduction (ils figurent dans le tableau). 4 à 7 phrases. Réponds uniquement par le texte, sans signature.`,
    [{ type: 'text', text: `${facts}\n\nConsignes : ${instructions || 'introduction personnalisée et chaleureuse'}` }], 700)
  await log(ctx, 'Brouillon d\'introduction de devis', ['quotes', 'quote_items'], text.slice(0, 120))
  return { text }
}
