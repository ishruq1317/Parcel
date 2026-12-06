import { ArrowRight, Search } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { Field } from '@/components/Field'
import { PlotsPicture } from '@/components/map/MapGate'
import { PlotPattern } from '@/components/PlotPattern'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { backendReady } from '@/env'
import { searchPlots, useAsync } from '@/lib/api'
import { DEFAULT_BBOX, LAND_USES, searchParams, type Bbox, type Filters, type LandUse } from '@/lib/geo'
import { L, useLocalePath } from '@/lib/locale'
import { Block, Different, Faq, HowItWorks, Pricing } from './Public'

// Where the demo plots lie closest together, so their outlines are large enough to read.
const PREVIEW_BBOX: Bbox = [-7.91, 38.8, -7.83, 38.835]

function Hero() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const lp = useLocalePath()
  const [use, setUse] = useState<LandUse | 'any'>('any')
  const { data: plots } = useAsync(() => (backendReady ? searchPlots(PREVIEW_BBOX, 14, {}) : Promise.resolve(null)), [])
  const picture = 'aspect-[4/3] w-full sm:aspect-[16/7]'

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const number = (name: string) => Number(form.get(name)) || undefined
    const filters: Filters = { price_max: number('price'), area_min: number('area'), land_use: use === 'any' ? undefined : [use] }
    void navigate(`${lp('/search')}?${searchParams({ bbox: DEFAULT_BBOX, filters })}`)
  }

  return (
    <section className="plot-lines border-b">
      <div className="mx-auto w-full max-w-6xl px-4 pt-14 pb-10 sm:pt-20">
        <h1 className="max-w-3xl text-4xl sm:text-6xl">{t('landing.title')}</h1>
        <p className="mt-5 max-w-xl text-lg text-muted-foreground">{t('landing.lead')}</p>

        <div className="relative mt-10">
          <figure className="relative overflow-hidden rounded-2xl border bg-muted shadow-soft" data-testid="hero-preview">
            {plots?.features.length ? (
              <PlotsPicture label={t('landing.preview.alt')} bbox={PREVIEW_BBOX} plots={plots} fill className={picture} />
            ) : (
              <PlotPattern className={picture} />
            )}
            <figcaption className="absolute top-3 left-3 flex max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-lg border bg-card px-2.5 py-1.5 text-xs text-muted-foreground">
              {plots?.features.length ? (
                <>
                  <Badge variant="secondary">{t('common.demo')}</Badge>
                  {t('landing.preview.note')}
                </>
              ) : (
                t('landing.preview.empty')
              )}
            </figcaption>
          </figure>

          <form
            role="search"
            aria-label={t('landing.search.label')}
            onSubmit={submit}
            className="relative mx-3 -mt-10 grid gap-3 rounded-2xl border bg-card p-4 shadow-soft sm:absolute sm:inset-x-6 sm:bottom-6 sm:mx-0 sm:mt-0 sm:grid-cols-[1.2fr_1fr_1fr_auto] sm:items-end"
            data-testid="hero-search"
          >
            <Field label={t('landing.search.landUse')}>
              {(c) => (
                <Select value={use} onValueChange={(value) => setUse(value as LandUse | 'any')}>
                  <SelectTrigger id={c.id} className="w-full" data-testid="hero-use">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="any">{t('landing.search.anyUse')}</SelectItem>
                    {LAND_USES.map((option) => (
                      <SelectItem key={option} value={option}>
                        {t(`landUse.${option}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field label={t('landing.search.maxPrice')}>{(c) => <Input {...c} name="price" type="number" inputMode="numeric" min={0} step={1000} data-testid="hero-price" />}</Field>
            <Field label={t('landing.search.minArea')}>{(c) => <Input {...c} name="area" type="number" inputMode="numeric" min={0} step={100} data-testid="hero-area" />}</Field>
            <Button type="submit" variant="cta" data-testid="hero-submit">
              <Search /> {t('landing.search.submit')}
            </Button>
          </form>
        </div>
      </div>
    </section>
  )
}

// Screenshots made by `npm run screenshots`. A missing file just leaves its card without a picture.
const shots = import.meta.glob<string>('../../docs/screenshots/*.jpg', { eager: true, query: '?url', import: 'default' })
const SHOTS = ['search', 'plot', 'wizard', 'thread', 'pipeline', 'compare'] as const

function Shots() {
  const { t } = useTranslation()
  return (
    <Block title={t('landing.shots.title')} lead={t('landing.shots.lead')}>
      <ul className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {SHOTS.map((name) => {
          const title = t(`landing.shots.items.${name}.h`)
          return (
            <li key={name} className="overflow-hidden rounded-2xl border bg-card shadow-soft" data-shot={name}>
              {(['light', 'dark'] as const).map((theme) => {
                const src = shots[`../../docs/screenshots/${name}-${theme}.jpg`]
                return (
                  src && (
                    <img
                      key={theme}
                      src={src}
                      alt={t('landing.shots.alt', { name: title })}
                      width={1280}
                      height={800}
                      loading="lazy"
                      decoding="async"
                      className={`aspect-[16/10] w-full border-b object-cover object-top ${theme === 'light' ? 'dark:hidden' : 'hidden dark:block'}`}
                    />
                  )
                )
              })}
              <div className="p-5">
                <h3 className="text-lg">{title}</h3>
                <p className="mt-1 text-muted-foreground">{t(`landing.shots.items.${name}.p`)}</p>
              </div>
            </li>
          )
        })}
      </ul>
    </Block>
  )
}

export default function Landing() {
  const { t } = useTranslation()
  return (
    <>
      <Hero />
      <Different />
      <HowItWorks />
      <Shots />
      <Pricing />
      <Faq />
      <section className="plot-lines border-t">
        <div className="mx-auto max-w-3xl px-4 py-16 text-center sm:py-20">
          <h2 className="text-3xl sm:text-4xl">{t('landing.final.title')}</h2>
          <p className="mx-auto mt-4 max-w-xl text-lg text-muted-foreground">{t('landing.final.text')}</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Button asChild variant="cta" size="lg">
              <L to="/search">
                {t('landing.cta')} <ArrowRight />
              </L>
            </Button>
            <Button asChild variant="outline" size="lg">
              <L to="/login">{t('landing.demo')}</L>
            </Button>
          </div>
        </div>
      </section>
    </>
  )
}
