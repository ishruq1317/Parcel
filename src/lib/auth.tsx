import type { Session } from '@supabase/supabase-js'
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { supabase } from './supabase'

export type Role = 'buyer' | 'seller' | 'admin'
export interface Profile {
  id: string
  role: Role
  display_name: string
  locale: string
  is_demo: boolean
  notify_enquiries: boolean
  notify_messages: boolean
}

interface Auth {
  session: Session | null
  /** The role comes from the `profiles` table, which the user cannot edit. It is never taken from the browser. */
  profile: Profile | null
  loading: boolean
  refreshProfile: () => Promise<void>
  enterDemo: (role: 'buyer' | 'seller') => Promise<void>
  signOut: () => Promise<void>
}

const Ctx = createContext<Auth | null>(null)

const fetchProfile = async (id: string) => (await supabase.from('profiles').select('*').eq('id', id).maybeSingle()).data as Profile | null

export function AuthProvider({ children }: { children: ReactNode }) {
  // undefined = not known yet
  const [session, setSession] = useState<Session | null>()
  const [loaded, setLoaded] = useState<Profile | null>()
  const userId = session?.user.id

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const refreshProfile = useCallback(async () => {
    if (userId) setLoaded(await fetchProfile(userId))
  }, [userId])

  useEffect(() => {
    if (!userId) return
    let stale = false
    void fetchProfile(userId).then((p) => !stale && setLoaded(p))
    return () => void (stale = true)
  }, [userId])

  // A profile only counts while it belongs to the signed-in user.
  const profile = loaded && loaded.id === userId ? loaded : null

  const value = useMemo<Auth>(
    () => ({
      session: session ?? null,
      profile,
      loading: session === undefined || (!!userId && loaded === undefined),
      refreshProfile,
      // Each demo visitor gets a private sandbox: an anonymous account plus a copy of a small demo dataset.
      async enterDemo(role) {
        const { data, error } = await supabase.auth.signInAnonymously()
        if (error) throw error
        const { error: rpcError } = await supabase.rpc('enter_demo', { p_role: role })
        if (rpcError) throw rpcError
        setLoaded(await fetchProfile(data.user!.id))
      },
      signOut: async () => void (await supabase.auth.signOut()),
    }),
    [session, profile, userId, loaded, refreshProfile],
  )
  return <Ctx value={value}>{children}</Ctx>
}

export function useAuth() {
  const ctx = use(Ctx)
  if (!ctx) throw new Error('useAuth outside AuthProvider')
  return ctx
}
