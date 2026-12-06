import length from '@turf/length'
import { ArrowLeft, BadgeCheck, CircleDashed, ExternalLink, FlaskConical, Ruler, UserRound } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router'
import { EnquiryBox } from '@/components/EnquiryBox'
import { MapGate, useMapAllowed } from '@/components/map/MapGate'
import { CompareButton, FavouriteButton } from '@/components/PlotActions'
import { PlotBadges, PlotCard, PlotShape, useUnits } from '@/components/PlotCard'
import { ReportListing } from '@/components/TrustDialogs'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { getPlot, photoUrl, recordView, similarPlots, useAsync, type Plot as PlotData, type Similar } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { bboxOf, formatAcres, formatDistance, formatHectares, formatM2, formatPrice, formatPricePerM2, mapsAppUrl, padBbox, versusMedian } from '@/lib/geo'
import { L, useLocale } from '@/lib/locale'
import { setPref } from '@/lib/prefs'
import { EmptyState } from './Status'

function Note({ icon: Icon, children }: { icon: typeof FlaskConical; children: ReactNode }) {
  return (
    <p className="flex gap-2.5 rounded-lg border bg-card p-3 text-sm">
      <Icon className="mt-0.5 size-4 shrink-0 text-clay-text" aria-hidden="true" />
      <span>{children}</span>
    </p>
  )
}

