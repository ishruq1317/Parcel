import { LogOut, Menu, Moon, Search, Sun, UserRound } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { NavLink, useNavigate } from 'react-router'
import { Logo } from '@/components/Logo'
import { CompareLink } from '@/components/PlotActions'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { useAuth } from '@/lib/auth'
import { L, useLocalePath } from '@/lib/locale'
import { toggleTheme, useTheme } from '@/lib/theme'
import { navFor } from './nav'

export function ThemeToggle() {
  const { t } = useTranslation()
  const dark = useTheme() === 'dark'
  return (
    <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label={t(dark ? 'common.lightTheme' : 'common.darkTheme')} data-testid="theme-toggle">
      {dark ? <Sun /> : <Moon />}
    </Button>
  )
}

export function Header({ onOpenPalette }: { onOpenPalette: () => void }) {
  const { t } = useTranslation()
  const { session, profile, signOut } = useAuth()
  const lp = useLocalePath()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const links = navFor(session ? profile?.role : undefined)
  const item = ({ isActive }: { isActive: boolean }) =>
    `rounded-lg px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 ${
      isActive ? 'bg-secondary text-secondary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
    }`

  async function leave() {
    // Leave the protected page first (flushSync: really gone, not on its way), or its guard would send the visitor to the login page.
    await navigate(lp('/'), { flushSync: true })
    await signOut()
  }

  return (
    <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground">
        {t('common.skip')}
      </a>
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-4">
        <L to={session ? '/app' : '/'} aria-label={t('nav.home')} className="rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <Logo />
        </L>
        <nav aria-label={t('nav.main')} className="ml-4 hidden gap-1 lg:flex">
          {links.map((l) => (
            <NavLink key={l.to} to={lp(l.to)} end={l.to === '/app'} className={item}>
              {t(l.label)}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="outline" onClick={onOpenPalette} className="hidden text-muted-foreground xl:inline-flex" data-testid="open-palette">
            <Search /> {t('cmd.open')}
            <kbd className="ml-2 rounded border bg-muted px-1.5 text-[11px] font-semibold">{t('cmd.key')}</kbd>
          </Button>
          <CompareLink />
          <ThemeToggle />
          {session ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={t('nav.account')} data-testid="account-menu">
                  <UserRound />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-52">
                <DropdownMenuLabel className="truncate">
                  {profile?.display_name || t('nav.account')}
                  {profile && <span className="block text-xs font-normal text-muted-foreground">{t(`role.${profile.role}`)}{profile.is_demo ? ` · ${t('common.demo')}` : ''}</span>}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <L to="/app/account">
                    <UserRound /> {t('nav.account')}
                  </L>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void leave()} data-testid="sign-out">
                  <LogOut /> {t('nav.signOut')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <>
              <Button asChild variant="ghost" className="hidden sm:inline-flex">
                <L to="/login">{t('nav.signIn')}</L>
              </Button>
              <Button asChild variant="cta" className="hidden sm:inline-flex">
                <L to="/signup">{t('nav.signUp')}</L>
              </Button>
            </>
          )}
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label={t('nav.menu')}>
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-72">
              <SheetHeader>
                <SheetTitle>{t('nav.menu')}</SheetTitle>
              </SheetHeader>
              <nav aria-label={t('nav.main')} className="grid gap-1 px-4" onClick={() => setOpen(false)}>
                {links.map((l) => (
                  <NavLink key={l.to} to={lp(l.to)} end={l.to === '/app'} className={item}>
                    {t(l.label)}
                  </NavLink>
                ))}
                {!session && (
                  <>
                    <NavLink to={lp('/login')} className={item}>
                      {t('nav.signIn')}
                    </NavLink>
                    <NavLink to={lp('/signup')} className={item}>
                      {t('nav.signUp')}
                    </NavLink>
                  </>
                )}
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  )
}
