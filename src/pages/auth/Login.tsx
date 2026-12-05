import { Loader2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useNavigate, useSearchParams } from 'react-router'
import { z } from 'zod'
import { Field } from '@/components/Field'
import { safeNext } from '@/components/layout/Layout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { backendReady, env } from '@/env'
import { useAuth } from '@/lib/auth'
import { useForm } from '@/lib/form'
import { L, useLocalePath } from '@/lib/locale'
import { supabase } from '@/lib/supabase'
import { AuthShell, FormError, PasswordInput } from './AuthShell'

const schema = z.object({ email: z.email('errors.email'), password: z.string().min(1, 'errors.passwordRequired') })

export default function Login() {
  const { t } = useTranslation()
  const { session, enterDemo } = useAuth()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const lp = useLocalePath()
  const next = safeNext(params.get('next'), lp('/app'))
  const form = useForm(schema, { email: '', password: '' })
  const [busy, setBusy] = useState<'' | 'password' | 'magic' | 'buyer' | 'seller'>('')
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()

  if (session && !busy) return <Navigate to={next} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    const data = form.validate()
    if (!data) return
    setBusy('password')
    setError(undefined)
    const { error } = await supabase.auth.signInWithPassword(data)
    setBusy('')
    // One message for every failure: it must not reveal whether the email is registered.
    if (error) setError(t('auth.loginFailed'))
  }

  async function magicLink() {
    const email = z.email().safeParse(form.values.email)
    if (!email.success) return setError(t('errors.email'))
    setBusy('magic')
    setError(undefined)
    await supabase.auth.signInWithOtp({ email: email.data, options: { shouldCreateUser: false, emailRedirectTo: location.origin + next } })
    setBusy('')
    setNotice(t('auth.magicSent'))
  }

  async function demo(role: 'buyer' | 'seller') {
    setBusy(role)
    setError(undefined)
    try {
      await enterDemo(role)
      void navigate(lp(role === 'buyer' ? '/search' : '/app'), { replace: true })
    } catch {
      setError(t('auth.demoFailed'))
      setBusy('')
    }
  }

  return (
    <AuthShell title={t('auth.loginTitle')} intro={t('auth.loginIntro')}>
      <form onSubmit={submit} noValidate className="grid gap-4">
        <Field label={t('auth.email')} error={form.errors.email}>
          {(c) => <Input {...c} {...form.field('email')} type="email" autoComplete="username" inputMode="email" required />}
        </Field>
        <Field label={t('auth.password')} error={form.errors.password}>
          {(c) => <PasswordInput {...c} {...form.field('password')} autoComplete="current-password" required />}
        </Field>
        <FormError message={error} />
        {notice && (
          <p role="status" className="rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground">
            {notice}
          </p>
        )}
        <Button type="submit" variant="cta" size="lg" disabled={!!busy || !backendReady} aria-busy={busy === 'password'}>
          {busy === 'password' && <Loader2 className="animate-spin" />}
          {t('auth.signIn')}
        </Button>
        {env.smtp && (
          <Button type="button" variant="outline" size="lg" onClick={() => void magicLink()} disabled={!!busy}>
            {busy === 'magic' && <Loader2 className="animate-spin" />}
            {t('auth.magicLink')}
          </Button>
        )}
        {env.google && (
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => void supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + next } })}
          >
            {t('auth.google')}
          </Button>
        )}
      </form>
      <p className="flex flex-wrap justify-between gap-2 text-sm">
        <L to="/forgot-password" className="font-medium text-clay-text underline-offset-4 hover:underline">
          {t('auth.forgot')}
        </L>
        <L to="/signup" className="font-medium text-clay-text underline-offset-4 hover:underline">
          {t('auth.noAccount')}
        </L>
      </p>
      <section aria-labelledby="demo-title" className="mt-2 rounded-xl border bg-card p-4">
        <h2 id="demo-title" className="text-base font-bold">
          {t('auth.demoTitle')}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{t('auth.demoText')}</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <Button variant="secondary" onClick={() => void demo('buyer')} disabled={!!busy || !backendReady} data-testid="demo-buyer">
            {busy === 'buyer' && <Loader2 className="animate-spin" />}
            {t('auth.demoBuyer')}
          </Button>
          <Button variant="secondary" onClick={() => void demo('seller')} disabled={!!busy || !backendReady} data-testid="demo-seller">
            {busy === 'seller' && <Loader2 className="animate-spin" />}
            {t('auth.demoSeller')}
          </Button>
        </div>
      </section>
    </AuthShell>
  )
}