function Gallery({ plot }: { plot: PlotData }) {
  const { t } = useTranslation()
  const [index, setIndex] = useState(0)
  if (!plot.photos.length)
    return (
      <figure>
        <PlotShape polygon={plot.geometry} landUse={plot.land_use} approximate={!plot.exact_shown} className="aspect-[16/9] w-full rounded-xl border" />
        <figcaption className="mt-1.5 text-xs text-muted-foreground">{t('plot.noPhotos')}</figcaption>
      </figure>
    )
  const photo = plot.photos[Math.min(index, plot.photos.length - 1)]
  return (
    <div>
      <img
        src={photoUrl(photo.path)}
        width={photo.width}
        height={photo.height}
        alt={t('plot.photoAlt', { n: index + 1, total: plot.photos.length })}
        className="aspect-[16/9] w-full rounded-xl border bg-muted object-cover"
      />
      {plot.photos.length > 1 && (
        <ul className="mt-2 flex gap-2 overflow-x-auto pb-1">
          {plot.photos.map((p, i) => (
            <li key={p.id}>
              <button type="button" onClick={() => setIndex(i)} aria-current={i === index} className="block overflow-hidden rounded-lg border-2 border-transparent outline-none focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=true]:border-primary">
                <img src={photoUrl(p.path)} alt={t('plot.photoAlt', { n: i + 1, total: plot.photos.length })} loading="lazy" className="h-16 w-24 object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Price per m² against the same land use nearby. Parcela listings only, and never called a valuation. */
function Comparison({ plot, context }: { plot: PlotData; context: Similar['context'] }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const percent = versusMedian(plot.price_per_m2, context?.median_ppm ?? null)
  const share = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(Math.abs(percent ?? 0) / 100)
  return (
    <section aria-labelledby="compare-title" className="rounded-xl border bg-card p-4" data-testid="price-comparison">
      <h2 id="compare-title" className="text-lg">
        {t('plot.compareTitle')}
      </h2>
      {percent === null || !context?.count ? (
        <p className="mt-2 text-sm">{t('plot.compareNone')}</p>
      ) : (
        <>
          <p className="num mt-2">
            <strong className="text-xl">{formatPricePerM2(plot.price_per_m2, locale)}</strong>
            <span className="ml-2 text-sm">{t(percent < 0 ? 'plot.compareBelow' : percent > 0 ? 'plot.compareAbove' : 'plot.compareSame', { percent: share, count: context.count })}</span>
          </p>
          <p className="num mt-1 text-sm text-muted-foreground">
            {t('plot.compareRange', {
              median: formatPricePerM2(context.median_ppm!, locale),
              min: formatPricePerM2(context.min_ppm!, locale),
              max: formatPricePerM2(context.max_ppm!, locale),
            })}
          </p>
        </>
      )}
      <p className="mt-2 text-xs text-muted-foreground">{t('plot.compareNote')}</p>
    </section>
  )
}

export default function Plot() {
  const { t } = useTranslation()
  const locale = useLocale()
  const { id = '' } = useParams()
  const { session } = useAuth()
  const units = useUnits()
  const mapAllowed = useMapAllowed()
  // Asked again after signing in or out: what a visitor may see depends on who they are.
  const { data: plot, loading, error, reload } = useAsync(() => getPlot(id), [id, session?.user.id])
  const { data: similar } = useAsync(() => similarPlots(id), [id, session?.user.id])
  const [measuring, setMeasuring] = useState(false)
  const [measured, setMeasured] = useState<number | null>(null)
  const countable = plot?.id === id && plot.status === 'published' && !plot.is_owner
  useEffect(() => {
    if (countable) recordView(id)
  }, [countable, id])

  if (loading && plot?.id !== id)
    return (
      <div className="mx-auto grid w-full max-w-7xl gap-4 px-4 py-8" aria-busy="true">
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="aspect-[16/9] w-full max-w-3xl rounded-xl" />
        <Skeleton className="h-40 w-full max-w-3xl" />
      </div>
    )
  if (error)
    return (
      <EmptyState title={t('search.errorTitle')} text={t(error.key)}>
        <Button onClick={reload}>{t('common.retry')}</Button>
      </EmptyState>
    )
  // A draft without a boundary has no page yet; its owner edits it in the wizard.
  if (!plot || !plot.geometry)
    return (
      <EmptyState title={t('plot.notFoundTitle')} text={t('plot.notFoundText')}>
        <Button asChild variant="cta">
          <L to="/search">{t('plot.backToSearch')}</L>
        </Button>
      </EmptyState>
    )

  const facts: [string, string][] = [
    [t('landUse.label'), t(`landUse.${plot.land_use}`)],
    [t('plot.access.label'), t(`plot.access.${plot.access}`)],
    [t('plot.utilities'), `${t(plot.water ? 'plot.water' : 'plot.noWater')} · ${t(plot.power ? 'plot.power' : 'plot.noPower')}`],
    [t('plot.location'), [plot.place, t(plot.exact_shown ? 'plot.locationExact' : 'plot.approximate')].filter(Boolean).join(' · ')],
  ]
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6">
      <title>{`${plot.title} · Parcela`}</title>
      <L to="/search" className="inline-flex items-center gap-1.5 rounded-sm py-1 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" /> {t('plot.backToSearch')}
      </L>
      <header className="mt-3">
        <PlotBadges plot={plot} />
        <h1 className="mt-2 text-3xl sm:text-4xl">{plot.title}</h1>
        <p className="mt-1 text-muted-foreground">
          {t(`landUse.${plot.land_use}`)}
          {plot.place && ` · ${plot.place}`}
          {plot.status === 'sold' && ` · ${t('plot.sold')}`}
        </p>
      </header>

      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid min-w-0 gap-6">
          <Gallery plot={plot} />

          <section aria-labelledby="map-title">
            <h2 id="map-title" className="sr-only">
              {t('plot.mapLabel')}
            </h2>
            <MapGate
              className="h-80 rounded-xl border sm:h-[26rem]"
              label={t('plot.mapLabel')}
              bbox={padBbox(bboxOf(plot.geometry), 0.6)}
              outline={{ polygon: plot.geometry, approximate: !plot.exact_shown }}
              embedded
              draw={measuring ? { kind: 'line', onChange: (s) => setMeasured(s.geometry?.type === 'LineString' ? length({ type: 'Feature', geometry: s.geometry, properties: {} }) * 1000 : null) } : null}
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {mapAllowed && (
                <Button
                  variant="outline"
                  size="sm"
                  aria-pressed={measuring}
                  onClick={() => {
                    setMeasuring(!measuring)
                    setMeasured(null)
                  }}
                  data-testid="measure"
                >
                  <Ruler /> {t(measuring ? 'plot.measureDone' : 'plot.measure')}
                </Button>
              )}
              <Button asChild variant="outline" size="sm">
                <a href={mapsAppUrl(plot.lat, plot.lng)} target="_blank" rel="noreferrer">
                  <ExternalLink /> {t('plot.openMaps')}
                </a>
              </Button>
              {measuring && (
                <p className="num text-sm" aria-live="polite" data-testid="measured">
                  {measured ? t('plot.measured', { distance: formatDistance(measured, locale) }) : t('plot.measureHint')}
                </p>
              )}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{t(plot.exact_shown ? 'plot.exactNote' : 'plot.approximateNote')}</p>
          </section>

          <section aria-labelledby="details-title">
            <h2 id="details-title" className="text-xl">
              {t('plot.details')}
            </h2>
            <dl className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {facts.map(([term, value]) => (
                <div key={term} className="border-b pb-2">
                  <dt className="text-xs text-muted-foreground">{term}</dt>
                  <dd className="font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section aria-labelledby="description-title">
            <h2 id="description-title" className="text-xl">
              {t('plot.description')}
            </h2>
            <p className="mt-2 max-w-prose leading-relaxed whitespace-pre-line">{plot.description || t('plot.noDescription')}</p>
          </section>

          <div className="grid gap-2">
            {plot.is_owner && (
              <Note icon={UserRound}>
                {t('plot.yours', { status: t(`listings.status.${plot.status}`) })}{' '}
                <L to="/app" className="font-medium underline underline-offset-4">
                  {t('nav.listings')}
                </L>
              </Note>
            )}
            {plot.is_demo && <Note icon={FlaskConical}>{t('plot.demoNote')}</Note>}
            {plot.verified && <Note icon={BadgeCheck}>{t('plot.verifiedNote')}</Note>}
            {!plot.exact_shown && <Note icon={CircleDashed}>{t('plot.approximateNote')}</Note>}
          </div>
        </div>

        <aside className="grid content-start gap-4 lg:sticky lg:top-20 lg:self-start">
          <section aria-labelledby="facts-title" className="rounded-xl border bg-card p-4 shadow-soft">
            <h2 id="facts-title" className="sr-only">
              {t('plot.facts')}
            </h2>
            <p className="num text-3xl font-extrabold" data-testid="plot-price">
              {formatPrice(plot.price, locale)}
            </p>
            <dl className="num mt-3 grid grid-cols-2 gap-3 text-sm">
              <div data-testid="plot-area">
                <dt className="text-xs text-muted-foreground">{t('plot.area')}</dt>
                <dd className="font-semibold">
                  {formatM2(plot.area_m2, locale)}
                </dd>
                <dd className="text-muted-foreground">{units === 'imperial' ? formatAcres(plot.area_m2, locale) : formatHectares(plot.area_m2, locale)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{t('plot.ppm')}</dt>
                <dd className="font-semibold">{formatPricePerM2(plot.price_per_m2, locale)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{t('plot.perimeter')}</dt>
                <dd className="font-semibold">{formatDistance(plot.perimeter_m, locale)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{t('plot.units')}</dt>
                <dd className="mt-0.5 inline-flex rounded-lg border p-0.5">
                  {(['metric', 'imperial'] as const).map((u) => (
                    <button
                      key={u}
                      type="button"
                      aria-pressed={units === u}
                      onClick={() => setPref('parcela.units', u)}
                      className="min-h-8 rounded-md px-2.5 text-xs font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-secondary aria-pressed:text-secondary-foreground"
                      data-testid={`units-${u}`}
                    >
                      {t(u === 'metric' ? 'plot.hectares' : 'plot.acres')}
                    </button>
                  ))}
                </dd>
              </div>
            </dl>
            <p className="mt-4 border-t pt-3 text-sm">{t('plot.seller', { name: plot.seller_name })}</p>
            {plot.published_at && (
              <p className="text-xs text-muted-foreground">{t('plot.listed', { date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(plot.published_at)) })}</p>
            )}
          </section>
          <div className="flex flex-wrap gap-2">
            <FavouriteButton id={plot.id} />
            <CompareButton id={plot.id} />
          </div>
          {plot.status === 'published' && !plot.is_owner && <EnquiryBox listingId={plot.id} price={plot.price} />}
          {similar && <Comparison plot={plot} context={similar.context} />}
          {!plot.is_owner && (
            <div>
              <ReportListing id={plot.id} />
            </div>
          )}
        </aside>
      </div>

      <section aria-labelledby="similar-title" className="mt-10">
        <h2 id="similar-title" className="text-2xl">
          {t('plot.similar')}
        </h2>
        {similar && !similar.plots.length && <p className="mt-2 text-muted-foreground">{t('plot.similarNone')}</p>}
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="similar-plots">
          {similar?.plots.map((p) => <PlotCard key={p.id} plot={p} actions={<CompareButton id={p.id} compact />} />)}
        </div>
      </section>
    </div>
  )
}
