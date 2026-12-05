import { useState, type ChangeEvent } from 'react'
import type { z } from 'zod'

type Errors<T> = Partial<Record<keyof T, string>>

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
      onBlur: () => setErrors((prev) => ({ ...prev, [name]: check(values).found[name] })),
    }),
    /** Validates everything; returns the parsed data or null. */
    validate(): z.output<S> | null {
      const { result, found } = check(values)
      setErrors(found)
      return result.success ? result.data : null
    },
  }
}
