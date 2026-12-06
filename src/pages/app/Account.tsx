import { Download, FlaskConical, Trash2 } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Field } from '@/components/Field'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { ApiError, deleteMyAccount, exportMyData, updateProfile } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useLocalePath } from '@/lib/locale'

function Section({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-4 shadow-soft sm:p-5">
      <h2 className="text-xl">{title}</h2>
      {text && <p className="mt-1 text-sm text-muted-foreground">{text}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

/** Profile, notification settings, a copy of one's data, and deleting the account. */
export default function Account() {
  const { t } = useTranslation()
  const { session, profile, refreshProfile, signOut } = useAuth()
  const lp = useLocalePath()
  const navigate = useNavigate()
  const [name, setName] = useState(profile?.display_name ?? '')
  const [nameError, setNameError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)

  /** Saves a change to the profile and shows the stored result. */
  async function save(patch: Parameters<typeof updateProfile>[0]) {
    setBusy(true)
    try {
      await updateProfile(patch)
      await refreshProfile()
      toast.success(t('common.saved'))
    } catch (e) {
      toast.error(t(e instanceof ApiError ? e.key : 'errors.generic'))
    } finally {
      setBusy(false)
    }
  }
  function saveName(e: FormEvent) {
    e.preventDefault()
    if (name.trim().length < 2 || name.trim().length > 80) return setNameError('errors.name')
    setNameError(undefined)
    void save({ display_name: name.trim() })
  }
  async function download() {
    setBusy(true)
    try {
      const url = URL.createObjectURL(new Blob([JSON.stringify(await exportMyData(), null, 2)], { type: 'application/json' }))
      Object.assign(document.createElement('a'), { href: url, download: 'parcela-my-data.json' }).click()
      // Released a moment later: the browser is still reading it when the click returns.
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch (e) {
      toast.error(t(e instanceof ApiError ? e.key : 'errors.generic'))
    } finally {
      setBusy(false)
    }
  }
  async function remove() {
    setBusy(true)
    try {
      await deleteMyAccount()
      // Leave the protected page first (flushSync: really gone, not on its way), or its guard would send the visitor to the login page.
      await navigate(lp('/'), { flushSync: true })
      await signOut()
      toast.success(t('account.deleted'))
    } catch (e) {
      toast.error(t(e instanceof ApiError ? e.key : 'errors.generic'))
      setBusy(false)
    }
  }

  if (!profile) return null
  return (
    <div className="mx-auto grid w-full max-w-2xl gap-5 px-4 py-8">
      <title>{`${t('nav.account')} · Parcela`}</title>
      <div>
        <h1 className="text-3xl">{t('nav.account')}</h1>
        <p className="mt-1 text-muted-foreground">{[session?.user.email, t(`role.${profile.role}`)].filter(Boolean).join(' · ')}</p>
      </div>
      {profile.is_demo && (
        <p className="flex gap-2.5 rounded-lg border bg-card p-3 text-sm">
          <FlaskConical className="mt-0.5 size-4 shrink-0 text-clay-text" aria-hidden="true" /> {t('account.demoNote')}
        </p>
      )}

      <Section title={t('account.profile')}>
        <form onSubmit={saveName} noValidate className="flex flex-wrap items-end gap-3">
          <Field label={t('auth.name')} error={nameError} className="min-w-0 flex-1 basis-64">
            {(c) => <Input {...c} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" required data-testid="account-name" />}
          </Field>
          <Button type="submit" disabled={busy || name.trim() === profile.display_name} data-testid="save-name">
            {t('common.save')}
          </Button>
        </form>
      </Section>

      <Section title={t('account.notifications')} text={t('account.notificationsText')}>
        <div className="grid gap-1">
          {(['notify_enquiries', 'notify_messages'] as const).map((key) => (
            <Label key={key} className="flex min-h-11 cursor-pointer items-center justify-between gap-3 font-normal">
              {t(`account.${key}`)}
              <Switch checked={profile[key]} disabled={busy} onCheckedChange={(on) => void save({ [key]: on })} data-testid={key} />
            </Label>
          ))}
        </div>
      </Section>

      <Section title={t('account.export')} text={t('account.exportText')}>
        <Button variant="outline" disabled={busy} onClick={() => void download()} data-testid="export-data">
          <Download /> {t('account.exportButton')}
        </Button>
      </Section>

      <Section title={t('account.delete')} text={t('account.deleteText')}>
        <Button variant="destructive" disabled={busy} onClick={() => setConfirming(true)} data-testid="delete-account">
          <Trash2 /> {t('account.delete')}
        </Button>
      </Section>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('account.deleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('account.deleteConfirm')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void remove()} data-testid="confirm-delete-account">
              {t('account.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
