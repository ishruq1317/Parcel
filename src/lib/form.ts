import { useState, type ChangeEvent } from 'react'
import type { z } from 'zod'

type Errors<T> = Partial<Record<keyof T, string>>

// A message that appears on blur moves what is below it. While a pointer is down, wait for its
// release, or the press that caused the blur would miss the button it was aimed at.
let pointerDown = false
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => (pointerDown = true), true)
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => (pointerDown = false), true)
}
function afterPointer(run: () => void) {
  if (!pointerDown) return run()
  const done = () => {
    window.removeEventListener('pointerup', done, true)
    window.removeEventListener('pointercancel', done, true)
    run()
  }
  window.addEventListener('pointerup', done, true)
  window.addEventListener('pointercancel', done, true)
}

/** Small Zod-backed form state: validates a field on blur and everything on submit. Error messages are i18n keys. */
export function useForm<S extends z.ZodType<Record<string, unknown>, Record<string, unknown>>>(schema: S, initial: z.input<S>) {
  type V = z.input<S>
  const [values, setValues] = useState<V>(initial)
  const [errors, setErrors] = useState<Errors<V>>({})

  const check = (v: V) => {
    const result = schema.safeParse(v)
    const found: Errors<V> = {}
    if (!result.success) {
      for (const issue of result.error.issues) {
        const key = issue.path[0] as keyof V
        found[key] ??= issue.message
      }
    }
    return { result, found }
  }

  return {
    values,
    errors,
    setValues,
    set: <K extends keyof V>(name: K, value: V[K]) => setValues((v) => ({ ...v, [name]: value })),
    /** Props for a text-like input. */
    field: <K extends keyof V>(name: K) => ({
      name: name as string,
      value: (values[name] ?? '') as string,
      onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValues((v) => ({ ...v, [name]: e.target.value })),
      onBlur: () => afterPointer(() => setErrors((prev) => ({ ...prev, [name]: check(values).found[name] }))),
    }),
    /** Validates everything; returns the parsed data or null. */
    validate(): z.output<S> | null {
      const { result, found } = check(values)
      setErrors(found)
      return result.success ? result.data : null
    },
  }
}
