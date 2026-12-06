import { CircleAlert, FlaskConical, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { PlotShape, useUnits } from '@/components/PlotCard'
import { TrendChart } from '@/components/TrendChart'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError, deleteListing, demoApprove, listingStats, myListings, photoUrl, saveListing, setListingStatus, submitListing, useAsync, type ListingStatus, type OwnListing } from '@/lib/api'
import { formatArea, formatPrice, formatPricePerM2 } from '@/lib/geo'
import { L, useLocale, useLocalePath } from '@/lib/locale'
import { EmptyState } from '../Status'

const statusLook: Record<ListingStatus, string> = {
  draft: 'bg-muted text-foreground',
  in_review: 'bg-secondary text-secondary-foreground',
  published: 'bg-primary text-primary-foreground',
  rejected: 'bg-destructive/10 text-destructive',
  sold: 'bg-foreground text-background',
}
const isEmpty = (l: OwnListing) => l.status === 'draft' && !l.title && !l.shape && l.price === null

/** The seller's home: every listing with its status and what can be done with it next. */
export default function Listings() {
  const { t } = useTranslation()
  const locale = useLocale()
  const lp = useLocalePath()
  const navigate = useNavigate()
  const units = useUnits()
  const { data: listings, loading, error, reload } = useAsync(myListings, [])
  // The numbers are an extra: the page works without them.
  const { data: stats } = useAsync(listingStats, [])
  const [busy, setBusy] = useState<string | null>(null)
  const [toDelete, setToDelete] = useState<OwnListing | null>(null)

  /** Runs one action on one listing, says how it went and refreshes the list. */
  async function act(id: string, run: () => Promise<unknown>, done: string) {
    setBusy(id)
    try {
      await run()
      toast.success(t(done))
      reload()
    } catch (e) {
      toast.error(t(e instanceof ApiError ? e.key : 'errors.generic'))
    } finally {
      setBusy(null)
    }
  }

  async function create() {
    setBusy('new')
    try {
      // An untouched draft is reused, so pressing the button twice does not leave empty drafts behind.
      const id = listings?.find(isEmpty)?.id ?? (await saveListing(null, {}))
      await navigate(lp(`/app/listings/${id}`))
    } catch (e) {
      toast.error(t(e instanceof ApiError ? e.key : 'errors.generic'))
      setBusy(null)
    }
  }

  const newButton = (testId?: string) => (
    <Button variant="cta" onClick={() => void create()} disabled={busy === 'new'} data-testid={testId}>
      <Plus /> {t('listings.new')}
    </Button>
  )
  const date = (iso: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso))

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8">
      <title>{`${t('nav.listings')} · Parcela`}</title>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl">{t('nav.listings')}</h1>
          <p className="mt-1 text-muted-foreground">{t('app.home.seller')}</p>
        </div>
        {newButton('new-listing')}
      </div>

      {loading && !listings && (
        <div className="mt-6 grid gap-3" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-32 w-full rounded-xl" />
          ))}
        </div>
      )}
      {error && (
        <EmptyState title={t('search.errorTitle')} text={t(error.key)}>
          <Button onClick={reload}>{t('common.retry')}</Button>
        </EmptyState>
      )}
      {listings && !listings.length && (
        <EmptyState title={t('listings.emptyTitle')} text={t('listings.emptyText')}>
          {newButton()}
        </EmptyState>
      )}

      <ul className="mt-6 grid gap-3" data-testid="my-listings">
        {listings?.map((l) => {
          const editable = l.status === 'draft' || l.status === 'rejected'
          const disabled = busy === l.id
          const numbers = stats?.find((s) => s.id === l.id)
          return (
            <li key={l.id} className="overflow-hidden rounded-xl border bg-card shadow-soft" data-listing={l.id} data-status={l.status}>
             <div className="flex flex-col sm:flex-row">
              <div className="relative aspect-[16/10] shrink-0 sm:w-44">
                {l.photo ? <img src={photoUrl(l.photo)} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" /> : <PlotShape polygon={l.shape} landUse={l.land_use} approximate={l.approximate} className="absolute inset-0 size-full" />}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2 p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge className={statusLook[l.status]} data-testid="listing-status">
                    {t(`listings.status.${l.status}`)}
                  </Badge>
                  {l.sandbox && (
                    <Badge variant="secondary" className="bg-card text-foreground">
                      <FlaskConical /> {t('listings.sandbox')}
                    </Badge>
                  )}
                </div>
                <h2 className="text-base leading-snug font-semibold">{l.title || t('listings.untitled')}</h2>
                <p className="num flex flex-wrap items-baseline gap-x-3 text-sm">
                  {l.price !== null && <span className="font-bold">{formatPrice(l.price, locale)}</span>}
                  {l.area_m2 !== null && <span>{formatArea(l.area_m2, locale, units)}</span>}
                  {l.price_per_m2 !== null && <span className="text-muted-foreground">{formatPricePerM2(l.price_per_m2, locale)}</span>}
                  <span className="text-muted-foreground">{t('listings.changed', { date: date(l.updated_at) })}</span>
                </p>
                {l.status === 'rejected' && l.rejection_reason && (
                  <p className="flex gap-2 text-sm text-destructive">
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> {t('wizard.rejected', { reason: l.rejection_reason })}
                  </p>
                )}
                {l.status === 'in_review' && <p className="text-sm text-muted-foreground">{t(l.sandbox ? 'listings.inReviewDemo' : 'listings.inReview')}</p>}
                <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
                  {editable ? (
                    <Button asChild size="sm" variant="outline">
                      <L to={`/app/listings/${l.id}`}>
                        <Pencil /> {t('listings.edit')}
                      </L>
                    </Button>
                  ) : (
                    <Button asChild size="sm" variant="outline">
                      <L to={`/plot/${l.id}`}>{t('listings.view')}</L>
                    </Button>
                  )}
                  {l.status === 'in_review' && l.sandbox && (
                    <Button size="sm" variant="cta" disabled={disabled} onClick={() => void act(l.id, () => demoApprove(l.id), 'listings.done.published')} data-testid="demo-approve">
                      {t('listings.demoApprove')}
                    </Button>
                  )}
                  {l.status === 'published' && (
                    <Button size="sm" variant="outline" disabled={disabled} onClick={() => void act(l.id, () => setListingStatus(l.id, 'sold'), 'listings.done.sold')}>
                      {t('listings.markSold')}
                    </Button>
                  )}
                  {l.status === 'sold' && (
                    <Button size="sm" variant="outline" disabled={disabled} onClick={() => void act(l.id, () => setListingStatus(l.id, 'published'), 'listings.done.published')}>
                      {t('listings.relist')}
                    </Button>
                  )}
                  {(l.status === 'published' || l.status === 'in_review') && (
                    <Button size="sm" variant="ghost" disabled={disabled} onClick={() => void act(l.id, () => setListingStatus(l.id, 'draft'), 'listings.done.withdrawn')} data-testid="withdraw">
                      {t('listings.withdraw')}
                    </Button>
                  )}
                  {l.status === 'rejected' && (
                    <Button size="sm" variant="ghost" disabled={disabled} onClick={() => void act(l.id, () => submitListing(l.id), 'wizard.submitted')}>
                      {t('listings.resubmit')}
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" className="text-destructive" disabled={disabled} onClick={() => setToDelete(l)} data-testid="delete-listing">
                    <Trash2 /> {t('common.delete')}
                  </Button>
                </div>
              </div>
             </div>
              {numbers && (
                <div className="border-t p-3">
                  <TrendChart stats={numbers} />
                </div>
              )}
            </li>
          )
        })}
      </ul>

      <AlertDialog open={toDelete !== null} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('listings.deleteTitle', { title: toDelete?.title || t('listings.untitled') })}</AlertDialogTitle>
            <AlertDialogDescription>{t('listings.deleteText')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => toDelete && void act(toDelete.id, () => deleteListing(toDelete.id), 'listings.done.deleted')} data-testid="confirm-delete">
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
