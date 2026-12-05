import { useTranslation } from 'react-i18next'
import { Mark } from '@/components/Logo'
import { openCookieSettings } from '@/lib/consent'
import { L } from '@/lib/locale'
import { LanguageMenu } from './LanguageMenu'

const YEAR = new Date().getFullYear()

/** One small row. No sitemap, newsletter box or social icons. */
export function Footer() {
  const { t } = useTranslation()
  const link = 'rounded-sm hover:text-foreground hover:underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50'
  return (
    <footer className="border-t text-[13px] text-muted-foreground">
      <div className="mx-auto flex min-h-12 max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2 md:h-12 md:py-0">
        <p className="flex items-center gap-2">
          <Mark className="size-4 text-foreground" />© {YEAR} Parcela
        </p>
        <nav aria-label={t('footer.label')} className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <L to="/privacy" className={link}>
            {t('footer.privacy')}
          </L>
          <L to="/terms" className={link}>
            {t('footer.terms')}
          </L>
          <L to="/imprint" className={link}>
            {t('footer.imprint')}
          </L>
          <button type="button" onClick={openCookieSettings} className={`${link} cursor-pointer`} data-testid="cookie-settings">
            {t('footer.cookieSettings')}
          </button>
          <LanguageMenu />
        </nav>
      </div>
    </footer>
  )
}
