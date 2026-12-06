import { lazy, Suspense, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, Outlet, useLocation, useParams } from 'react-router'
import { Skeleton } from '@/components/ui/skeleton'
import { backendReady } from '@/env'
import { useAuth, type Role } from '@/lib/auth'
import { onConsentLocale, setConsentLanguage } from '@/lib/consent'
import { detectLocale, isLocale } from '@/lib/i18n'
import { useLocalePath, useSwitchLocale } from '@/lib/locale'
import { Footer } from './Footer'
import { Header } from './Header'

// Fetched the first time it is asked for.
const CommandPalette = lazy(() => import('./CommandPalette').then((m) => ({ default: m.CommandPalette })))

export function PageSkeleton() {
  return (
    <div className="mx-auto grid max-w-7xl gap-4 px-4 py-10" aria-busy="true">
      <Skeleton className="h-9 w-64" />
      <Skeleton className="h-5 w-96 max-w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  )
}

/**
 * `/:locale/*`: makes the URL the source of truth for the language. A path without a locale gets one;
 * a language we do not have (`/nl/pricing`, `/pt-BR/pricing`) is replaced by one we do.
 */
export function LocaleGate() {
  const { locale } = useParams()
  const { pathname, search, hash } = useLocation()
  const { i18n } = useTranslation()
  const switchLocale = useSwitchLocale()
  const valid = isLocale(locale)

  useEffect(() => {
    if (!valid) return
    document.documentElement.lang = locale
    if (i18n.language !== locale) void i18n.changeLanguage(locale)
    void setConsentLanguage(locale)
  }, [locale, valid, i18n])
  // The cookie banner's own language menu switches the whole site.
  useEffect(() => onConsentLocale(switchLocale))

  if (!valid) {
    const rest = /^\/[a-z]{2}(-[a-z]{2,4})?(\/|$)/i.test(pathname) ? pathname.replace(/^\/[^/]+/, '') : pathname
    return <Navigate to={`/${detectLocale()}${rest === '/' ? '' : rest}${search}${hash}`} replace />
  }
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Outlet />
    </Suspense>
  )
}

export function Layout() {
  const { t } = useTranslation()
  const [palette, setPalette] = useState<boolean>() // undefined: never opened, so not loaded
  const { pathname } = useLocation()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette((open) => !open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => {
    window.scrollTo(0, 0) // returns a Promise in newer browsers, so it must not be the effect's return value
  }, [pathname])
  return (
    <div className="flex min-h-dvh flex-col">
      <Header onOpenPalette={() => setPalette(true)} />
      {!backendReady && (
        <p role="status" className="bg-clay-strong px-4 py-1.5 text-center text-sm text-white">
          {t('common.noBackend')}
        </p>
      )}
      <main id="main" className="flex flex-1 flex-col">
        <Suspense fallback={<PageSkeleton />}>
          <Outlet />
        </Suspense>
      </main>
      <Footer />
      {palette !== undefined && (
        <Suspense fallback={null}>
          <CommandPalette open={palette} onOpenChange={setPalette} />
        </Suspense>
      )}
    </div>
  )
}

/** Only relative, same-site paths are accepted as a return target. */
export const safeNext = (next: string | null, fallback: string) => (next && next.startsWith('/') && !next.startsWith('//') ? next : fallback)

/** Protected routes send the visitor to `/login?next=…` and bring them back afterwards. */
export function RequireAuth({ roles }: { roles?: Role[] }) {
  const { session, profile, loading } = useAuth()
  const { pathname, search } = useLocation()
  const lp = useLocalePath()
  if (loading || (session && !profile)) return <PageSkeleton />
  if (!session) return <Navigate to={`${lp('/login')}?next=${encodeURIComponent(pathname + search)}`} replace />
  if (roles && profile && !roles.includes(profile.role)) return <Navigate to={lp('/app')} replace />
  return <Outlet />
}
