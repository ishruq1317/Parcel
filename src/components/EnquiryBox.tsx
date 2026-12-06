import { MessageSquare } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import { Field } from '@/components/Field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { ApiError, createEnquiry, FINANCING, INTENDED_USES, myEnquiryFor, TIMINGS, useAsync, type EnquiryAnswers } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useForm } from '@/lib/form'
import { L, useLocalePath } from '@/lib/locale'

const schema = z.object({
  budget: z
    .string()
    .trim()
    .refine((v) => v === '' || (Number.isFinite(Number(v)) && Number(v) > 0), 'errors.number'),
  message: z.string().trim().min(10, 'errors.enquiryMessage').max(4000, 'errors.enquiryMessage'),
})

/** The form behind "Contact the seller". Mount it only while it is open. */
function EnquiryDialog({ listingId, price, onClose }: { listingId: string; price: number; onClose: () => void }) {
  const { t } = useTranslation()
  const lp = useLocalePath()
  const navigate = useNavigate()
  const form = useForm(schema, { budget: String(price), message: '' })
  const [choice, setChoice] = useState<Omit<EnquiryAnswers, 'budget'>>({ intended_use: 'home', financing: 'undecided', timing: 'exploring' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  async function submit(e: FormEvent) {
    e.preventDefault()
    const values = form.validate()
    if (!values) return
    setBusy(true)
    try {
      const id = await createEnquiry(listingId, { ...choice, budget: values.budget === '' ? null : Number(values.budget), message: values.message })
      toast.success(t('enquiry.sent'))
      await navigate(lp(`/app/enquiries/${id}`))
    } catch (err) {
      setError(err instanceof ApiError ? err.key : 'errors.generic')
      setBusy(false)
    }
  }
  /** One of the three questions answered by picking from a short list. */
  const pick = (name: keyof typeof choice, label: string, options: readonly string[], group: 'use' | 'finance' | 'when') => (
    <Field label={label}>
      {(c) => (
        <Select value={choice[name]} onValueChange={(value) => setChoice((old) => ({ ...old, [name]: value }))}>
          <SelectTrigger id={c.id} className="w-full" data-testid={`enquiry-${name}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem key={option} value={option}>
                {t(`enquiry.${group}.${option}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </Field>
  )
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('enquiry.contact')}</DialogTitle>
          <DialogDescription>{t('enquiry.formText')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void submit(e)} noValidate className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {pick('intended_use', t('enquiry.intendedUse'), INTENDED_USES, 'use')}
            <Field label={t('enquiry.budget')} hint={t('enquiry.budgetHint')} error={form.errors.budget}>
              {(c) => <Input {...c} {...form.field('budget')} inputMode="decimal" data-testid="enquiry-budget" />}
            </Field>
            {pick('financing', t('enquiry.financing'), FINANCING, 'finance')}
            {pick('timing', t('enquiry.timing'), TIMINGS, 'when')}
          </div>
          <Field label={t('enquiry.message')} hint={t('enquiry.messageHint')} error={form.errors.message ?? error}>
            {(c) => <Textarea {...c} {...form.field('message')} rows={4} maxLength={4000} required data-testid="enquiry-message" />}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="cta" disabled={busy} data-testid="send-enquiry">
              {t('enquiry.sendEnquiry')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** "Contact the seller" on a plot page. Visitors sign in first; a buyer who already asked goes back to that conversation. */
export function EnquiryBox({ listingId, price }: { listingId: string; price: number }) {
  const { t } = useTranslation()
  const { session, profile } = useAuth()
  const { pathname } = useLocation()
  const buyer = profile?.role === 'buyer'
  const { data: existing } = useAsync(() => (buyer ? myEnquiryFor(listingId) : Promise.resolve(null)), [listingId, buyer])
  const [open, setOpen] = useState(false)

  if (session && !buyer) return null
  return (
    <section aria-labelledby="contact-title" className="rounded-xl border bg-card p-4 shadow-soft">
      <h2 id="contact-title" className="text-lg">
        {t('enquiry.contact')}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{t(existing ? 'enquiry.contactAgain' : 'enquiry.contactText')}</p>
      {!session ? (
        <Button asChild variant="cta" className="mt-3 h-auto min-h-11 w-full py-2 whitespace-normal">
          <L to={`/login?next=${encodeURIComponent(pathname)}`} data-testid="enquire-sign-in">
            <MessageSquare /> {t('enquiry.signIn')}
          </L>
        </Button>
      ) : existing ? (
        <Button asChild variant="cta" className="mt-3 w-full">
          <L to={`/app/enquiries/${existing}`} data-testid="open-enquiry">
            <MessageSquare /> {t('enquiry.openMine')}
          </L>
        </Button>
      ) : (
        <Button variant="cta" className="mt-3 w-full" onClick={() => setOpen(true)} data-testid="enquire">
          <MessageSquare /> {t('enquiry.contact')}
        </Button>
      )}
      {open && <EnquiryDialog listingId={listingId} price={price} onClose={() => setOpen(false)} />}
    </section>
  )
}
