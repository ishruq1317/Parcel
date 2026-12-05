import { createClient } from '@supabase/supabase-js'

// These tests talk to the local Supabase stack directly (not through the UI), with the same keys the browser has.
try {
  process.loadEnvFile('.env.e2e.local')
} catch {
  throw new Error('Run `npx supabase start` and `node scripts/local-env.mjs` first.')
}
const url = process.env.VITE_SUPABASE_URL!
const anonKey = process.env.VITE_SUPABASE_ANON_KEY!
const options = { auth: { persistSession: false, autoRefreshToken: false } }

/** Bypasses RLS. Only for arranging test data and reading the truth to compare against. */
export const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, options)
/** What a visitor without an account can do. */
export const anon = () => createClient(url, anonKey, options)

const PASSWORD = 'correct horse battery 9'

/** A signed-in client for a fresh user with the given role. */
export async function user(role: 'buyer' | 'seller' | 'admin' = 'buyer') {
  const email = `db-${crypto.randomUUID()}@example.com`
  const { data, error } = await service.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { role: role === 'admin' ? 'buyer' : role, display_name: `Test ${role}` },
  })
  if (error) throw error
  if (role === 'admin') await service.from('profiles').update({ role: 'admin' }).eq('id', data.user.id).throwOnError()
  const client = anon()
  const signedIn = await client.auth.signInWithPassword({ email, password: PASSWORD })
  if (signedIn.error) throw signedIn.error
  return { client, id: data.user.id, email }
}

/** A demo visitor: an anonymous account that has entered the sandbox. */
export async function demo(role: 'buyer' | 'seller') {
  const client = anon()
  const { data, error } = await client.auth.signInAnonymously()
  if (error) throw error
  await client.rpc('enter_demo', { p_role: role }).throwOnError()
  return { client, id: data.user!.id }
}
