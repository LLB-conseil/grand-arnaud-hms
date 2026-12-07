import { useEffect, useState } from 'react'
import { supabase } from './supabase'

/** Appel de l'assistant IA (Edge Function « assistant »). La clé IA reste côté serveur. */
export async function callAssistant<T>(task: 'extract_invoice' | 'draft_reply' | 'draft_quote_intro', payload: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('assistant', { body: { task, ...payload } })
  if (error) {
    // message clair renvoyé par la fonction (clé absente, IA désactivée, droit insuffisant…)
    let msg = "L'assistant IA ne répond pas. Réessayez dans un instant."
    try {
      const ctx = (error as { context?: Response }).context
      if (ctx && typeof ctx.json === 'function') { const j = await ctx.json(); if (j?.error) msg = j.error }
    } catch { /* réponse non JSON */ }
    throw new Error(msg)
  }
  return data as T
}

let cache: { value: boolean; at: number } | null = null
/** L'IA est-elle activée pour cette personne ? (droit + interrupteur dans Paramètres) */
export function useAiAvailable() {
  const [ok, setOk] = useState(cache?.value ?? false)
  useEffect(() => {
    if (cache && Date.now() - cache.at < 60_000) { setOk(cache.value); return }
    void supabase.rpc('ai_available').then(({ data }) => { cache = { value: !!data, at: Date.now() }; setOk(!!data) })
  }, [])
  return ok
}
export const resetAiCache = () => { cache = null }
