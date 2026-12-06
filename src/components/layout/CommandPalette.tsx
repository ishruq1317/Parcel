import { LogIn, LogOut, Moon, Search, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { useAuth } from '@/lib/auth'
import { useLocalePath } from '@/lib/locale'
import { toggleTheme } from '@/lib/theme'
import { navFor } from './nav'

/** Ctrl/⌘ K: navigation and plot search from anywhere. */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation()
  const { session, profile, signOut } = useAuth()
  const navigate = useNavigate()
  const lp = useLocalePath()
  const [query, setQuery] = useState('')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        onOpenChange(!open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onOpenChange])

  const run = (fn: () => void) => () => {
    onOpenChange(false)
    setQuery('')
    fn()
  }
  const go = (path: string) => run(() => void navigate(lp(path)))

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title={t('cmd.title')} description={t('cmd.hint')}>
      <CommandInput placeholder={t('cmd.placeholder')} value={query} onValueChange={setQuery} />
      <CommandList>
        <CommandEmpty>{t('cmd.empty')}</CommandEmpty>
        {query.trim() && (
          <CommandGroup heading={t('cmd.search')}>
            <CommandItem value={`search ${query}`} onSelect={go(`/search?q=${encodeURIComponent(query.trim())}`)}>
              <Search /> {t('cmd.searchFor', { query: query.trim() })}
            </CommandItem>
          </CommandGroup>
        )}
        <CommandGroup heading={t('cmd.navigate')}>
          {navFor(session ? profile?.role : undefined).map((l) => (
            <CommandItem key={l.to} onSelect={go(l.to)}>
              {l.icon ? <l.icon /> : <Search />} {t(l.label)}
            </CommandItem>
          ))}
          {session ? (
            <CommandItem onSelect={go('/app/account')}>
              <UserRound /> {t('nav.account')}
            </CommandItem>
          ) : (
            <CommandItem onSelect={go('/login')}>
              <LogIn /> {t('nav.signIn')}
            </CommandItem>
          )}
        </CommandGroup>
        <CommandGroup heading={t('cmd.actions')}>
          <CommandItem onSelect={run(toggleTheme)}>
            <Moon /> {t('cmd.toggleTheme')}
          </CommandItem>
          {session && (
            <CommandItem onSelect={run(() => void Promise.resolve(navigate(lp('/'), { flushSync: true })).then(signOut))}>
              <LogOut /> {t('nav.signOut')}
            </CommandItem>
          )}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}
