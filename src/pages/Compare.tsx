import { Scale, X } from 'lucide-react'
import { useEffect, useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { FavouriteButton } from '@/components/PlotActions'
import { PlotBadges, PlotShape, useUnits } from '@/components/PlotCard'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { getPlot, photoUrl, useAsync, type Plot } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { compareIds, formatArea, formatDistance, formatPrice, formatPricePerM2, MAX_COMPARE } from '@/lib/geo'
import { L, useLocale } from '@/lib/locale'
import { setCompare } from '@/lib/shortlist'
import { EmptyState } from './Status'

/** Up to three plots side by side. The plots are in the URL, so a comparison can be shared. */
export default function Compare() {
  const { t } = useTranslation()
  const locale = useLocale()
  const units = useUnits()
  const { session } = useAuth()
  const [params, setParams] = useSearchParams()
  const key = compareIds(params.get('ids')).join(',')
  const ids = useMemo(() => (key ? key.split(',') : []), [key])
  useEffect(() => setCompare(ids), [ids])
  const { data, loading, error, reload } = useAsync(() => Promise.all(ids.map(getPlot)), [key, session?.user.id])
  const plots = (data ?? []).filter((p): p is Plot => Boolean(p?.geometry))

  const yes = (value: boolean) => t(value ? 'common.yes' : 'common.no')
  const rows: [string, (p: Plot) => ReactNode][] = [
    [t('plot.price'), (p) => <strong className="text-base">{formatPrice(p.price, locale)}</strong>],
    [t('plot.area'), (p) => formatArea(p.area_m2, locale, units)],
    [t('plot.ppm'), (p) => formatPricePerM2(p.price_per_m2, locale)],
    [t('plot.perimeter'), (p) => formatDistance(p.perimeter_m, locale)],
    [t('landUse.label'), (p) => t(`landUse.${p.land_use}`)],
    [t('plot.access.label'), (p) => t(`plot.access.${p.access}`)],
    [t('plot.water'), (p) => yes(p.water)],
    [t('plot.power'), (p) => yes(p.power)],
    [t('plot.location'), (p) => [p.place, t(p.exact_shown ? 'plot.locationExact' : 'plot.approximate')].filter(Boolean).join(' · ')],
    [t('plot.verified'), (p) => yes(p.verified)],
  ]

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8">
      <title>{`${t('compare.title')} · Parcela`}</title>
      <h1 className="text-3xl">{t('compare.title')}</h1>
      <p className="mt-1 text-muted-foreground">{t('compare.intro', { max: MAX_COMPARE })}</p>

      {loading && !data && <Skeleton className="mt-6 h-96 w-full rounded-xl" />}
      {error && (
        <EmptyState title={t('search.errorTitle')} text={t(error.key)}>
          <Button onClick={reload}>{t('common.retry')}</Button>
        </EmptyState>
      )}
      {data && !plots.length && (
        <EmptyState icon={Scale} title={t('compare.emptyTitle')} text={t('compare.emptyText')}>
          <Button asChild variant="cta">
            <L to="/search">{t('nav.search')}</L>
          </Button>
        </EmptyState>
      )}
      {plots.length > 0 && (
        // Scrolls sideways on a phone; the first column stays in place.
        <div className="mt-6 overflow-x-auto rounded-xl border bg-card shadow-soft" tabIndex={0} role="region" aria-label={t('compare.title')}>
          <table className="num w-full border-collapse text-sm" data-testid="compare-table">
            <thead>
              <tr>
                <td className="sticky left-0 z-10 w-28 bg-card sm:w-40" />
                {plots.map((p) => (
                  <th key={p.id} scope="col" className="min-w-52 p-3 text-left align-top font-normal" data-plot={p.id}>
                    <div className="relative aspect-[16/10] overflow-hidden rounded-lg border">
                      {p.photo ? <img src={photoUrl(p.photo)} alt="" className="absolute inset-0 size-full object-cover" /> : <PlotShape polygon={p.geometry} landUse={p.land_use} approximate={!p.exact_shown} className="absolute inset-0 size-full" />}
                    </div>
                    <PlotBadges plot={p} className="mt-2" />
                    <L to={`/plot/${p.id}`} className="mt-1 block text-base leading-snug font-semibold underline-offset-4 hover:underline">
                      {p.title}
                    </L>
                    <div className="mt-2 flex flex-wrap gap-1">
                      <FavouriteButton id={p.id} compact />
                      <Button variant="ghost" size="sm" onClick={() => setParams({ ids: ids.filter((id) => id !== p.id).join(',') })} data-testid="compare-remove">
                        <X /> {t('compare.remove')}
                      </Button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, value]) => (
                <tr key={label} className="border-t">
                  <th scope="row" className="sticky left-0 z-10 bg-card p-3 text-left text-xs font-medium text-muted-foreground">
                    {label}
                  </th>
                  {plots.map((p) => (
                    <td key={p.id} className="p-3">
                      {value(p)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
