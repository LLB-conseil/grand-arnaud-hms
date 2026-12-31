// Formulaire public de demande : contrôle l'envoi et crée la demande dans le CRM.
// Ne renvoie jamais de donnée du logiciel, pas même si le contact est déjà connu.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
const FIELDS = ['kind', 'first_name', 'last_name', 'email', 'phone', 'company', 'date', 'date_alt', 'guests', 'message']

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'Méthode non admise.' }, 405)
  try {
    const raw = await req.text()
    if (raw.length > 12_000) return json({ error: 'Votre message est trop long.' }, 413)
    let b: Record<string, unknown>
    try { b = JSON.parse(raw) } catch { return json({ error: 'Envoi illisible.' }, 400) }
    // Champ invisible rempli ou envoi en moins de 3 secondes : robot. On répond « reçu » sans rien enregistrer.
    if (String(b.website ?? '') || Number(b.elapsed ?? 0) < 3000) return json({ ok: true })
    const p: Record<string, unknown> = { flexible: b.flexible === true, rooms: b.rooms === true }
    for (const k of FIELDS) p[k] = String(b[k] ?? '').trim()
    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'inconnue'
    const salt = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${ip}|${salt}`)))).map((x) => x.toString(16).padStart(2, '0')).join('')
    const db = createClient(Deno.env.get('SUPABASE_URL')!, salt, { auth: { persistSession: false, autoRefreshToken: false } })
    const r = await db.rpc('submit_lead', { p, p_ip_hash: hash })
    if (r.error) throw r.error
    if (r.data.ok) return json({ ok: true })
    return r.data.reason === 'trop' ? json({ error: 'Trop de demandes envoyées. Appelez-nous, ou réessayez dans une heure.' }, 429)
      : json({ error: 'Vérifiez le nom, l\'adresse e-mail, les dates et le nombre de personnes.' }, 400)
  } catch (e) {
    console.error(e)
    return json({ error: "Votre demande n'a pas pu être envoyée. Réessayez dans quelques minutes, ou appelez-nous." }, 500)
  }
})
