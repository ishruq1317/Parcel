import { Flag } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { toast } from 'sonner'
import { Field } from '@/components/Field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Textarea } from '@/components/ui/textarea'
import { ApiError, REPORT_REASONS, reportListing, type ReportReason } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { L } from '@/lib/locale'

/** Asks for a reason before something a seller will read about: a rejection or a take-down. Mount it only while it is open. */
export function ReasonDialog({ title, text, action, onClose, onConfirm }: { title: string; text: string; action: string; onClose: () => void; onConfirm: (reason: string) => Promise<void> }) {
  const { t } = useTranslation()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!reason.trim()) return setError('errors.db.reason_required')
    setBusy(true)
    try {
      await onConfirm(reason.trim())
      onClose()
    } catch (err) {
      setError(err instanceof ApiError ? err.key : 'errors.generic')
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{text}</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void submit(e)} noValidate className="grid gap-4">
          <Field label={t('review.reason')} error={error}>
            {(c) => <Textarea {...c} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={4} required data-testid="reason" />}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="destructive" disabled={busy} data-testid="confirm-reason">
              {action}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** "Report this listing": for anyone with an account. Visitors are sent to sign in first. */
export function ReportListing({ id }: { id: string }) {
  const { t } = useTranslation()
  const { session } = useAuth()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState<ReportReason>('wrong_details')
  const [details, setDetails] = useState('')
  const [busy, setBusy] = useState(false)

  if (!session)
    return (
      <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
        <L to={`/login?next=${encodeURIComponent(pathname)}`}>
          <Flag /> {t('report.signIn')}
        </L>
      </Button>
    )

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await reportListing(id, reason, details)
      toast.success(t('report.sent'))
      setOpen(false)
      setDetails('')
    } catch (err) {
      toast.error(t(err instanceof ApiError ? err.key : 'errors.generic'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setOpen(true)} data-testid="report-listing">
        <Flag /> {t('report.button')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('report.button')}</DialogTitle>
            <DialogDescription>{t('report.text')}</DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void submit(e)} className="grid gap-4">
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">{t('report.reason')}</legend>
              <RadioGroup value={reason} onValueChange={(v) => setReason(v as ReportReason)} className="grid gap-1.5">
                {REPORT_REASONS.map((r) => (
                  <Label key={r} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-input bg-card px-3 py-2 font-normal has-data-[state=checked]:border-primary has-data-[state=checked]:bg-secondary">
                    <RadioGroupItem value={r} data-testid={`report-${r}`} />
                    {t(`report.reasons.${r}`)}
                  </Label>
                ))}
              </RadioGroup>
            </fieldset>
            <Field label={t('report.details')} hint={t('report.detailsHint')}>
              {(c) => <Textarea {...c} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} rows={3} data-testid="report-details" />}
            </Field>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" variant="cta" disabled={busy} data-testid="send-report">
                {t('report.send')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
