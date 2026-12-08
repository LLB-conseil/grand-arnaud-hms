import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { Button, Card, ErrorBox, Field, PageHeader } from '../components/ui'

type Factor = { id: string; friendly_name?: string | null; status: string; created_at: string }

function mfaError(e: unknown): string {
  const m = (e as { message?: string })?.message ?? ''
  if (/invalid|expired|code/i.test(m)) return 'Code incorrect ou expiré. Saisissez le code à 6 chiffres affiché en ce moment dans votre application.'
  return humanError(e)
}

/** Écran affiché après le mot de passe, quand la double authentification est activée. */
export function MfaChallenge() {
  const { signOut } = useAuth()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function submit(e: FormEvent) {
    e.preventDefault(); setError(null); setBusy(true)
    const f = await supabase.auth.mfa.listFactors()
    const factor = (f.data?.totp ?? []).find((x: Factor) => x.status === 'verified')
    if (!factor) { setBusy(false); setError('Aucun téléphone enregistré. Contactez l\'administrateur.'); return }
    const { error: err } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.replace(/\s/g, '') })
    setBusy(false)
    if (err) setError(mfaError(err))
  }
  return (
    <div className="flex min-h-screen items-center justify-center bg-nuit px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center font-serif text-4xl font-semibold tracking-wide text-ivoire">GRAND ARNAUD</div>
        <form onSubmit={submit} className="space-y-4 rounded-xl bg-ivoire p-6 shadow-xl">
          <h2 className="text-2xl font-semibold">Code de sécurité</h2>
          <p className="text-sm text-nuit/70">Ouvrez votre application d'authentification (Google Authenticator, Microsoft Authenticator…) et saisissez le code à 6 chiffres affiché pour Grand Arnaud.</p>
          <Field label="Code">
            <input className="input text-center text-2xl tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" maxLength={7} autoFocus required value={code} onChange={(e) => setCode(e.target.value)} />
          </Field>
          <ErrorBox message={error} />
          <Button type="submit" className="w-full" busy={busy}>Valider</Button>
          <button type="button" onClick={() => void signOut()} className="w-full text-center text-xs text-nuit/60 hover:text-nuit">Se déconnecter</button>
        </form>
      </div>
    </div>
  )
}

/** Page « Sécurité de mon compte » : activer ou retirer la double authentification. */
export default function MfaSettings() {
  const { roles } = useAuth()
  const [factors, setFactors] = useState<Factor[]>([])
  const [enroll, setEnroll] = useState<{ id: string; qr: string; secret: string } | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  async function load() {
    const { data } = await supabase.auth.mfa.listFactors()
    setFactors(((data?.all ?? data?.totp ?? []) as Factor[]))
  }
  useEffect(() => { void load() }, [])
  const active = factors.filter((f) => f.status === 'verified')

  async function start() {
    setError(null); setMsg(null); setBusy(true)
    // Un essai précédent non terminé bloque un nouvel enregistrement : on le retire
    for (const f of factors.filter((x) => x.status !== 'verified')) await supabase.auth.mfa.unenroll({ factorId: f.id })
    const { data, error: err } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Téléphone ${new Date().toLocaleDateString('fr-FR')}` })
    setBusy(false)
    if (err || !data) { setError(humanError(err)); return }
    setEnroll({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret })
  }
  async function confirm(e: FormEvent) {
    e.preventDefault()
    if (!enroll) return
    setError(null); setBusy(true)
    const { error: err } = await supabase.auth.mfa.challengeAndVerify({ factorId: enroll.id, code: code.replace(/\s/g, '') })
    setBusy(false)
    if (err) { setError(mfaError(err)); return }
    setEnroll(null); setCode(''); setMsg('Double authentification activée. À chaque connexion, le code de votre téléphone vous sera demandé.')
    void supabase.rpc('log_event', { p_action: 'VALIDATE', p_context: { double_authentification: 'activée' } })
    await load()
  }
  async function remove(id: string) {
    if (!window.confirm('Retirer la double authentification ? Votre compte ne sera plus protégé que par le mot de passe.')) return
    setError(null); setBusy(true)
    const { error: err } = await supabase.auth.mfa.unenroll({ factorId: id })
    setBusy(false)
    if (err) { setError(humanError(err)); return }
    void supabase.rpc('log_event', { p_action: 'VALIDATE', p_context: { double_authentification: 'retirée' } })
    setMsg('Double authentification retirée.')
    await load()
  }

  const sensitive = roles.some((r) => r === 'admin' || r === 'direction')
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Sécurité de mon compte" />
      <Card title="Double authentification">
        <div className="space-y-3 text-sm">
          <p>En plus du mot de passe, un code à 6 chiffres affiché sur votre téléphone est demandé à chaque connexion. Un mot de passe volé ne suffit plus pour entrer.</p>
          {sensitive && active.length === 0 && <p className="rounded bg-amber-50 p-2 text-amber-900">Fortement recommandé pour votre profil (administrateur ou direction) : vous avez accès à toutes les données clients et à la facturation.</p>}
          <ErrorBox message={error} />
          {msg && <p className="rounded bg-emerald-50 p-2 text-emerald-900">{msg}</p>}
          {active.length > 0 ? (
            <ul className="divide-y divide-beige-200">
              {active.map((f) => (
                <li key={f.id} className="flex items-center justify-between py-2">
                  <span>✓ Activée · {f.friendly_name || 'Téléphone'} · depuis le {new Date(f.created_at).toLocaleDateString('fr-FR')}</span>
                  <Button variant="ghost" busy={busy} onClick={() => void remove(f.id)}>Retirer</Button>
                </li>
              ))}
            </ul>
          ) : enroll ? (
            <form onSubmit={confirm} className="space-y-3">
              <ol className="ml-5 list-decimal space-y-1">
                <li>Installez sur votre téléphone <strong>Google Authenticator</strong> ou <strong>Microsoft Authenticator</strong> (gratuits).</li>
                <li>Dans l'application, touchez <strong>+</strong> puis <strong>Scanner un code QR</strong>, et visez ce code :</li>
              </ol>
              <img src={enroll.qr} alt="Code QR à scanner" className="mx-auto h-48 w-48 rounded bg-white p-2" />
              <p className="text-center text-xs text-nuit/60">Impossible de scanner ? Saisissez cette clé à la main : <code className="break-all">{enroll.secret}</code></p>
              <Field label="3. Saisissez le code à 6 chiffres affiché par l'application">
                <input className="input text-center text-xl tracking-[0.3em]" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required value={code} onChange={(e) => setCode(e.target.value)} />
              </Field>
              <div className="flex gap-2">
                <Button type="submit" busy={busy}>Activer</Button>
                <Button type="button" variant="ghost" onClick={() => { setEnroll(null); setCode('') }}>Annuler</Button>
              </div>
            </form>
          ) : (
            <Button busy={busy} onClick={() => void start()}>Activer la double authentification</Button>
          )}
          <p className="text-xs text-nuit/55">Téléphone perdu ? L'administrateur peut retirer la double authentification de votre compte depuis Supabase (Authentication › Users), puis vous la réactivez avec le nouveau téléphone.</p>
        </div>
      </Card>
    </div>
  )
}
