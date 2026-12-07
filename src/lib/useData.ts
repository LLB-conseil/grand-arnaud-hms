import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { humanError } from './errors'

/**
 * Charge des données et expose { data, error, loading, reload }.
 * `deps` relance le chargement ; `realtimeTables` recharge automatiquement
 * quand une de ces tables change (Supabase Realtime, filtré par la RLS).
 */
export function useData<T>(loader: () => Promise<T>, deps: unknown[], realtimeTables: string[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const loaderRef = useRef(loader)
  loaderRef.current = loader

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      setData(await loaderRef.current())
      setError(null)
    } catch (e) {
      setError(humanError(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  const tablesKey = realtimeTables.join(',')
  useEffect(() => {
    if (!tablesKey) return
    const channel = supabase.channel(`rt-${tablesKey}-${Math.random().toString(36).slice(2)}`)
    for (const table of tablesKey.split(',')) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => void reload())
    }
    channel.subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [tablesKey, reload])

  return { data, error, loading, reload }
}

/** Lève l'erreur Supabase pour qu'elle soit traduite par humanError. */
export function must<T>(res: { data: T | null; error: unknown }): T {
  if (res.error) throw res.error
  return res.data as T
}
