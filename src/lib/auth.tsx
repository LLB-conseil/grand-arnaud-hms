import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, type Tables } from './supabase'

interface AuthState {
  session: Session | null
  profile: Tables<'profiles'> | null
  roles: string[]
  permissions: Set<string>
  establishment: Tables<'establishments'> | null
  loading: boolean
  recovery: boolean
  mfaPending: boolean
  clearRecovery: () => void
  can: (perm: string) => boolean
  signOut: () => Promise<void>
  refresh: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

// Lien d'invitation : la personne doit d'abord choisir son mot de passe (lu avant que Supabase nettoie l'adresse)
const INVITED = typeof window !== 'undefined' && /type=(invite|signup)/.test(window.location.hash)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Tables<'profiles'> | null>(null)
  const [roles, setRoles] = useState<string[]>([])
  const [permissions, setPermissions] = useState<Set<string>>(new Set())
  const [establishment, setEstablishment] = useState<Tables<'establishments'> | null>(null)
  const [loading, setLoading] = useState(true)
  const [recovery, setRecovery] = useState(INVITED)
  const [mfaPending, setMfaPending] = useState(false)

  const load = useCallback(async (s: Session | null) => {
    setSession(s)
    if (!s) {
      setProfile(null); setRoles([]); setPermissions(new Set()); setEstablishment(null); setMfaPending(false); setLoading(false)
      return
    }
    // Double authentification activée mais code pas encore saisi : la base ne donne aucun droit tant que ce n'est pas fait
    const aal = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    setMfaPending(aal.data?.currentLevel === 'aal1' && aal.data?.nextLevel === 'aal2')
    const [p, r, perms, est] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle(),
      supabase.from('user_roles').select('role').eq('user_id', s.user.id),
      supabase.rpc('my_permissions'),
      supabase.from('establishments').select('*').order('created_at').limit(1).maybeSingle(),
    ])
    setProfile(p.data ?? null)
    setRoles((r.data ?? []).map((x) => x.role))
    setPermissions(new Set(((perms.data ?? []) as string[])))
    setEstablishment(est.data ?? null)
    setLoading(false)
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => load(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      // Différé : un appel à la base pendant ce rappel bloque la session (journal jamais écrit)
      if (event === 'SIGNED_IN') setTimeout(() => { void supabase.rpc('log_event', { p_action: 'LOGIN' }) }, 0)
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'MFA_CHALLENGE_VERIFIED' || event === 'USER_UPDATED' || event === 'PASSWORD_RECOVERY') void load(s)
      else setSession(s)
    })
    return () => sub.subscription.unsubscribe()
  }, [load])

  const value: AuthState = {
    session, profile, roles, permissions, establishment, loading, recovery, mfaPending,
    clearRecovery: () => setRecovery(false),
    can: (perm) => permissions.has(perm),
    signOut: async () => {
      await supabase.rpc('log_event', { p_action: 'LOGOUT' })
      await supabase.auth.signOut()
    },
    refresh: async () => load(session),
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth doit être utilisé dans AuthProvider')
  return ctx
}
