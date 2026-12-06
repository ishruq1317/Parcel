import { ArrowRightLeft, Inbox } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError, myEnquiries, setEnquiryStage, STAGES, useAsync, type EnquiryAnswers, type EnquirySummary, type Stage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatPrice } from '@/lib/geo'
import { L, useLocale } from '@/lib/locale'
import { cn } from '@/lib/utils'
import { EmptyState } from '../Status'

export const stageLook: Record<Stage, string> = {
  new: 'bg-primary text-primary-foreground',
  replied: 'bg-secondary text-secondary-foreground',
  viewing: 'bg-secondary text-secondary-foreground',
  offer: 'bg-foreground text-background',
  closed: 'bg-muted text-foreground',
}

/** The structured part of an enquiry: what it is for, the budget, how it is paid and when. */
export function Answers({ enquiry, className }: { enquiry: EnquiryAnswers; className?: string }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const items = [
    [t('enquiry.intendedUse'), t(`enquiry.use.${enquiry.intended_use}`)],
    [t('enquiry.budget'), enquiry.budget === null ? t('enquiry.noBudget') : formatPrice(enquiry.budget, locale)],
    [t('enquiry.financing'), t(`enquiry.finance.${enquiry.financing}`)],
    [t('enquiry.timing'), t(`enquiry.when.${enquiry.timing}`)],
  ]
  return (
    <dl className={cn('grid grid-cols-2 gap-x-4 gap-y-2 text-sm', className)}>
      {items.map(([term, value]) => (
        <div key={term}>
          <dt className="text-xs text-muted-foreground">{term}</dt>
          <dd className="num font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Card({ enquiry, onMove }: { enquiry: EnquirySummary; onMove?: (stage: Stage) => void }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const seller = enquiry.role === 'seller'
  // In the pipeline each card sits under its column's heading.
  const Heading = seller ? 'h3' : 'h2'
  return (
    <li className="relative grid gap-2 rounded-xl border bg-card p-3 shadow-soft" data-enquiry={enquiry.id} data-stage={enquiry.stage}>
      <div className="flex flex-wrap items-center gap-1.5">
        {!seller && <Badge className={stageLook[enquiry.stage]}>{t(`enquiry.stage.${enquiry.stage}`)}</Badge>}
        {enquiry.unread && (
          <Badge className="bg-clay-strong text-white" data-testid="unread">
            {t('enquiry.unread')}
          </Badge>
        )}
        <span className="ml-auto text-xs text-muted-foreground">{new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(enquiry.updated_at))}</span>
      </div>
      <Heading className="font-sans text-base leading-snug font-semibold">
        <L to={`/app/enquiries/${enquiry.id}`} className="rounded-sm underline-offset-4 outline-none after:absolute after:inset-0 hover:underline focus-visible:underline">
          {seller ? enquiry.other_name || t('enquiry.buyer') : enquiry.listing_title}
        </L>
      </Heading>
      <p className="text-sm text-muted-foreground">{seller ? enquiry.listing_title : t('enquiry.with', { name: enquiry.other_name })}</p>
      {seller && <Answers enquiry={enquiry} />}
      {enquiry.last_body && <p className="line-clamp-2 text-sm">{enquiry.last_body}</p>}
      {onMove && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="relative z-10 justify-self-start" data-testid="move">
              <ArrowRightLeft /> {t('enquiry.move')}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel>{t('enquiry.moveTo')}</DropdownMenuLabel>
            {STAGES.filter((stage) => stage !== enquiry.stage).map((stage) => (
              <DropdownMenuItem key={stage} onSelect={() => onMove(stage)} data-testid={`move-${stage}`}>
                {t(`enquiry.stage.${stage}`)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  )
}

/** A buyer's enquiries as a list; a seller's as a pipeline with one column per stage. */
export default function Enquiries() {
  const { t } = useTranslation()
  const seller = useAuth().profile?.role === 'seller'
  const { data, loading, error, reload } = useAsync(myEnquiries, [])
  // A move shows at once and is taken back if it cannot be saved.
  const [moved, setMoved] = useState<Record<string, Stage>>({})
  const enquiries = data?.map((e) => ({ ...e, stage: moved[e.id] ?? e.stage }))

  async function move(id: string, stage: Stage) {
    setMoved((m) => ({ ...m, [id]: stage }))
    try {
      await setEnquiryStage(id, stage)
      toast.success(t('enquiry.moved', { stage: t(`enquiry.stage.${stage}`) }))
    } catch (e) {
      setMoved((m) => Object.fromEntries(Object.entries(m).filter(([key]) => key !== id)))
      toast.error(t(e instanceof ApiError ? e.key : 'errors.generic'))
    }
  }

  const title = t(seller ? 'nav.pipeline' : 'nav.enquiries')
  return (
    <div className={cn('mx-auto w-full px-4 py-8', seller ? 'max-w-[100rem]' : 'max-w-3xl')}>
      <title>{`${title} · Parcela`}</title>
      <h1 className="text-3xl">{title}</h1>
      <p className="mt-1 text-muted-foreground">{t(seller ? 'enquiry.pipelineIntro' : 'enquiry.listIntro')}</p>

      {loading && !data && <Skeleton className="mt-6 h-64 w-full rounded-xl" />}
      {error && (
        <EmptyState title={t('search.errorTitle')} text={t(error.key)}>
          <Button onClick={reload}>{t('common.retry')}</Button>
        </EmptyState>
      )}
      {enquiries && !enquiries.length && (
        <EmptyState icon={Inbox} title={t('enquiry.emptyTitle')} text={t(seller ? 'enquiry.emptySeller' : 'enquiry.emptyBuyer')}>
          {!seller && (
            <Button asChild variant="cta">
              <L to="/search">{t('nav.search')}</L>
            </Button>
          )}
        </EmptyState>
      )}

      {enquiries && enquiries.length > 0 && !seller && (
        <ul className="mt-6 grid gap-3" data-testid="enquiries">
          {enquiries.map((e) => (
            <Card key={e.id} enquiry={e} />
          ))}
        </ul>
      )}
      {enquiries && enquiries.length > 0 && seller && (
        // One column per stage; scrolls sideways where five do not fit.
        <div className="mt-6 grid auto-cols-[minmax(17rem,1fr)] grid-flow-col gap-3 overflow-x-auto pb-3" role="region" aria-label={title} tabIndex={0} data-testid="pipeline">
          {STAGES.map((stage) => {
            const cards = enquiries.filter((e) => e.stage === stage)
            return (
              <section key={stage} aria-labelledby={`stage-${stage}`} className="rounded-xl bg-muted p-2" data-column={stage}>
                <h2 id={`stage-${stage}`} className="flex items-center justify-between px-1.5 py-1 font-sans text-sm font-semibold">
                  {t(`enquiry.stage.${stage}`)} <span className="num text-muted-foreground">{cards.length}</span>
                </h2>
                <ul className="mt-1 grid gap-2">
                  {cards.map((e) => (
                    <Card key={e.id} enquiry={e} onMove={(to) => void move(e.id, to)} />
                  ))}
                </ul>
                {!cards.length && <p className="px-1.5 py-3 text-sm text-muted-foreground">{t('enquiry.columnEmpty')}</p>}
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
