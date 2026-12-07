import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { humanError } from '../lib/errors'
import { Button, ErrorBox, Field } from '../components/ui'

/** Choix d'un nouveau mot de passe : après le lien « mot de passe oublié » ou depuis le menu. */
export default function SetPassword({ onDone, standalone }: { onDone: () => void; standalone?: boolean }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (password.length < 10) { setError('Choisissez au moins 10 caractères.'); return }
    if (password !== confirm) { setError('Les deux saisies ne correspondent pas.'); return }
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (error) { setError(humanError(error)); return }
    setOk(true)
    setTimeout(onDone, 1200)
  }

  const form = (
    <form onSubmit={submit} className="space-y-4 rounded-xl bg-ivoire p-6 shadow-xl">
      <h2 className="text-2xl font-semibold">Choisissez votre mot de passe</h2>
      <Field label="Mot de passe" hint="10 caractères minimum">
        <input className="input" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Field label="Confirmation">
        <input className="input" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      </Field>
      <ErrorBox message={error} />
      {ok && <p className="text-sm text-emerald-700">Mot de passe enregistré.</p>}
      <Button type="submit" className="w-full" busy={busy}>Enregistrer</Button>
      {!standalone && <button type="button" onClick={onDone} className="w-full text-center text-xs text-nuit/60 hover:text-nuit">Annuler</button>}
    </form>
  )
  if (!standalone) return <div className="mx-auto mt-8 max-w-sm">{form}</div>
  return (
    <div className="flex min-h-screen items-center justify-center bg-nuit px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center font-serif text-4xl font-semibold tracking-wide text-ivoire">GRAND ARNAUD</div>
        {form}
      </div>
    </div>
  )
}
