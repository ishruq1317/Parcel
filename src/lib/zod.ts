import { z } from 'zod'

// Zod would otherwise test whether it may compile code at run time, which the Content Security Policy
// forbids (and reports). main.tsx imports this first: it has to run before any schema is built.
z.config({ jitless: true })
