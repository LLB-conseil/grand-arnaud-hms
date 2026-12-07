import { useState } from 'react'
import { Download, ShieldOff } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { humanError } from '../lib/errors'
import { Button } from './ui'

/** Droits RGPD d'une personne : export de ses données (droit d'accès) et anonymisation (droit à l'effacement). */
export default function GdprActions({ kind, id, name, anonymized, onDone, onError }: {
  kind: 'guest' | 'contact'; id: string; name: string; anonymized?: boolean; onDone: () => void; onError: (m: string) => void
}) {
  const { can } = useAuth()
  const [busy, setBusy] = useState(false)
  if (!can('gdpr.manage')) return null

  async function exportData() {
    setBusy(true)
    const { data, error } = kind === 'guest'
      ? await supabase.rpc('export_guest_data', { p_guest: id })
      : await supabase.rpc('export_contact_data', { p_contact: id })
    setBusy(false)
    if (error) { onError(humanError(error)); return }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `donnees-personnelles-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'personne'}-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  async function anonymize() {
    const reason = prompt(`Anonymiser définitivement ${name} ?\n\nNom, coordonnées, préférences, commentaires et contenus des échanges seront effacés, y compris dans le journal. Les factures émises sont conservées (obligation légale de 10 ans).\n\nIndiquez le motif (ex. demande de la personne du JJ/MM/AAAA) :`)
    if (!reason?.trim()) return
    if (!confirm('Cette action est irréversible. Confirmer l\'anonymisation ?')) return
    setBusy(true)
    const { error } = kind === 'guest'
      ? await supabase.rpc('anonymize_guest', { p_guest: id, p_reason: reason.trim() })
      : await supabase.rpc('anonymize_contact', { p_contact: id, p_reason: reason.trim() })
    setBusy(false)
    if (error) onError(humanError(error)); else onDone()
  }

  return (
    <div className="mr-auto flex gap-1">
      <Button variant="ghost" busy={busy} onClick={() => void exportData()} title="Droit d'accès : toutes les données de la personne, au format JSON"><Download size={14} /> Export RGPD</Button>
      {!anonymized && <Button variant="ghost" className="text-rose-700" busy={busy} onClick={() => void anonymize()} title="Droit à l'effacement"><ShieldOff size={14} /> Anonymiser</Button>}
    </div>
  )
}
