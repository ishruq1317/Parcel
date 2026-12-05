import { lazy } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/lib/auth'

// Each role has its own home, downloaded only by the people who use it.
const Listings = lazy(() => import('./Listings'))
const Review = lazy(() => import('./Review'))

export default function AppHome() {
  const { t } = useTranslation()
  const { profile } = useAuth()
  if (profile?.role === 'seller') return <Listings />
  if (profile?.role === 'admin') return <Review />
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-10">
      <h1 className="text-3xl">{t('app.welcome', { name: profile?.display_name })}</h1>
      <p className="mt-2 text-muted-foreground">{t('app.home.buyer')}</p>
    </div>
  )
}
