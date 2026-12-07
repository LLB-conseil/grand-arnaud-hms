import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { humanError } from '../lib/errors'
import { Button, ErrorBox, Field } from '../components/ui'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setError(humanError(error))
    setBusy(false)
  }

  async function reset() {
    if (!email) { setError('Saisissez votre email pour recevoir le lien de réinitialisation.'); return }
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
    if (error) setError(humanError(error))
    else setInfo('Un email de réinitialisation vous a été envoyé.')
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-nuit px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="font-serif text-4xl font-semibold tracking-wide text-ivoire">GRAND ARNAUD</div>
          <div className="mt-1 text-xs uppercase tracking-[0.25em] text-or-light">Hotel Management System</div>
        </div>
        <form onSubmit={submit} className="space-y-4 rounded-xl bg-ivoire p-6 shadow-xl">
          <Field label="Email">
            <input className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Mot de passe">
            <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <ErrorBox message={error} />
          {info && <p className="text-sm text-emerald-700">{info}</p>}
          <Button type="submit" className="w-full" busy={busy}>Se connecter</Button>
          <button type="button" onClick={() => void reset()} className="w-full text-center text-xs text-nuit/60 hover:text-nuit">
            Mot de passe oublié ?
          </button>
        </form>
        <p className="mt-6 text-center text-xs text-ivoire/50">Le pilotage intelligent de notre établissement.</p>
      </div>
    </div>
  )
}
