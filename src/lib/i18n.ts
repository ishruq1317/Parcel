import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from '../locales/en.json'

// Adding a language means adding one file to src/locales. English is also the fallback of every other
// language, so it ships with the app; the others are fetched when chosen.
const files = import.meta.glob<{ default: Record<string, unknown> }>(['../locales/*.json', '!../locales/en.json'])
const code = (path: string) => path.slice(path.lastIndexOf('/') + 1, -5)
export const locales = ['en', ...Object.keys(files).map(code).sort()]
  .sort((a, b) => (a === 'en' ? -1 : b === 'en' ? 1 : a.localeCompare(b)))
export const LANG_KEY = 'parcela.lang'

/** A language's own name: "Deutsch", "Français". */
export function nativeName(locale: string) {
  const name = new Intl.DisplayNames([locale], { type: 'language' }).of(locale) ?? locale
  return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1)
}

export const isLocale = (v: string | null | undefined): v is string => !!v && locales.includes(v)

/** Saved choice, else browser language, else English. The URL is checked by the router before this. */
export function detectLocale() {
  const saved = localStorage.getItem(LANG_KEY)
  if (isLocale(saved)) return saved
  for (const l of navigator.languages ?? []) {
    const base = l.toLowerCase().split('-')[0]
    if (isLocale(base)) return base
  }
  return 'en'
}

/** The visitor chose a language on purpose: remember it (a "necessary" storage item). */
export const rememberLocale = (locale: string) => localStorage.setItem(LANG_KEY, locale)

const fromUrl = location.pathname.split('/')[1]
export const initialLocale = isLocale(fromUrl) ? fromUrl : detectLocale()

void i18n
  .use({
    type: 'backend' as const,
    read(lng: string, _ns: string, cb: (err: unknown, data: unknown) => void) {
      const load = files[`../locales/${lng}.json`]
      if (!load) return cb(new Error(`no locale ${lng}`), null)
      load().then(
        (m) => cb(null, m.default),
        (err) => cb(err, null),
      )
    },
  })
  .use(initReactI18next)
  .init({
    lng: initialLocale,
    fallbackLng: 'en',
    resources: { en: { translation: en } },
    partialBundledLanguages: true,
    // English is there already, so the first render can use it without waiting a turn.
    initAsync: false,
    supportedLngs: locales,
    interpolation: { escapeValue: false },
    returnObjects: true,
  })

export default i18n
