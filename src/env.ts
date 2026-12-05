// Public build-time values only. Nothing secret may live in a VITE_ variable.
const e = import.meta.env
export const env = {
  supabaseUrl: (e.VITE_SUPABASE_URL as string | undefined) || '',
  supabaseAnonKey: (e.VITE_SUPABASE_ANON_KEY as string | undefined) || '',
  smtp: e.VITE_SMTP_ENABLED === 'true',
  google: e.VITE_GOOGLE_AUTH === 'true',
  maptilerKey: (e.VITE_MAPTILER_KEY as string | undefined) || '',
  plausibleDomain: (e.VITE_PLAUSIBLE_DOMAIN as string | undefined) || '',
}
export const backendReady = Boolean(env.supabaseUrl && env.supabaseAnonKey)
