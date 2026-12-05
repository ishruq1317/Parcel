import { BadgeCheck, FileText, MapPinned } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { MapGate } from '@/components/map/MapGate'
import { PlotBadges, PlotShape } from '@/components/PlotCard'
import { ReasonDialog } from '@/components/TrustDialogs'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { adminListings, adminReports, ApiError, openDocument, resolveReport, reviewListing, setVerified, takeDownListing, useAsync, type ReviewItem } from '@/lib/api'
import { bboxOf, formatHectares, formatM2, formatPrice, formatPricePerM2, padBbox } from '@/lib/geo'
import { L, useLocale } from '@/lib/locale'
import { EmptyState } from '../Status'

type Ask = { title: string; text: string; action: string; run: (reason: string) => Promise<void> }

/** One listing as a reviewer sees it: the true boundary, the figures the server computed, the private documents. */
function Item({ item, showMap, onToggleMap, children }: { item: ReviewItem; showMap: boolean; onToggleMap: () => void; children: ReactNode }) {
  const { t } = useTranslation()
  const locale = useLocale()
  return (
    <li className="rounded-xl border bg-card p-4 shadow-soft" data-listing={item.id}>
      <div className="grid gap-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
        <PlotShape polygon={item.geometry} landUse={item.land_use} className="aspect-[16/10] w-full rounded-lg border" />
        <div className="grid content-start gap-1.5">
          <PlotBadges plot={item} />
          <h3 className="text-lg leading-snug">
            <L to={`/plot/${item.id}`} className="underline-offset-4 hover:underline">
              {item.title}
            </L>
          </h3>
          <p className="text-sm text-muted-foreground">
            {t('plot.seller', { name: item.seller_name })} · {t(`landUse.${item.land_use}`)}
            {item.place && ` · ${item.place}`}
          </p>
          <p className="num flex flex-wrap gap-x-3 text-sm">
            <span className="font-bold">{formatPrice(item.price, locale)}</span>
            <span>
              {formatM2(item.area_m2, locale)} · {formatHectares(item.area_m2, locale)}
            </span>
            <span className="text-muted-foreground">{formatPricePerM2(item.price_per_m2, locale)}</span>
          </p>
          {item.description && <p className="line-clamp-4 text-sm whitespace-pre-line text-muted-foreground">{item.description}</p>}
          <ul className="flex flex-wrap gap-1.5">
            {item.documents.map((doc) => (
              <li key={doc.id}>
                <Button variant="outline" size="sm" onClick={() => void openDocument(doc.path).catch(() => toast.error(t('common.failed')))} data-testid="open-document">
                  <FileText /> {doc.name}
                </Button>
              </li>
            ))}
            {!item.documents.length && <li className="text-sm text-muted-foreground">{t('review.noDocument')}</li>}
          </ul>
        </div>
      </div>
      {/* One map at a time: a browser only allows a handful of them on a page. */}
      {showMap && <MapGate embedded className="mt-3 h-72 rounded-lg border" label={t('plot.mapLabel')} bbox={padBbox(bboxOf(item.geometry), 0.6)} outline={{ polygon: item.geometry }} />}
      <div className="mt-3 flex flex-wrap gap-2 border-t pt-3">
        <Button variant="outline" size="sm" onClick={onToggleMap} aria-expanded={showMap}>
          <MapPinned /> {t(showMap ? 'review.hideMap' : 'review.showMap')}
        </Button>
        {children}
      </div>
    </li>
  )
}

