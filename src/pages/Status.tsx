import { Compass, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Mark } from '@/components/Logo'
import { Button } from '@/components/ui/button'

/** An empty state says what to do next. Also used for the 404 and error pages (`page`: it is the whole page, so its title is the page's). */
export function EmptyState({ icon: Icon = Compass, title, text, page, children }: { icon?: LucideIcon; title: string; text?: string; page?: boolean; children?: ReactNode }) {
  const Heading = page ? 'h1' : 'h2'
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-14 text-center">
      <span className="grid size-12 place-items-center rounded-full bg-secondary text-secondary-foreground">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      {page && <title>{`${title} · Parcela`}</title>}
      <Heading className="text-xl">{title}</Heading>
      {text && <p className="text-muted-foreground">{text}</p>}
      {children && <div className="mt-2 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  )
}

export function NotFound() {
  const { t, i18n } = useTranslation()
  return (
    <div className="grid flex-1 place-items-center">
      <EmptyState page title={t('status.notFoundTitle')} text={t('status.notFoundText')}>
        <Button asChild variant="cta">
          <a href={`${import.meta.env.BASE_URL}${i18n.language}`}>{t('status.home')}</a>
        </Button>
        <Button asChild variant="outline">
          <a href={`${import.meta.env.BASE_URL}${i18n.language}/search`}>{t('nav.search')}</a>
        </Button>
      </EmptyState>
    </div>
  )
}

/** Route error boundary. The technical message goes to the console only; no raw error text reaches a user. */
export function ErrorPage() {
  const { t } = useTranslation()
  return (
    <div className="grid min-h-dvh place-items-center">
      <div>
        <Mark className="mx-auto size-10 text-foreground" />
        <EmptyState page icon={TriangleAlert} title={t('status.errorTitle')} text={t('status.errorText')}>
          <Button variant="cta" onClick={() => location.reload()}>
            {t('status.reload')}
          </Button>
          <Button asChild variant="outline">
            <a href={import.meta.env.BASE_URL}>{t('status.home')}</a>
          </Button>
        </EmptyState>
      </div>
    </div>
  )
}
