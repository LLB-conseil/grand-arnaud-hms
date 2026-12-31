import { useEffect, useRef, useState } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { todayISO } from '../lib/format'
import { Button, ErrorBox } from '../components/ui'

const KINDS: [string, string, boolean][] = [['mariage', 'Mariage', false], ['journee_etude', "Journée d'étude ou réunion", true], ['residentiel', 'Séminaire avec hébergement', true], ['soiree', "Soirée d'entreprise", true], ['prive', 'Événement privé', false]]
const PHONE = '05 54 07 33 88'

/** Formulaire public. Adresse à mettre sur le site : /demande, ou /demande?type=mariage pour présélectionner. */
export default function RequestForm() {
  const start = useRef(Date.now())
  const asked = new URLSearchParams(window.location.search).get('type')
  const [f, setF] = useState({ kind: KINDS.some(([k]) => k === asked) ? asked! : '', date: '', date_alt: '', flexible: false, guests: '', rooms: false, company: '', first_name: '', last_name: '', email: '', phone: '', message: '', website: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const pro = !!KINDS.find(([k]) => k === f.kind)?.[2]
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  useEffect(() => { document.title = 'Votre demande – Château Grand Arnaud' }, [])
  useEffect(() => { setErr(null) }, [f])

  async function send(e: { preventDefault: () => void }) {
    e.preventDefault()
    const miss = !f.kind ? "Choisissez le type d'événement." : !f.last_name.trim() ? 'Indiquez votre nom.' : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim()) ? "Vérifiez votre adresse e-mail." : (f.date && f.date < todayISO()) || (f.date_alt && f.date_alt < todayISO()) ? 'Choisissez une date à venir.' : f.guests && !(Number.isInteger(Number(f.guests)) && Number(f.guests) >= 1 && Number(f.guests) <= 2000) ? 'Vérifiez le nombre de personnes.' : null
    if (miss) { setErr(miss); return }
    setBusy(true); setErr(null)
    const { error } = await supabase.functions.invoke('lead-public', { body: { ...f, company: pro ? f.company : '', elapsed: Date.now() - start.current } })
    setBusy(false)
    if (!error) { setDone(true); window.scrollTo({ top: 0 }); return }
    let msg = `Votre demande n'a pas pu être envoyée. Réessayez, ou appelez-nous au ${PHONE}.`
    try { const c = (error as { context?: Response }).context; const j = c && typeof c.json === 'function' ? await c.json() : null; if (j?.error) msg = j.error } catch { /* réponse non JSON */ }
    setErr(msg)
  }

  return (
    <div className="min-h-screen bg-casse px-4 py-6 text-nuit sm:py-10">
      <div className="mx-auto max-w-2xl space-y-5">
        <header className="border-b-2 border-or pb-4"><div className="font-serif text-2xl font-semibold tracking-wide sm:text-3xl">CHÂTEAU GRAND ARNAUD</div></header>
        {done ? (
          <div role="status" className="card flex gap-3 p-6"><CheckCircle2 className="mt-0.5 shrink-0 text-emerald-700" size={24} /><div className="space-y-2"><h1 className="text-xl font-semibold">Votre demande est bien arrivée</h1><p>Nous revenons vers vous à l'adresse {f.email.trim()}. Votre date n'est pas encore réservée.</p><p className="text-sm text-nuit/70">C'est urgent ? Appelez le <a className="underline" href="tel:0554073388">{PHONE}</a>.</p></div></div>
        ) : (
          <form className="card space-y-5 p-5 sm:p-6" noValidate onSubmit={(e) => void send(e)}>
            <div><h1 className="text-2xl font-semibold">Parlez-nous de votre événement</h1><p className="mt-1 text-sm text-nuit/70">Seuls le type d'événement, votre nom et votre e-mail sont obligatoires.</p></div>
            <fieldset><legend className="label">Type d'événement</legend>
              <div className="flex flex-wrap gap-2">{KINDS.map(([k, l]) => (
                <label key={k} className={`cursor-pointer rounded-md border px-3 py-2 text-sm focus-within:ring-2 focus-within:ring-or ${f.kind === k ? 'border-nuit bg-nuit text-ivoire' : 'border-beige-400 bg-white hover:bg-casse'}`}><input type="radio" name="kind" className="sr-only" checked={f.kind === k} onChange={() => setF({ ...f, kind: k })} />{l}</label>))}</div></fieldset>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block"><span className="label">Date souhaitée</span><input className="input text-base" type="date" min={todayISO()} value={f.date} onChange={set('date')} /></label>
              <label className="block"><span className="label">Autre date possible</span><input className="input text-base" type="date" min={todayISO()} value={f.date_alt} onChange={set('date_alt')} /></label>
              <label className="block"><span className="label">Nombre de personnes</span><input className="input text-base" type="number" inputMode="numeric" min={1} max={2000} value={f.guests} onChange={set('guests')} /></label>
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={f.flexible} onChange={(e) => setF({ ...f, flexible: e.target.checked })} /> Mes dates sont souples</label>
              <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={f.rooms} onChange={(e) => setF({ ...f, rooms: e.target.checked })} /> Je souhaite des chambres sur place</label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {pro && <label className="block sm:col-span-2"><span className="label">Société</span><input className="input text-base" autoComplete="organization" maxLength={120} value={f.company} onChange={set('company')} /></label>}
              <label className="block"><span className="label">Prénom</span><input className="input text-base" autoComplete="given-name" maxLength={80} value={f.first_name} onChange={set('first_name')} /></label>
              <label className="block"><span className="label">Nom</span><input className="input text-base" autoComplete="family-name" maxLength={80} required value={f.last_name} onChange={set('last_name')} /></label>
              <label className="block"><span className="label">E-mail</span><input className="input text-base" type="email" autoComplete="email" maxLength={254} required value={f.email} onChange={set('email')} /></label>
              <label className="block"><span className="label">Téléphone</span><input className="input text-base" type="tel" autoComplete="tel" maxLength={30} value={f.phone} onChange={set('phone')} /></label>
            </div>
            <label className="block"><span className="label">Votre projet</span><textarea className="input min-h-[120px] text-base" maxLength={3000} value={f.message} onChange={set('message')} /></label>
            <div className="absolute -left-[9999px]" aria-hidden="true"><label>Ne pas remplir<input tabIndex={-1} autoComplete="off" value={f.website} onChange={set('website')} /></label></div>
            <ErrorBox message={err} />
            <Button type="submit" className="w-full justify-center py-3 text-base" busy={busy}>Envoyer ma demande</Button>
            <p className="text-xs text-nuit/60">Le Château Grand Arnaud utilise ces informations pour répondre à votre demande. Vous pouvez y accéder, les corriger ou les faire supprimer en écrivant à contact@chateau-grand-arnaud.com. <a className="underline" href="https://chateau-grand-arnaud.com/politique-de-confidentialite/" target="_blank" rel="noreferrer">Politique de confidentialité</a></p>
          </form>)}
      </div>
    </div>
  )
}
