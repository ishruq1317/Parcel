import { BadgeCheck, ChartNoAxesColumn, Check, ChevronDown, EyeOff, Info, LassoSelect, Ruler, VectorSquare } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { formatPrice } from '@/lib/geo'
import { L, useLocale } from '@/lib/locale'
import { cn } from '@/lib/utils'

interface Item {
  h: string
  p: string
}
interface Part {
  /** A page of its own (its title is the page heading) rather than a section of the landing page. */
  page?: boolean
}

/** One block of the public site: a section of the landing page, or the whole of a page. */
export function Block({ page, title, lead, tinted, children }: Part & { title: string; lead?: string; tinted?: boolean; children: ReactNode }) {
  const Heading = page ? 'h1' : 'h2'
  return (
    <section className={cn(tinted && 'border-y bg-card/60')}>
      <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:py-20">
        {page && <title>{`${title} · Parcela`}</title>}
        <Heading className={page ? 'text-3xl sm:text-4xl' : 'text-2xl sm:text-3xl'}>{title}</Heading>
        {lead && <p className="mt-3 max-w-2xl text-lg text-muted-foreground">{lead}</p>}
        {children}
      </div>
    </section>
  )
}

const DIFFERENT_ICONS = [VectorSquare, Ruler, ChartNoAxesColumn, EyeOff, LassoSelect, BadgeCheck]

export function Different() {
  const { t } = useTranslation()
  return (
    <Block title={t('landing.different.title')}>
      <ul className="mt-8 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
        {(t('landing.different.items', { returnObjects: true }) as Item[]).map((item, i) => {
          const Icon = DIFFERENT_ICONS[i % DIFFERENT_ICONS.length]
          return (
            <li key={item.h}>
              <span className="grid size-10 place-items-center rounded-xl bg-secondary text-secondary-foreground">
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <h3 className="mt-3 text-lg">{item.h}</h3>
              <p className="mt-1 text-muted-foreground">{item.p}</p>
            </li>
          )
        })}
      </ul>
    </Block>
  )
}

export function HowItWorks({ page }: Part) {
  const { t } = useTranslation()
  const Sub = page ? 'h2' : 'h3'
  return (
    <Block page={page} tinted={!page} title={t('how.title')} lead={t('how.lead')}>
      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        {(['buyers', 'sellers'] as const).map((who) => (
          <div key={who} className="flex flex-col rounded-2xl border bg-card p-6 shadow-soft" data-testid={`how-${who}`}>
            <Sub className="text-xl">{t(`how.${who}.title`)}</Sub>
            <ol className="mt-5 grid flex-1 content-start gap-5">
              {(t(`how.${who}.steps`, { returnObjects: true }) as Item[]).map((step, i) => (
                <li key={step.h} className="flex gap-4">
                  <span aria-hidden="true" className="num grid size-8 shrink-0 place-items-center rounded-full bg-secondary text-sm font-bold text-secondary-foreground">
                    {i + 1}
                  </span>
                  <div>
                    <p className="font-semibold">{step.h}</p>
                    <p className="mt-1 text-muted-foreground">{step.p}</p>
                  </div>
                </li>
              ))}
            </ol>
            <Button asChild variant={who === 'buyers' ? 'cta' : 'outline'} className="mt-6 self-start">
              <L to={who === 'buyers' ? '/search' : '/signup'}>{t(who === 'buyers' ? 'landing.cta' : 'pricing.plans.owner.cta')}</L>
            </Button>
          </div>
        ))}
      </div>
    </Block>
  )
}

// Example prices in euros per month. Nothing is charged anywhere in the app.
const PLANS = [
  { plan: 'buyer', price: 0, to: '/search' },
  { plan: 'owner', price: 19, to: '/signup' },
  { plan: 'agent', price: 79, to: '/signup' },
] as const

export function Pricing({ page }: Part) {
  const { t } = useTranslation()
  const locale = useLocale()
  const Sub = page ? 'h2' : 'h3'
  return (
    <Block page={page} title={t('pricing.title')} lead={t('pricing.lead')}>
      <p role="note" className="mt-5 flex max-w-2xl gap-3 rounded-lg border border-clay/50 bg-card p-3 text-sm" data-testid="example-note">
        <Info className="mt-0.5 size-4 shrink-0 text-clay-text" aria-hidden="true" />
        {t('pricing.note')}
      </p>
      <ul className="mt-8 grid gap-6 md:grid-cols-3">
        {PLANS.map(({ plan, price, to }) => (
          <li key={plan} className="flex flex-col rounded-2xl border bg-card p-6 shadow-soft" data-plan={plan}>
            <Sub className="text-xl">{t(`pricing.plans.${plan}.name`)}</Sub>
            <p className="mt-1 text-sm text-muted-foreground">{t(`pricing.plans.${plan}.text`)}</p>
            <p className="mt-5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="num text-4xl font-extrabold tracking-tight">{price ? formatPrice(price, locale) : t('pricing.free')}</span>
              {price > 0 && <span className="text-sm text-muted-foreground">{t('pricing.perMonth')}</span>}
              {price > 0 && <Badge variant="outline">{t('pricing.example')}</Badge>}
            </p>
            <ul className="mt-5 grid flex-1 content-start gap-2 text-sm">
              {(t(`pricing.plans.${plan}.features`, { returnObjects: true }) as string[]).map((feature) => (
                <li key={feature} className="flex gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-ring" aria-hidden="true" />
                  {feature}
                </li>
              ))}
            </ul>
            <Button asChild variant={plan === 'owner' ? 'cta' : 'outline'} className="mt-6">
              <L to={to}>{t(`pricing.plans.${plan}.cta`)}</L>
            </Button>
          </li>
        ))}
      </ul>
    </Block>
  )
}

export function Faq({ page }: Part) {
  const { t } = useTranslation()
  return (
    <Block page={page} tinted={!page} title={t('faq.title')} lead={t('faq.lead')}>
      <div className="mt-8 max-w-3xl divide-y rounded-2xl border bg-card" data-testid="faq">
        {(t('faq.items', { returnObjects: true }) as { q: string; a: string }[]).map((item) => (
          <details key={item.q} className="group px-5">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-sm py-3 font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
              {item.q}
              <ChevronDown className="size-4 shrink-0 transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
            </summary>
            <p className="pb-5 leading-relaxed text-muted-foreground">{item.a}</p>
          </details>
        ))}
      </div>
    </Block>
  )
}
