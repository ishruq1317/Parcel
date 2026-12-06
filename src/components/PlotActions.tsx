import { Heart, Scale } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import { MAX_COMPARE } from '@/lib/geo'
import { L } from '@/lib/locale'
import { useCompare, useFavourites } from '@/lib/shortlist'

/** Saves a plot to the buyer's favourites. Visitors are sent to sign in; sellers and admins have no favourites. `compact` shows the icon only. */
export function FavouriteButton({ id, compact }: { id: string; compact?: boolean }) {
  const { t } = useTranslation()
  const { session, profile } = useAuth()
  const { pathname, search } = useLocation()
  const favourites = useFavourites()
  const on = favourites.has(id)
  const size = compact ? 'icon-sm' : 'sm'
  if (!session)
    return (
      <Button asChild variant={compact ? 'ghost' : 'outline'} size={size}>
        <L to={`/login?next=${encodeURIComponent(pathname + search)}`} aria-label={compact ? t('buyer.saveSignIn') : undefined} title={compact ? t('buyer.saveSignIn') : undefined}>
          <Heart /> {!compact && t('buyer.saveSignIn')}
        </L>
      </Button>
    )
  if (profile?.role !== 'buyer') return null
  const label = t(on ? 'buyer.unsave' : 'buyer.save')
  return (
    <Button
      variant={compact ? 'ghost' : 'outline'}
      size={size}
      aria-pressed={on}
      aria-label={compact ? label : undefined}
      title={compact ? label : undefined}
      onClick={() =>
        void favourites.toggle(id).then(
          (saved) => toast.success(t(saved ? 'buyer.savedToast' : 'buyer.unsavedToast')),
          () => toast.error(t('errors.generic')),
        )
      }
      data-testid="favourite"
    >
      <Heart className={on ? 'fill-current text-clay-text' : ''} /> {!compact && label}
    </Button>
  )
}

/** Picks a plot for the side-by-side comparison, three at most. */
export function CompareButton({ id, compact }: { id: string; compact?: boolean }) {
  const { t } = useTranslation()
  const compare = useCompare()
  const on = compare.ids.includes(id)
  const label = t(on ? 'buyer.uncompare' : 'buyer.compare')
  return (
    <Button
      variant={compact ? 'ghost' : 'outline'}
      size={compact ? 'icon-sm' : 'sm'}
      aria-pressed={on}
      aria-label={compact ? label : undefined}
      title={compact ? label : undefined}
      onClick={() => !compare.toggle(id) && toast.error(t('buyer.compareFull', { max: MAX_COMPARE }))}
      data-testid="compare"
    >
      <Scale className={on ? 'text-clay-text' : ''} /> {!compact && label}
    </Button>
  )
}

/** In the header while plots are picked: opens the comparison. */
export function CompareLink() {
  const { t } = useTranslation()
  const { ids } = useCompare()
  if (!ids.length) return null
  return (
    <Button asChild variant="outline" size="sm">
      <L to={`/compare?ids=${ids.join(',')}`} data-testid="compare-link">
        <Scale /> <span className="max-sm:sr-only">{t('buyer.compareOpen')}</span> <span className="num">{ids.length}</span>
      </L>
    </Button>
  )
}
