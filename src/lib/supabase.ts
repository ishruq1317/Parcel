import { createClient } from '@supabase/supabase-js'
import { env } from '@/env'

// The anon key is public by design; Row Level Security is the security boundary.
export const supabase = createClient(env.supabaseUrl || 'http://127.0.0.1:54321', env.supabaseAnonKey || 'not-configured')
