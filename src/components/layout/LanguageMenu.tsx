import { Languages } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { locales, nativeName } from '@/lib/i18n'
import { useLocale, useSwitchLocale } from '@/lib/locale'

/** Lists each language by its own name. No flags: flags are countries, not languages. */
export function LanguageMenu({ className }: { className?: string }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const switchLocale = useSwitchLocale()
  return (
    <label className={`inline-flex items-center gap-1.5 ${className ?? ''}`}>
      <Languages className="size-4" aria-hidden="true" />
      <span className="sr-only">{t('common.language')}</span>
      <select
        data-testid="language-menu"
        value={locale}
        onChange={(e) => switchLocale(e.target.value)}
        className="cursor-pointer rounded-md bg-transparent py-1 pr-1 text-inherit outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {locales.map((l) => (
          <option key={l} value={l} lang={l} className="bg-popover text-popover-foreground">
            {nativeName(l)}
          </option>
        ))}
      </select>
    </label>
  )
}
