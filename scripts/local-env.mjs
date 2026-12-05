// Writes .env.e2e.local from the running local Supabase stack, for `vite build --mode e2e` and the tests.
// The service-role key written here is the local stack's well-known test key; it is never part of a site build.
import { execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const out = execSync('npx supabase status -o env', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
const vars = Object.fromEntries([...out.matchAll(/^([A-Z_]+)="?([^"\r\n]*)"?$/gm)].map((m) => [m[1], m[2]]))
const url = vars.API_URL
const anon = vars.ANON_KEY ?? vars.PUBLISHABLE_KEY
const service = vars.SERVICE_ROLE_KEY ?? vars.SECRET_KEY
if (!url || !anon || !service) {
  console.error('Could not read the local Supabase status. Is `npx supabase start` running? Got keys:', Object.keys(vars))
  process.exit(1)
}
writeFileSync('.env.e2e.local', `VITE_SUPABASE_URL=${url}\nVITE_SUPABASE_ANON_KEY=${anon}\nSUPABASE_SERVICE_ROLE_KEY=${service}\n`)
console.log(`Wrote .env.e2e.local for ${url}`)
