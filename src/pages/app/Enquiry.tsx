import { ArrowLeft, CalendarCheck, CalendarPlus, CalendarX, Info, Send } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router'
import { toast } from 'sonner'
import { Field } from '@/components/Field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { answerViewing, ApiError, getEnquiry, proposeViewing, sendMessage, setEnquiryStage, shareBoundary, STAGES, useAsync, watchEnquiry, type Message, type Stage } from '@/lib/api'
import { formatPrice } from '@/lib/geo'
import { L, useLocale } from '@/lib/locale'
import { cn } from '@/lib/utils'
import { EmptyState } from '../Status'
import { Answers, stageLook } from './Enquiries'

/** Asks for up to three times for a viewing. Mount it only while it is open. */
function ViewingDialog({ onClose, onSend }: { onClose: () => void; onSend: (times: string[], note: string) => Promise<void> }) {
  const { t } = useTranslation()
  const [times, setTimes] = useState(['', '', ''])
  const [note, setNote] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  // The earliest time the picker offers: now, in the form `datetime-local` wants.
  const [min] = useState(() => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16))

  async function submit(e: FormEvent) {
    e.preventDefault()
    const chosen = times.filter(Boolean).map((value) => new Date(value))
    if (!chosen.length || chosen.some((time) => Number.isNaN(time.getTime()) || time.getTime() < Date.now())) return setError('errors.db.viewing_times')
    setBusy(true)
    try {
      await onSend(
        chosen.map((time) => time.toISOString()),
        note,
      )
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
          <DialogTitle>{t('enquiry.viewingTitle')}</DialogTitle>
          <DialogDescription>{t('enquiry.viewingText')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void submit(e)} noValidate className="grid gap-4">
          {times.map((value, i) => (
            <Field key={i} label={t('enquiry.viewingTime', { n: i + 1 })} error={i === 0 ? error : undefined}>
              {(c) => <Input {...c} type="datetime-local" min={min} value={value} onChange={(e) => setTimes(times.map((old, j) => (j === i ? e.target.value : old)))} required={i === 0} data-testid={`viewing-time-${i + 1}`} />}
            </Field>
          ))}
          <Field label={t('enquiry.viewingNote')}>{(c) => <Textarea {...c} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={2} />}</Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="cta" disabled={busy} data-testid="send-viewing">
              {t('enquiry.viewingSend')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** One entry of the thread: a message, a viewing request with its answer, or a note from the system. */
function Entry({ message, other, onAnswer }: { message: Message; other: string; onAnswer: (time: string | null) => void }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const when = (iso: string, style: 'short' | 'full' = 'short') => new Intl.DateTimeFormat(locale, { dateStyle: style === 'full' ? 'full' : 'medium', timeStyle: 'short' }).format(new Date(iso))
  if (message.from === 'system')
    return (
      <li className="mx-auto flex max-w-md gap-2 rounded-lg border bg-card px-3 py-2 text-sm" data-from="system">
        <Info className="mt-0.5 size-4 shrink-0 text-clay-text" aria-hidden="true" /> {t(`enquiry.system.${message.body}`, { defaultValue: message.body })}
      </li>
    )
  const mine = message.from === 'me'
  const open = message.viewing_times && !message.viewing_accepted && !message.viewing_declined
  return (
    <li className={cn('grid max-w-[min(34rem,88%)] gap-1', mine ? 'justify-self-end' : 'justify-self-start')} data-from={message.from}>
      <div className={cn('rounded-2xl px-3.5 py-2.5', mine ? 'rounded-br-sm bg-primary text-primary-foreground' : 'rounded-bl-sm border bg-card')}>
        <span className="sr-only">{mine ? t('enquiry.fromMe') : other}: </span>
        {message.viewing_times && (
          <div data-testid="viewing-request">
            <p className="flex items-center gap-2 font-semibold">
              {message.viewing_accepted ? <CalendarCheck className="size-4" aria-hidden="true" /> : message.viewing_declined ? <CalendarX className="size-4" aria-hidden="true" /> : <CalendarPlus className="size-4" aria-hidden="true" />}
              {t(message.viewing_accepted ? 'enquiry.viewingAgreed' : message.viewing_declined ? 'enquiry.viewingDeclined' : 'enquiry.viewingProposed')}
            </p>
            {message.viewing_accepted ? (
              <p className="num mt-1" data-testid="viewing-agreed">
                {when(message.viewing_accepted, 'full')}
              </p>
            ) : (
              <ul className="num mt-1 grid gap-1">
                {message.viewing_times.map((time) => (
                  <li key={time} className={cn('flex flex-wrap items-center justify-between gap-2', message.viewing_declined && 'line-through opacity-80')}>
                    {when(time, 'full')}
                    {open && !mine && (
                      <Button size="sm" variant="cta" onClick={() => onAnswer(time)} data-testid="accept-time">
                        {t('enquiry.viewingAccept')}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {open && !mine && (
              <Button size="sm" variant="outline" className="mt-2" onClick={() => onAnswer(null)} data-testid="decline-times">
                {t('enquiry.viewingDecline')}
              </Button>
            )}
            {open && mine && <p className="mt-1 text-sm opacity-90">{t('enquiry.viewingWaiting')}</p>}
          </div>
        )}
        {message.body && <p className={cn('whitespace-pre-line', message.viewing_times && 'mt-2')}>{message.body}</p>}
      </div>
      <time dateTime={message.created_at} className={cn('text-xs text-muted-foreground', mine && 'justify-self-end')}>
        {when(message.created_at)}
      </time>
    </li>
  )
}

/** One conversation between a buyer and a seller about a plot. */
export default function EnquiryThread() {
  const { t } = useTranslation()
  const locale = useLocale()
  const { id = '' } = useParams()
  const { data: enquiry, loading, error, reload } = useAsync(() => getEnquiry(id), [id])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [viewing, setViewing] = useState(false)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => watchEnquiry(id, reload), [id, reload])
  // The newest message is the one to read.
  const count = enquiry?.messages.length ?? 0
  useEffect(() => {
    if (count) end.current?.scrollIntoView({ block: 'nearest' })
  }, [count])

  if (loading && enquiry?.id !== id)
    return (
      <div className="mx-auto grid w-full max-w-3xl gap-4 px-4 py-8" aria-busy="true">
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    )
  if (error)
    return (
      <EmptyState title={t('search.errorTitle')} text={t(error.key)}>
        <Button onClick={reload}>{t('common.retry')}</Button>
      </EmptyState>
    )
  if (!enquiry) return <EmptyState title={t('enquiry.notFoundTitle')} text={t('enquiry.notFoundText')} />

  const seller = enquiry.role === 'seller'
  /** Runs a change to the conversation, then shows its new state. */
  async function act(run: () => Promise<unknown>, done?: string) {
    setBusy(true)
    try {
      await run()
      if (done) toast.success(t(done))
      reload()
    } catch (e) {
      toast.error(t(e instanceof ApiError ? e.key : 'errors.generic'))
    } finally {
      setBusy(false)
    }
  }
  function send(e: FormEvent) {
    e.preventDefault()
    const body = text.trim()
    if (body) void act(() => sendMessage(id, body).then(() => setText('')))
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 py-6">
      <title>{`${enquiry.listing_title} · Parcela`}</title>
      <L to={seller ? '/app/pipeline' : '/app/enquiries'} className="inline-flex items-center gap-1.5 self-start rounded-sm py-1 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" /> {t(seller ? 'nav.pipeline' : 'nav.enquiries')}
      </L>

      <header className="mt-3 rounded-xl border bg-card p-4 shadow-soft">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl">
              <L to={`/plot/${enquiry.listing_id}`} className="underline-offset-4 hover:underline">
                {enquiry.listing_title}
              </L>
            </h1>
            <p className="num mt-1 text-sm text-muted-foreground">
              {[formatPrice(enquiry.listing_price, locale), enquiry.listing_place, t(seller ? 'enquiry.fromBuyer' : 'enquiry.with', { name: enquiry.other_name })].filter(Boolean).join(' · ')}
            </p>
          </div>
          {seller ? (
            <div className="grid gap-1">
              <Label htmlFor="stage" className="text-xs text-muted-foreground">
                {t('enquiry.stageLabel')}
              </Label>
              <Select value={enquiry.stage} onValueChange={(stage) => void act(() => setEnquiryStage(id, stage as Stage))} disabled={busy}>
                <SelectTrigger id="stage" className="w-44" data-testid="stage">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STAGES.map((stage) => (
                    <SelectItem key={stage} value={stage}>
                      {t(`enquiry.stage.${stage}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <Badge className={stageLook[enquiry.stage]} data-testid="stage">
              {t(`enquiry.stage.${enquiry.stage}`)}
            </Badge>
          )}
        </div>
        <Answers enquiry={enquiry} className="mt-4 border-t pt-3 sm:grid-cols-4" />
        {enquiry.listing_approximate && seller && (
          <Label className="mt-4 flex cursor-pointer items-center justify-between gap-3 border-t pt-3 font-normal">
            <span>
              <span className="block font-medium">{t('enquiry.shareBoundary')}</span>
              <span className="block text-sm text-muted-foreground">{t('enquiry.shareBoundaryHint')}</span>
            </span>
            <Switch checked={enquiry.boundary_shared} disabled={busy} onCheckedChange={(on) => void act(() => shareBoundary(id, on))} data-testid="share-boundary" />
          </Label>
        )}
      </header>

      <ol className="mt-6 grid gap-3" aria-label={t('enquiry.thread')} aria-live="polite" data-testid="thread">
        {enquiry.messages.map((m) => (
          <Entry key={m.id} message={m} other={enquiry.other_name} onAnswer={(time) => void act(() => answerViewing(m.id, time), time ? 'enquiry.viewingAgreedToast' : undefined)} />
        ))}
      </ol>
      <div ref={end} />

      <form onSubmit={send} className="sticky bottom-0 mt-6 grid gap-2 border-t bg-background py-3">
        <Label htmlFor="message" className="sr-only">
          {t('enquiry.message')}
        </Label>
        <Textarea id="message" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('enquiry.messagePlaceholder')} maxLength={4000} rows={2} data-testid="message" />
        <div className="flex flex-wrap justify-between gap-2">
          <Button type="button" variant="outline" onClick={() => setViewing(true)} data-testid="propose-viewing">
            <CalendarPlus /> {t('enquiry.viewingPropose')}
          </Button>
          <Button type="submit" variant="cta" disabled={busy || !text.trim()} data-testid="send-message">
            <Send /> {t('enquiry.send')}
          </Button>
        </div>
      </form>
      {viewing && <ViewingDialog onClose={() => setViewing(false)} onSend={(times, note) => proposeViewing(id, times, note).then(reload)} />}
    </div>
  )
}
