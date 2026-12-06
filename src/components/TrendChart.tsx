import { useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { ListingStats } from '@/lib/api'
import { useLocale } from '@/lib/locale'

/**
 * A listing's numbers: three totals, then views per day as a small area chart.
 * One series, so the caption names it and there is no legend. Hover, touch or the arrow keys read out a day;
 * the same figures are in the table underneath.
 */
export function TrendChart({ stats }: { stats: ListingStats }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const { days } = stats
  const [at, setAt] = useState<number | null>(null)
  const [w, h] = [600, 80]
  const last = Math.max(days.length - 1, 1)
  const max = Math.max(1, ...days.map((d) => d.views))
  const x = (i: number) => (i * w) / last
  const y = (views: number) => h - 1 - (views / max) * (h - 10)
  const line = days.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(d.views).toFixed(1)}`).join('')
  const date = (iso: string, long = false) => new Intl.DateTimeFormat(locale, long ? { dateStyle: 'medium' } : { day: 'numeric', month: 'short' }).format(new Date(`${iso}T12:00:00`))
  const number = (value: number) => new Intl.NumberFormat(locale).format(value)
  const day = at === null ? null : days[at]

  const point = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    setAt(Math.min(last, Math.max(0, Math.round(((e.clientX - box.left) / box.width) * last))))
  }
  const step = (e: KeyboardEvent) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!move) return
    e.preventDefault()
    setAt((old) => Math.min(last, Math.max(0, (old ?? last) + move)))
  }

  if (!days.length) return null
  return (
    <div className="num" data-testid="listing-stats">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-1">
        <dl className="flex flex-wrap gap-x-6 gap-y-1">
          {(['views', 'saves', 'enquiries'] as const).map((key) => (
            <div key={key}>
              <dt className="text-xs text-muted-foreground">{t(`stats.${key}`)}</dt>
              <dd className="text-xl font-bold" data-testid={`stat-${key}`}>
                {number(stats[key])}
              </dd>
            </div>
          ))}
        </dl>
        <p className="ml-auto text-xs text-muted-foreground">{t('stats.period', { count: days.length })}</p>
      </div>

      <figure className="mt-2">
        <figcaption className="flex justify-between text-xs text-muted-foreground">
          <span>{t('stats.perDay')}</span>
          <span>{t('stats.peak', { count: max })}</span>
        </figcaption>
        <div
          className="relative mt-1 rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          role="group"
          tabIndex={0}
          aria-label={t('stats.chartLabel', { title: stats.title })}
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={() => setAt(null)}
          onKeyDown={step}
          onBlur={() => setAt(null)}
        >
          <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="block h-20 w-full text-ring" aria-hidden="true">
            <path d={`${line}L${w} ${h}L0 ${h}Z`} fill="currentColor" opacity="0.1" />
            <path d={line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            <line x1="0" x2={w} y1={h - 0.5} y2={h - 0.5} className="stroke-border" vectorEffect="non-scaling-stroke" />
          </svg>
          {day && at !== null && (
            <>
              <span className="pointer-events-none absolute inset-y-0 w-px bg-muted-foreground" style={{ left: `${(x(at) / w) * 100}%` }} />
              <span className="pointer-events-none absolute size-2.5 -translate-1/2 rounded-full bg-ring ring-2 ring-card" style={{ left: `${(x(at) / w) * 100}%`, top: `${(y(day.views) / h) * 100}%` }} />
            </>
          )}
          {/* Announced to screen readers as the arrow keys move through the days. */}
          <p
            role="status"
            className={`pointer-events-none absolute -top-1 z-10 -translate-y-full rounded-lg border bg-popover px-2.5 py-1.5 text-xs whitespace-nowrap text-popover-foreground shadow-soft ${day ? '' : 'sr-only'}`}
            style={day && at !== null ? (at > last / 2 ? { right: `${100 - (x(at) / w) * 100}%` } : { left: `${(x(at) / w) * 100}%` }) : undefined}
            data-testid="stats-tooltip"
          >
            {day && (
              <>
                <strong className="text-sm">{t('stats.viewsCount', { count: day.views })}</strong>
                <span className="text-muted-foreground"> · {date(day.day, true)}</span>
                {(day.saves > 0 || day.enquiries > 0) && <span className="block text-muted-foreground">{[day.saves > 0 && t('stats.savesCount', { count: day.saves }), day.enquiries > 0 && t('stats.enquiriesCount', { count: day.enquiries })].filter(Boolean).join(' · ')}</span>}
              </>
            )}
          </p>
        </div>
        <div className="mt-1 flex justify-between text-xs text-muted-foreground">
          <span>{date(days[0].day)}</span>
          <span>{date(days[days.length - 1].day)}</span>
        </div>
      </figure>

      <details className="mt-1 text-sm">
        <summary className="cursor-pointer rounded-sm py-1 text-xs text-muted-foreground underline-offset-4 hover:underline">{t('stats.table')}</summary>
        <div className="mt-1 max-h-56 overflow-y-auto rounded-lg border" tabIndex={0} role="region" aria-label={t('stats.table')}>
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-card">
              <tr>
                {[t('stats.day'), t('stats.views'), t('stats.saves'), t('stats.enquiries')].map((heading) => (
                  <th key={heading} scope="col" className="px-2 py-1.5 font-medium">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.toReversed().map((d) => (
                <tr key={d.day} className="border-t">
                  <th scope="row" className="px-2 py-1 font-normal">
                    {date(d.day, true)}
                  </th>
                  <td className="px-2 py-1">{number(d.views)}</td>
                  <td className="px-2 py-1">{number(d.saves)}</td>
                  <td className="px-2 py-1">{number(d.enquiries)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
