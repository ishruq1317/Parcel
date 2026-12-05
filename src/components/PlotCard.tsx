import type { Polygon } from 'geojson'
import { BadgeCheck, CircleDashed, Droplets, FlaskConical, Route, Zap } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { photoUrl, type PlotCard as Card } from '@/lib/api'
import { fitPath, formatArea, formatPrice, formatPricePerM2, type LandUse, type Units } from '@/lib/geo'
import { L, useLocale } from '@/lib/locale'
import { usePref } from '@/lib/prefs'
import { cn } from '@/lib/utils'

export const useUnits = (): Units => (usePref('parcela.units') === 'imperial' ? 'imperial' : 'metric')

/** The plot's own outline as a small site plan. Every listing has one, so no card is ever without a picture. */
export function PlotShape({ polygon, landUse, approximate, className }: { polygon?: Polygon | null; landUse?: LandUse | null; approximate?: boolean; className?: string }) {
  const id = useId()
  const [w, h] = [320, 200]
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={cn('plot-lines bg-muted text-primary', className)} aria-hidden="true">
      <defs>
        {/* Land use as a drawing convention: rows for fields, dots for trees, both for mixed land. */}
        <pattern id={`${id}agricultural`} width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <path d="M0 0V9" stroke="currentColor" strokeWidth="1.2" opacity="0.45" />
        </pattern>
        <pattern id={`${id}forest`} width="11" height="11" patternUnits="userSpaceOnUse">
          <circle cx="3" cy="3" r="1.7" fill="currentColor" opacity="0.5" />
          <circle cx="8.5" cy="8.5" r="1.3" fill="currentColor" opacity="0.4" />
        </pattern>
        <pattern id={`${id}mixed`} width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <path d="M0 0V14" stroke="currentColor" strokeWidth="1" opacity="0.4" />
          <circle cx="7" cy="7" r="1.6" fill="currentColor" opacity="0.45" />
        </pattern>
      </defs>
      {polygon && (
        <>
          <path d={fitPath(polygon, w, h, 26)} className="fill-moss/25" />
          {landUse && landUse !== 'building' && <path d={fitPath(polygon, w, h, 26)} fill={`url(#${id}${landUse})`} />}
          <path d={fitPath(polygon, w, h, 26)} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeDasharray={approximate ? '7 5' : undefined} />
        </>
      )}
    </svg>
  )
}

export function PlotBadges({ plot, className }: { plot: Pick<Card, 'is_demo' | 'verified' | 'approximate'>; className?: string }) {
  const { t } = useTranslation()
  return (
    <div className={cn('flex flex-wrap gap-1', className)}>
      {plot.is_demo && (
        <Badge variant="secondary" className="bg-card text-foreground" data-testid="demo-badge">
          <FlaskConical /> {t('plot.demo')}
        </Badge>
      )}
      {plot.verified && (
        <Badge className="bg-primary text-primary-foreground">
          <BadgeCheck /> {t('plot.verified')}
        </Badge>
      )}
      {plot.approximate && (
        <Badge variant="secondary" className="bg-card text-foreground">
          <CircleDashed /> {t('plot.approximate')}
        </Badge>
      )}
    </div>
  )
}

/** Road, water and power as icons with text for screen readers. */
export function Utilities({ plot }: { plot: Pick<Card, 'access' | 'water' | 'power'> }) {
  const { t } = useTranslation()
  const items = [
    plot.access !== 'none' && { icon: Route, label: t(`plot.access.${plot.access}`) },
    plot.water && { icon: Droplets, label: t('plot.water') },
    plot.power && { icon: Zap, label: t('plot.power') },
  ].filter((i) => i !== false)
  if (!items.length) return null
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {items.map(({ icon: Icon, label }) => (
        <li key={label} className="flex items-center gap-1">
          <Icon className="size-3.5" aria-hidden="true" /> {label}
        </li>
      ))}
    </ul>
  )
}

/**
 * One listing in a list. `row` puts the picture beside the text (search results); otherwise it sits on top.
 * The title is the link; `actions` are extra buttons (show on map, save, compare).
 */
export function PlotCard({
  plot,
  shape,
  row,
  active,
  actions,
  footer,
  onActivate,
  ...rest
}: {
  plot: Card & { shape?: Polygon | null; distance_m?: number }
  /** The outline, when it does not come with the card itself (search results carry it as the feature geometry). */
  shape?: Polygon
  row?: boolean
  active?: boolean
  actions?: ReactNode
  footer?: ReactNode
  /** Clicking the card (not its title link or buttons) does this instead of opening the plot. */
  onActivate?: () => void
} & Omit<React.ComponentProps<'article'>, 'children'>) {
  const { t } = useTranslation()
  const locale = useLocale()
  const units = useUnits()
  return (
    <article
      {...rest}
      data-plot={plot.id}
      onClick={onActivate && ((e) => !(e.target as Element).closest('a,button') && onActivate())}
      className={cn(
        'group relative flex overflow-hidden rounded-xl border bg-card shadow-soft transition-shadow duration-200 hover:shadow-md',
        row ? 'flex-row' : 'flex-col',
        active && 'ring-2 ring-ring',
        onActivate && 'cursor-pointer',
        rest.className,
      )}
    >
      <div className={cn('relative shrink-0', row ? 'w-32 sm:w-40' : 'aspect-[16/10] w-full')}>
        {plot.photo ? (
          <img src={photoUrl(plot.photo)} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
        ) : (
          <PlotShape polygon={shape ?? plot.shape} landUse={plot.land_use} approximate={plot.approximate} className="absolute inset-0 size-full" />
        )}
        {!row && <PlotBadges plot={plot} className="absolute top-2 left-2" />}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-3">
        {row && <PlotBadges plot={plot} />}
        <h3 className="text-base leading-snug font-semibold">
          {/* Unless the card has its own click action, the whole card is the target of the title link. */}
          <L to={`/plot/${plot.id}`} className={cn('rounded-sm underline-offset-4 outline-none hover:underline focus-visible:underline', !onActivate && 'after:absolute after:inset-0')}>
            {plot.title}
          </L>
        </h3>
        <p className="text-sm text-muted-foreground">
          {t(`landUse.${plot.land_use}`)}
          {plot.place && ` · ${plot.place}`}
          {plot.distance_m != null && ` · ${t('plot.away', { distance: new Intl.NumberFormat(locale, { style: 'unit', unit: 'kilometer', maximumFractionDigits: 1 }).format(plot.distance_m / 1000) })}`}
        </p>
        <p className="num flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <span className="text-lg font-bold">{formatPrice(plot.price, locale)}</span>
          <span className="text-sm">{formatArea(plot.area_m2, locale, units)}</span>
          <span className="text-sm text-muted-foreground">{formatPricePerM2(plot.price_per_m2, locale)}</span>
        </p>
        <Utilities plot={plot} />
        {footer}
        {actions && <div className="relative z-10 mt-auto flex flex-wrap gap-1 pt-1">{actions}</div>}
      </div>
    </article>
  )
}
