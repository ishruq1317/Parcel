import { useSyncExternalStore } from 'react'
import * as CookieConsent from 'vanilla-cookieconsent'

// Preferences (theme, units, last map position) are optional storage:
// they live in memory and are only written to localStorage after the visitor accepts "Preferences".
export const PREF_KEYS = ['parcela.theme', 'parcela.units', 'parcela.map'] as const
export type PrefKey = (typeof PREF_KEYS)[number]

const mem = new Map<PrefKey, string>()
const allowed = () => CookieConsent.acceptedCategory('preferences')

export function getPref(key: PrefKey) {
  return mem.get(key) ?? (allowed() ? localStorage.getItem(key) : null)
}
export function setPref(key: PrefKey, value: string) {
  mem.set(key, value)
  if (allowed()) localStorage.setItem(key, value)
  window.dispatchEvent(new Event('parcela:prefs'))
}
/** Called whenever consent changes: persist what is in memory, or erase what was stored. */
export function syncPrefs() {
  for (const key of PREF_KEYS) {
    const value = mem.get(key)
    if (!allowed()) localStorage.removeItem(key)
    else if (value != null) localStorage.setItem(key, value)
  }
}

const subscribe = (cb: () => void) => {
  window.addEventListener('parcela:prefs', cb)
  return () => window.removeEventListener('parcela:prefs', cb)
}
/** A preference that re-renders when it changes. */
export const usePref = (key: PrefKey) => useSyncExternalStore(subscribe, () => getPref(key))