/** The reviewer's home: listings waiting for a decision, ownership checks and reports. */
export default function Review() {
  const { t } = useTranslation()
  const locale = useLocale()
  const queue = useAsync(() => adminListings('in_review'), [])
  const checks = useAsync(() => adminListings('published'), [])
  const reports = useAsync(adminReports, [])
  const [mapOf, setMapOf] = useState<string | null>(null)
  const [ask, setAsk] = useState<Ask | null>(null)
  const refresh = () => {
    queue.reload()
    checks.reload()
    reports.reload()
  }
  const act = (run: Promise<unknown>, done: string) =>
    run.then(
      () => {
        toast.success(t(done))
        refresh()
      },
      (e: unknown) => void toast.error(t(e instanceof ApiError ? e.key : 'errors.generic')),
    )
  const takeDown = (id: string, title: string) =>
    setAsk({ title: t('review.takeDownTitle', { title }), text: t('review.reasonText'), action: t('review.takeDown'), run: (reason) => takeDownListing(id, reason).then(() => void toast.success(t('review.done.takenDown'))) })
  const list = (state: { data?: unknown[]; loading: boolean }, empty: string, children: ReactNode) =>
    state.loading && !state.data ? (
      <Skeleton className="h-40 w-full rounded-xl" />
    ) : state.data?.length ? (
      <ul className="grid gap-3">{children}</ul>
    ) : (
      <EmptyState title={t(empty)} />
    )

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8">
      <title>{`${t('nav.review')} · Parcela`}</title>
      <h1 className="text-3xl">{t('nav.review')}</h1>
      <p className="mt-1 text-muted-foreground">{t('app.home.admin')}</p>

      <Tabs defaultValue="queue" className="mt-6">
        <TabsList>
          <TabsTrigger value="queue" data-testid="tab-queue">
            {t('review.queue')} <span className="num">({queue.data?.length ?? '…'})</span>
          </TabsTrigger>
          <TabsTrigger value="checks" data-testid="tab-checks">
            {t('review.checks')} <span className="num">({checks.data?.length ?? '…'})</span>
          </TabsTrigger>
          <TabsTrigger value="reports" data-testid="tab-reports">
            {t('review.reports')} <span className="num">({reports.data?.length ?? '…'})</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="queue" className="mt-4" data-testid="review-queue">
          {list(
            queue,
            'review.queueEmpty',
            queue.data?.map((item) => (
              <Item key={item.id} item={item} showMap={mapOf === item.id} onToggleMap={() => setMapOf(mapOf === item.id ? null : item.id)}>
                <Button size="sm" variant="cta" onClick={() => void act(reviewListing(item.id, true), 'review.done.approved')} data-testid="approve">
                  {t('review.approve')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setAsk({ title: t('review.rejectTitle', { title: item.title }), text: t('review.reasonText'), action: t('review.reject'), run: (reason) => reviewListing(item.id, false, reason).then(() => void toast.success(t('review.done.rejected'))) })}
                  data-testid="reject"
                >
                  {t('review.reject')}
                </Button>
              </Item>
            )),
          )}
        </TabsContent>

        <TabsContent value="checks" className="mt-4" data-testid="review-checks">
          <p className="mb-3 text-sm text-muted-foreground">{t('review.checksText')}</p>
          {list(
            checks,
            'review.checksEmpty',
            checks.data?.map((item) => (
              <Item key={item.id} item={item} showMap={mapOf === item.id} onToggleMap={() => setMapOf(mapOf === item.id ? null : item.id)}>
                <Button size="sm" variant={item.verified ? 'outline' : 'cta'} onClick={() => void act(setVerified(item.id, !item.verified), item.verified ? 'review.done.unverified' : 'review.done.verified')} data-testid="verify">
                  <BadgeCheck /> {t(item.verified ? 'review.unverify' : 'review.verify')}
                </Button>
                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => takeDown(item.id, item.title)}>
                  {t('review.takeDown')}
                </Button>
              </Item>
            )),
          )}
        </TabsContent>

        <TabsContent value="reports" className="mt-4" data-testid="review-reports">
          {list(
            reports,
            'review.reportsEmpty',
            reports.data?.map((r) => (
              <li key={r.id} className="rounded-xl border bg-card p-4 shadow-soft" data-report={r.id}>
                <h3 className="text-base font-semibold">
                  <L to={`/plot/${r.listing_id}`} className="underline-offset-4 hover:underline">
                    {r.listing_title}
                  </L>
                </h3>
                <p className="mt-1 text-sm">
                  <span className="font-medium">{t(`report.reasons.${r.reason}`)}</span>
                  <span className="text-muted-foreground">
                    {' '}
                    · {r.reporter_name} · {new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(r.created_at))}
                  </span>
                </p>
                {r.details && <p className="mt-1 text-sm whitespace-pre-line text-muted-foreground">{r.details}</p>}
                <div className="mt-3 flex flex-wrap gap-2 border-t pt-3">
                  <Button size="sm" variant="outline" onClick={() => void act(resolveReport(r.id), 'review.done.resolved')} data-testid="resolve-report">
                    {t('review.resolve')}
                  </Button>
                  {r.listing_status === 'published' && (
                    <Button size="sm" variant="ghost" className="text-destructive" onClick={() => takeDown(r.listing_id, r.listing_title)}>
                      {t('review.takeDown')}
                    </Button>
                  )}
                </div>
              </li>
            )),
          )}
        </TabsContent>
      </Tabs>

      {ask && (
        <ReasonDialog
          title={ask.title}
          text={ask.text}
          action={ask.action}
          onClose={() => setAsk(null)}
          onConfirm={async (reason) => {
            await ask.run(reason)
            refresh()
          }}
        />
      )}
    </div>
  )
}
