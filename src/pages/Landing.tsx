import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { L } from '@/lib/locale'

export default function Landing() {
  const { t } = useTranslation()
  return (
    <section className="plot-lines flex flex-1 items-center">
      <div className="mx-auto max-w-3xl px-4 py-20 text-center">
        <h1 className="text-4xl sm:text-6xl">{t('landing.title')}</h1>
        <p className="mx-auto mt-5 max-w-xl text-lg text-muted-foreground">{t('landing.lead')}</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button asChild variant="cta" size="lg">
            <L to="/search">{t('landing.cta')}</L>
          </Button>
          <Button asChild variant="outline" size="lg">
            <L to="/login">{t('landing.demo')}</L>
          </Button>
        </div>
      </div>
    </section>
  )
}
