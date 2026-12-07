// Gestion des comptes – Grand Arnaud HMS
// Réservé aux personnes ayant le droit « users.admin » (administrateur).
// La clé administrateur Supabase (service role) reste ici, côté serveur : elle n'est jamais envoyée au navigateur.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const ROLES = ['admin', 'direction', 'reception', 'commercial', 'housekeeping', 'technique', 'finance']
class HttpError extends Error { constructor(public status: number, message: string) { super(message) } }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    const auth = req.headers.get('Authorization')
    if (!auth) throw new HttpError(401, 'Non connecté')
    const url = Deno.env.get('SUPABASE_URL')!
    const anon = req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY') || ''
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!service) throw new HttpError(500, 'Configuration serveur incomplète (clé administrateur indisponible).')

    // 1) qui appelle ? (avec SES droits)
    const me = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
    const { data: u } = await me.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
    if (!u?.user) throw new HttpError(401, 'Session expirée : reconnectez-vous.')
    const { data: allowed } = await me.rpc('has_perm', { p_code: 'users.admin' })
    if (!allowed) throw new HttpError(403, 'Réservé à l\'administrateur.')

    // 2) actions d'administration
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } })
    const body = await req.json().catch(() => ({}))

    if (body.action === 'list') {
      const { data, error } = await admin.auth.admin.listUsers({ perPage: 200 })
      if (error) throw new HttpError(500, error.message)
      return json(data.users.map((x) => ({ id: x.id, email: x.email, invited_at: x.invited_at, confirmed_at: x.email_confirmed_at, last_sign_in_at: x.last_sign_in_at, banned_until: (x as { banned_until?: string }).banned_until ?? null })))
    }

    if (body.action === 'invite') {
      const email = String(body.email ?? '').trim().toLowerCase()
      const fullName = String(body.full_name ?? '').trim()
      const roles = (Array.isArray(body.roles) ? body.roles : []).filter((r: string) => ROLES.includes(r))
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Adresse e-mail invalide.')
      if (!fullName) throw new HttpError(400, 'Indiquez le nom de la personne.')
      if (!roles.length) throw new HttpError(400, 'Choisissez au moins un rôle.')
      const origin = req.headers.get('origin') ?? undefined
      const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { data: { full_name: fullName }, redirectTo: origin })
      if (error) throw new HttpError(400, /already|registered|exists/i.test(error.message) ? 'Un compte existe déjà pour cette adresse.' : error.message)
      const id = data.user.id
      const { data: myProfile } = await admin.from('profiles').select('default_establishment_id').eq('id', u.user.id).single()
      await admin.from('profiles').upsert({ id, email, full_name: fullName, active: true, default_establishment_id: myProfile?.default_establishment_id ?? null })
      const ins = await admin.from('user_roles').insert(roles.map((role: string) => ({ user_id: id, role, granted_by: u.user.id })))
      if (ins.error) throw new HttpError(400, ins.error.message)
      await admin.from('audit_logs').insert({ actor_id: u.user.id, action: 'INVITE', table_name: 'profiles', record_id: id, context: { email, roles } })
      return json({ id })
    }

    if (body.action === 'set_active') {
      const id = String(body.user_id ?? '')
      const active = !!body.active
      if (id === u.user.id) throw new HttpError(400, 'Vous ne pouvez pas désactiver votre propre compte.')
      // passe par les droits de l'administrateur : les garde-fous de la base s'appliquent (dernier administrateur…)
      const up = await me.from('profiles').update({ active }).eq('id', id)
      if (up.error) throw new HttpError(400, up.error.message)
      const ban = await admin.auth.admin.updateUserById(id, { ban_duration: active ? 'none' : '876000h' })
      if (ban.error) throw new HttpError(400, ban.error.message)
      return json({ ok: true })
    }

    if (body.action === 'resend') {
      const email = String(body.email ?? '')
      const origin = req.headers.get('origin') ?? undefined
      const { error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: origin })
      if (error) {
        // compte déjà activé : on envoie plutôt un lien de réinitialisation du mot de passe
        const r = await me.auth.resetPasswordForEmail(email, { redirectTo: origin })
        if (r.error) throw new HttpError(400, r.error.message)
        return json({ sent: 'reset' })
      }
      return json({ sent: 'invite' })
    }

    throw new HttpError(400, 'Action inconnue')
  } catch (e) {
    console.error(e)
    return json({ error: e instanceof Error ? e.message : 'Erreur inattendue' }, e instanceof HttpError ? e.status : 500)
  }
})
