import { useTranslation } from 'react-i18next'
import { useAuth } from '@/lib/auth'

export default function AppHome() {
  const { t } = useTranslation()
  const { profile } = useAuth()
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-10">
      <h1 className="text-3xl">{t('app.welcome', { name: profile?.display_name })}</h1>
      <p className="mt-2 text-muted-foreground">{t(`app.home.${profile?.role ?? 'buyer'}`)}</p>
    </div>
  )
}
