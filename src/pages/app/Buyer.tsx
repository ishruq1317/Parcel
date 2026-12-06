import { Bookmark, Heart, Inbox, Trash2, type LucideIcon } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { CompareButton } from '@/components/PlotActions'
import { PlotCard } from '@/components/PlotCard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError, deleteSavedSearch, myEnquiries, myFavourites, mySavedSearches, openSavedSearch, useAsync, type SavedSearch } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { L, useLocale, useLocalePath } from '@/lib/locale'
import { useFavourites } from '@/lib/shortlist'
import { EmptyState } from '../Status'

/** Heading, loading and error handling shared by the buyer's pages. */
function Page({ title, intro, state, children }: { title: string; intro: string; state: { loading: boolean; error?: ApiError; reload: () => void; ready: boolean }; children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8">
      <title>{`${title} · Parcela`}</title>
      <h1 className="text-3xl">{title}</h1>
      <p className="mt-1 text-muted-foreground">{intro}</p>
      {state.loading && !state.ready && (
        <div className="mt-6 grid gap-3" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24 w-full rounded-xl" />
          ))}
        </div>
      )}
      {state.error && (
        <EmptyState title={t('search.errorTitle')} text={t(state.error.key)}>
          <Button onClick={state.reload}>{t('common.retry')}</Button>
        </EmptyState>
      )}
      {children}
    </div>
  )
}

export function Favourites() {
  const { t } = useTranslation()
  const { data, loading, error, reload } = useAsync(myFavourites, [])
  const favourites = useFavourites()
  return (
    <Page title={t('nav.favourites')} intro={t('buyer.favouritesIntro')} state={{ loading, error, reload, ready: Boolean(data) }}>
      {data && !data.length && (
        <EmptyState icon={Heart} title={t('buyer.favouritesEmptyTitle')} text={t('buyer.favouritesEmptyText')}>
          <Button asChild variant="cta">
            <L to="/search">{t('nav.search')}</L>
          </Button>
        </EmptyState>
      )}
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="favourites">
        {data?.map((plot) => (
          <PlotCard
            key={plot.id}
            plot={plot}
            actions={
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    void favourites.toggle(plot.id).then(
                      () => reload(),
                      () => toast.error(t('errors.generic')),
                    )
                  }
                  data-testid="unfavourite"
                >
                  <Heart className="fill-current text-clay-text" /> {t('buyer.unsave')}
                </Button>
                <CompareButton id={plot.id} compact />
              </>
            }
          />
        ))}
      </div>
    </Page>
  )
}

export function SavedSearches() {
  const { t } = useTranslation()
  const locale = useLocale()
  const lp = useLocalePath()
  const navigate = useNavigate()
  const { data, loading, error, reload } = useAsync(mySavedSearches, [])
  const [busy, setBusy] = useState<string | null>(null)

  async function act(search: SavedSearch, run: () => Promise<unknown>) {
    setBusy(search.id)
    try {
      await run()
    } catch (e) {
      toast.error(t(e instanceof ApiError ? e.key : 'errors.generic'))
    } finally {
      setBusy(null)
    }
  }
  /** Opening a search resets its count; the search page marks what was published since the last visit. */
  const open = (search: SavedSearch) =>
    act(search, async () => {
      const since = await openSavedSearch(search.id)
      await navigate(`${lp('/search')}?${search.query}${search.query ? '&' : ''}since=${encodeURIComponent(since)}`)
    })
  const remove = (search: SavedSearch) =>
    act(search, async () => {
      await deleteSavedSearch(search.id)
      toast.success(t('buyer.searchDeleted'))
      reload()
    })

  return (
    <Page title={t('nav.savedSearches')} intro={t('buyer.searchesIntro')} state={{ loading, error, reload, ready: Boolean(data) }}>
      {data && !data.length && (
        <EmptyState icon={Bookmark} title={t('buyer.searchesEmptyTitle')} text={t('buyer.searchesEmptyText')}>
          <Button asChild variant="cta">
            <L to="/search">{t('nav.search')}</L>
          </Button>
        </EmptyState>
      )}
      <ul className="mt-6 grid gap-3" data-testid="saved-searches">
        {data?.map((search) => (
          <li key={search.id} className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4 shadow-soft" data-search={search.id}>
            <div className="min-w-0 flex-1 basis-56">
              <h2 className="text-base font-semibold">{search.name}</h2>
              <p className="text-sm text-muted-foreground">{t('buyer.searchSaved', { date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(search.created_at)) })}</p>
            </div>
            <Badge className={search.new_count ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'} data-testid="new-count" data-count={search.new_count}>
              {t('buyer.newCount', { count: search.new_count })}
            </Badge>
            <Button variant="cta" size="sm" disabled={busy === search.id} onClick={() => void open(search)} data-testid="open-search">
              {t('buyer.openSearch')}
            </Button>
            <Button variant="ghost" size="sm" className="text-destructive" disabled={busy === search.id} onClick={() => void remove(search)} data-testid="delete-search">
              <Trash2 /> {t('common.delete')}
            </Button>
          </li>
        ))}
      </ul>
    </Page>
  )
}

/** The buyer's home: what has changed since the last visit, with a way into each list. */
export function BuyerHome() {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const { data, loading, error, reload } = useAsync(() => Promise.all([mySavedSearches(), myEnquiries(), myFavourites()]), [])
  const [searches, enquiries, favourites] = data ?? [[], [], []]
  const fresh = searches.reduce((sum, s) => sum + s.new_count, 0)
  const unread = enquiries.filter((e) => e.unread).length
  const tiles: [LucideIcon, string, string, string, string | null][] = [
    [Bookmark, '/app/saved-searches', t('nav.savedSearches'), t('buyer.homeSearches', { count: searches.length }), fresh ? t('buyer.newCount', { count: fresh }) : null],
    [Inbox, '/app/enquiries', t('nav.enquiries'), t('buyer.homeEnquiries', { count: enquiries.length }), unread ? t('buyer.unreadCount', { count: unread }) : null],
    [Heart, '/app/favourites', t('nav.favourites'), t('buyer.homeFavourites', { count: favourites.length }), null],
  ]
  return (
    <Page title={t('app.welcome', { name: profile?.display_name })} intro={t('app.home.buyer')} state={{ loading, error, reload, ready: Boolean(data) }}>
      {data && (
        <ul className="mt-6 grid gap-4 sm:grid-cols-3" data-testid="buyer-home">
          {tiles.map(([Icon, to, title, text, news]) => (
            <li key={to} className="relative rounded-xl border bg-card p-4 shadow-soft transition-shadow hover:shadow-md">
              <Icon className="size-5 text-clay-text" aria-hidden="true" />
              <h2 className="mt-3 text-lg">
                <L to={to} className="rounded-sm underline-offset-4 outline-none after:absolute after:inset-0 hover:underline focus-visible:underline">
                  {title}
                </L>
              </h2>
              <p className="text-sm text-muted-foreground">{text}</p>
              {news && <Badge className="mt-3 bg-primary text-primary-foreground">{news}</Badge>}
            </li>
          ))}
        </ul>
      )}
      <Button asChild variant="cta" className="mt-6">
        <L to="/search">{t('nav.search')}</L>
      </Button>
    </Page>
  )
}
