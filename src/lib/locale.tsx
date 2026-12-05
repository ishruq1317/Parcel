import { Link, useLocation, useNavigate, useParams, type LinkProps } from 'react-router'
import { rememberLocale } from './i18n'

/** The active locale from the URL (`/en/…`). */
export const useLocale = () => useParams().locale ?? 'en'

/** Prefixes an app path with the active locale: `/search` → `/de/search`. */
export function useLocalePath() {
  const locale = useLocale()
  return (path: string) => `/${locale}${path === '/' ? '' : path}`
}

/** A router link that keeps the visitor in their language. */
export function L({ to, ...props }: Omit<LinkProps, 'to'> & { to: string }) {
  const lp = useLocalePath()
  return <Link to={lp(to)} {...props} />
}

/** Switches the whole site to another language, staying on the same page, and remembers the choice. */
export function useSwitchLocale() {
  const navigate = useNavigate()
  const { pathname, search, hash } = useLocation()
  const locale = useLocale()
  return (next: string) => {
    rememberLocale(next)
    void navigate(`/${next}${pathname.slice(locale.length + 1)}${search}${hash}`, { replace: true })
  }
}
