import { Loader2, MailCheck } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { z } from 'zod'
import { Field } from '@/components/Field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { backendReady } from '@/env'
import { useAuth } from '@/lib/auth'
import { useForm } from '@/lib/form'
import { L, useLocalePath } from '@/lib/locale'
import { supabase } from '@/lib/supabase'
import { AuthShell, FormError, PasswordInput } from './AuthShell'

const backLink = 'font-medium text-clay-text underline-offset-4 hover:underline'

export function ForgotPassword() {
  const { t } = useTranslation()
  const lp = useLocalePath()
  const form = useForm(z.object({ email: z.email('errors.email') }), { email: '' })
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const data = form.validate()
    if (!data) return
    setBusy(true)
    await supabase.auth.resetPasswordForEmail(data.email, { redirectTo: location.origin + lp('/reset-password') })
    setBusy(false)
    // Always the same answer, so the page does not reveal which addresses have accounts.
    setSent(true)
  }

  return (
    <AuthShell title={t('auth.forgotTitle')} intro={t('auth.forgotIntro')}>
      {sent ? (
        <p role="status" className="flex gap-3 rounded-xl border bg-card p-4 text-sm">
          <MailCheck className="size-5 shrink-0 text-moss" aria-hidden="true" />
          {t('auth.forgotSent')}
        </p>
      ) : (
        <form onSubmit={submit} noValidate className="grid gap-4">
          <Field label={t('auth.email')} error={form.errors.email}>
            {(c) => <Input {...c} {...form.field('email')} type="email" autoComplete="email" inputMode="email" required />}
          </Field>
          <Button type="submit" variant="cta" size="lg" disabled={busy || !backendReady} aria-busy={busy}>
            {busy && <Loader2 className="animate-spin" />}
            {t('auth.sendReset')}
          </Button>
        </form>
      )}
      <p className="text-sm">
        <L to="/login" className={backLink}>
          {t('auth.backToLogin')}
        </L>
      </p>
    </AuthShell>
  )
}

export function ResetPassword() {
  const { t } = useTranslation()
  const { session, loading } = useAuth()
  const navigate = useNavigate()
  const lp = useLocalePath()
  const form = useForm(z.object({ password: z.string().min(10, 'errors.passwordShort').max(72, 'errors.passwordLong') }), { password: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  async function submit(e: FormEvent) {
    e.preventDefault()
    const data = form.validate()
    if (!data) return
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: data.password })
    setBusy(false)
    if (error) return setError(t(error.code === 'weak_password' ? 'errors.passwordWeak' : 'errors.generic'))
    void navigate(lp('/app'), { replace: true })
  }

  // The emailed link signs the visitor in; without that session there is nothing to reset.
  const expired = !loading && !session
  return (
    <AuthShell title={t('auth.resetTitle')} intro={expired ? t('auth.resetExpired') : t('auth.resetIntro')}>
      {expired ? (
        <Button asChild variant="cta" size="lg">
          <L to="/forgot-password">{t('auth.sendReset')}</L>
        </Button>
      ) : (
        <form onSubmit={submit} noValidate className="grid gap-4">
          <Field label={t('auth.newPassword')} error={form.errors.password} hint={t('auth.passwordHint')}>
            {(c) => <PasswordInput {...c} {...form.field('password')} autoComplete="new-password" required minLength={10} />}
          </Field>
          <FormError message={error} />
          <Button type="submit" variant="cta" size="lg" disabled={busy} aria-busy={busy}>
            {busy && <Loader2 className="animate-spin" />}
            {t('auth.savePassword')}
          </Button>
        </form>
      )}
    </AuthShell>
  )
}

export function VerifyEmail() {
  const { t } = useTranslation()
  const email = (useLocation().state as { email?: string } | null)?.email
  const [sent, setSent] = useState(false)
  return (
    <AuthShell title={t('auth.verifyTitle')} intro={t('auth.verifyIntro')}>
      {email && (
        <Button variant="outline" size="lg" disabled={sent} onClick={() => void supabase.auth.resend({ type: 'signup', email }).then(() => setSent(true))}>
          {t(sent ? 'auth.verifyResent' : 'auth.verifyResend')}
        </Button>
      )}
      <p className="text-sm">
        <L to="/login" className={backLink}>
          {t('auth.backToLogin')}
        </L>
      </p>
    </AuthShell>
  )
}
