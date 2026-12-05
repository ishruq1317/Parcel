import { useSyncExternalStore } from 'react'
import { getPref, setPref } from './prefs'

type Mode = 'light' | 'dark'
const media = matchMedia('(prefers-color-scheme: dark)')
const current = (): Mode => (getPref('parcela.theme') as Mode | null) ?? (media.matches ? 'dark' : 'light')

/** Follows the system until the visitor picks a theme. */
export function applyTheme() {
  const dark = current() === 'dark'
  document.documentElement.classList.toggle('dark', dark)
  document.documentElement.classList.toggle('cc--darkmode', dark)
  window.dispatchEvent(new Event('parcela:theme'))
}
media.addEventListener('change', applyTheme)
window.addEventListener('parcela:prefs', applyTheme)

export const toggleTheme = () => setPref('parcela.theme', current() === 'dark' ? 'light' : 'dark')

export function useTheme(): Mode {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener('parcela:theme', cb)
      return () => window.removeEventListener('parcela:theme', cb)
    },
    () => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'),
  )
}
