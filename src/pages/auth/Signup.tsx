import { Loader2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { Navigate, useNavigate } from 'react-router'
import { z } from 'zod'
import { Field } from '@/components/Field'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { backendReady } from '@/env'
import { useAuth } from '@/lib/auth'
import { useForm } from '@/lib/form'
import { L, useLocale, useLocalePath } from '@/lib/locale'
import { passwordStrength } from '@/lib/password'
import { supabase } from '@/lib/supabase'
import { AuthShell, FormError, PasswordInput } from './AuthShell'

const schema = z.object({
  role: z.enum(['buyer', 'seller']),
  name: z.string().trim().min(2, 'errors.name').max(80, 'errors.name'),
  email: z.email('errors.email'),
  password: z.string().min(10, 'errors.passwordShort').max(72, 'errors.passwordLong'),
  terms: z.literal(true, 'errors.terms'),
})

export default function Signup() {
  const { t } = useTranslation()
  const { session } = useAuth()
  const navigate = useNavigate()
  const lp = useLocalePath()
  const locale = useLocale()
  const form = useForm(schema, { role: 'buyer', name: '', email: '', password: '', terms: false as unknown as true })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const strength = passwordStrength(form.values.password)

  if (session && !busy) return <Navigate to={lp('/app')} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    const data = form.validate()
    if (!data) return
    setBusy(true)
    setError(undefined)
    const { data: result, error } = await supabase.auth.signUp({
      email: data.email,
      password: data.password,
      // The database accepts only "buyer" or "seller" from here; nobody can sign up as an admin.
      options: { data: { role: data.role, display_name: data.name, locale }, emailRedirectTo: location.origin + lp('/app') },
    })
    setBusy(false)
    // Same message whether or not the address is already registered.
    if (error) return setError(t(error.code === 'weak_password' ? 'errors.passwordWeak' : 'auth.signupFailed'))
    void navigate(result.session ? lp('/app') : lp('/verify-email'), { state: { email: data.email }, replace: true })
  }

  return (
    <AuthShell title={t('auth.signupTitle')} intro={t('auth.signupIntro')}>
      <form onSubmit={submit} noValidate className="grid gap-4">
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">{t('auth.roleLabel')}</legend>
          <RadioGroup value={form.values.role} onValueChange={(v) => form.set('role', v as 'buyer' | 'seller')} className="grid grid-cols-2 gap-2">
            {(['buyer', 'seller'] as const).map((role) => (
              <Label
                key={role}
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-input bg-card px-3 py-2 has-data-[state=checked]:border-primary has-data-[state=checked]:bg-secondary"
              >
                <RadioGroupItem value={role} />
                {t(`auth.role.${role}`)}
              </Label>
            ))}
          </RadioGroup>
        </fieldset>
        <Field label={t('auth.name')} error={form.errors.name}>
          {(c) => <Input {...c} {...form.field('name')} autoComplete="name" required />}
        </Field>
        <Field label={t('auth.email')} error={form.errors.email}>
          {(c) => <Input {...c} {...form.field('email')} type="email" autoComplete="email" inputMode="email" required />}
        </Field>
        <Field label={t('auth.password')} error={form.errors.password} hint={t('auth.passwordHint')}>
          {(c) => <PasswordInput {...c} {...form.field('password')} autoComplete="new-password" required minLength={10} />}
        </Field>
        <div aria-live="polite" className="-mt-2">
          <div className="flex gap-1" aria-hidden="true">
            {[1, 2, 3, 4].map((n) => (
              <span key={n} className={`h-1.5 flex-1 rounded-full ${strength >= n ? (strength >= 3 ? 'bg-moss' : 'bg-clay') : 'bg-muted'}`} />
            ))}
          </div>
          <p className="mt-1 text-xs text-muted-foreground" data-testid="strength">
            {form.values.password ? t(`auth.strength.${strength}`) : ' '}
          </p>
        </div>
        <div>
          <div className="flex items-start gap-2">
            <Checkbox
              id="terms"
              checked={Boolean(form.values.terms)}
              onCheckedChange={(v) => form.set('terms', (v === true) as true)}
              aria-invalid={Boolean(form.errors.terms)}
              aria-describedby={form.errors.terms ? 'terms-error' : undefined}
              className="mt-0.5"
            />
            <Label htmlFor="terms" className="block leading-snug font-normal">
              <Trans
                i18nKey="auth.terms"
                components={{
                  terms: <L to="/terms" target="_blank" className="font-medium text-clay-text underline underline-offset-4" />,
                  privacy: <L to="/privacy" target="_blank" className="font-medium text-clay-text underline underline-offset-4" />,
                }}
              />
            </Label>
          </div>
          {form.errors.terms && (
            <p id="terms-error" role="alert" className="mt-1 text-sm font-medium text-destructive">
              {t(form.errors.terms)}
            </p>
          )}
        </div>
        <FormError message={error} />
        <Button type="submit" variant="cta" size="lg" disabled={busy || !backendReady} aria-busy={busy}>
          {busy && <Loader2 className="animate-spin" />}
          {t('auth.createAccount')}
        </Button>
      </form>
      <p className="text-sm">
        <L to="/login" className="font-medium text-clay-text underline-offset-4 hover:underline">
          {t('auth.haveAccount')}
        </L>
      </p>
    </AuthShell>
  )
}
