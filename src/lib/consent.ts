import { useSyncExternalStore } from 'react'
import * as CookieConsent from 'vanilla-cookieconsent'
import 'vanilla-cookieconsent/dist/cookieconsent.css'
import { env } from '@/env'
import i18n, { initialLocale, locales, nativeName } from './i18n'
import { syncPrefs } from './prefs'
import { applyTheme } from './theme'

/** Bump whenever `storageItems` changes: every visitor is then asked again. */
export const POLICY_VERSION = 1

export type Category = 'necessary' | 'preferences' | 'external_media' | 'analytics'
export interface StorageItem {
  /** i18n key of the purpose text: consent.item.<key> */
  key: string
  name: string
  type: 'cookie' | 'localStorage' | 'request'
  category: Category
  provider: string
  lifetime: 'months6' | 'untilSignOut' | 'persistent' | 'none'
}

/** The single source for the banner, the preferences dialog and the Cookie Policy page. */
export const storageItems: StorageItem[] = [
  { key: 'consent', name: 'cc_cookie', type: 'cookie', category: 'necessary', provider: 'Parcela', lifetime: 'months6' },
  { key: 'session', name: 'sb-*-auth-token', type: 'localStorage', category: 'necessary', provider: 'Parcela (Supabase)', lifetime: 'untilSignOut' },
  { key: 'language', name: 'parcela.lang', type: 'localStorage', category: 'necessary', provider: 'Parcela', lifetime: 'persistent' },
  { key: 'theme', name: 'parcela.theme', type: 'localStorage', category: 'preferences', provider: 'Parcela', lifetime: 'persistent' },
  { key: 'units', name: 'parcela.units', type: 'localStorage', category: 'preferences', provider: 'Parcela', lifetime: 'persistent' },
  { key: 'mapPosition', name: 'parcela.map', type: 'localStorage', category: 'preferences', provider: 'Parcela', lifetime: 'persistent' },
  { key: 'tiles', name: 'tiles.openfreemap.org', type: 'request', category: 'external_media', provider: 'OpenFreeMap', lifetime: 'none' },
  { key: 'geocoder', name: 'photon.komoot.io', type: 'request', category: 'external_media', provider: 'Komoot (Photon)', lifetime: 'none' },
  // Analytics only exists when a key was supplied; with no key the category is left out entirely.
  ...(env.plausibleDomain
    ? [{ key: 'analytics', name: 'plausible.io', type: 'request', category: 'analytics', provider: 'Plausible Insights (EU)', lifetime: 'none' } as const]
    : []),
]
export const categories = [...new Set(storageItems.map((i) => i.category))]

const base = import.meta.env.BASE_URL

async function translation(lng: string): Promise<CookieConsent.Translation> {
  await i18n.loadLanguages(lng)
  const t = i18n.getFixedT(lng)
  const buttons = { acceptAllBtn: t('consent.acceptAll'), acceptNecessaryBtn: t('consent.rejectAll') }
  return {
    consentModal: {
      title: t('consent.title'),
      description: t('consent.description'),
      ...buttons,
      showPreferencesBtn: t('consent.customise'),
      footer: `<a href="${base}${lng}/cookies">${t('footer.cookiePolicy')}</a><a href="${base}${lng}/privacy">${t('footer.privacy')}</a>`,
    },
    preferencesModal: {
      title: t('consent.prefsTitle'),
      ...buttons,
      savePreferencesBtn: t('consent.save'),
      closeIconLabel: t('common.close'),
      sections: [
        { description: t('consent.prefsIntro') },
        ...categories.map((c) => ({
          title: t(`consent.cat.${c}.title`),
          description: t(`consent.cat.${c}.text`),
          linkedCategory: c,
          cookieTable: {
            headers: { name: t('consent.col.name'), purpose: t('consent.col.purpose'), provider: t('consent.col.provider'), lifetime: t('consent.col.lifetime') },
            body: storageItems
              .filter((i) => i.category === c)
              .map((i) => ({ name: i.name, purpose: t(`consent.item.${i.key}`), provider: i.provider, lifetime: t(`consent.life.${i.lifetime}`) })),
          },
        })),
      ],
    },
  }
}

// The banner's own language menu. The router registers how to switch the whole site;
// the banner can be up before the app is, so a choice made that early waits for it.
let wanted: string | undefined
let switchSite: (locale: string) => void = (locale) => void (wanted = locale)
export function onConsentLocale(fn: (locale: string) => void) {
  switchSite = fn
  if (wanted) fn(wanted)
  wanted = undefined
}

function addLanguageMenu(modal: Element, current = i18n.language || initialLocale) {
  modal.querySelector('.cc-lang')?.remove()
  const label = document.createElement('label')
  label.className = 'cc-lang'
  const text = document.createElement('span')
  text.textContent = i18n.getFixedT(current)('common.language')
  const select = document.createElement('select')
  for (const l of locales) select.add(new Option(nativeName(l), l, false, l === current))
  select.addEventListener('change', () => switchSite(select.value))
  label.append(text, select)
  modal.querySelector('.cm__desc')?.after(label)
}

/** Keep the banner in step when the site language changes. */
let ready: Promise<void> | undefined

export async function setConsentLanguage(lng: string) {
  if (!ready) return // not started yet: initConsent() picks up the current language itself
  await ready
  // Nothing to do when the banner is in that language already: drawing it again would only delay it.
  if (!(await CookieConsent.setLanguage(lng))) return
  const modal = document.querySelector('#cc-main .cm')
  if (modal) addLanguageMenu(modal, lng)
}

function apply() {
  syncPrefs()
  applyTheme()
  // Optional scripts are added from code, and only after consent.
  if (env.plausibleDomain && CookieConsent.acceptedCategory('analytics') && !document.querySelector('script[data-domain]')) {
    const s = document.createElement('script')
    s.defer = true
    s.dataset.domain = env.plausibleDomain
    s.src = 'https://plausible.io/js/script.js'
    document.head.append(s)
  }
}

export async function initConsent() {
  ready = CookieConsent.run({
    revision: POLICY_VERSION,
    // Automated browsers get the banner too, so the tests see what a visitor sees.
    hideFromBots: false,
    // Record: categories, policy version (revision), time and language, kept 6 months in a first-party cookie.
    cookie: { name: 'cc_cookie', expiresAfterDays: 182, sameSite: 'Lax' },
    guiOptions: {
      consentModal: { layout: 'box', position: 'bottom left', equalWeightButtons: true },
      preferencesModal: { equalWeightButtons: true },
    },
    // Nothing is pre-ticked: only "necessary" is on.
    categories: Object.fromEntries(categories.map((c) => [c, c === 'necessary' ? { enabled: true, readOnly: true } : { enabled: false }])),
    language: { default: i18n.language || initialLocale, translations: Object.fromEntries(locales.map((l) => [l, () => translation(l)])) },
    onModalReady: ({ modalName, modal }) => {
      if (modalName === 'consentModal') addLanguageMenu(modal)
    },
    onConsent: apply,
    onChange: apply,
  })
  await ready
  apply()
}

const subscribe = (cb: () => void) => {
  window.addEventListener('cc:onConsent', cb)
  window.addEventListener('cc:onChange', cb)
  return () => {
    window.removeEventListener('cc:onConsent', cb)
    window.removeEventListener('cc:onChange', cb)
  }
}
/** Re-renders when the visitor changes their choice, so it takes effect without a reload. */
export const useConsent = (category: Category) => useSyncExternalStore(subscribe, () => CookieConsent.acceptedCategory(category))

export const openCookieSettings = () => CookieConsent.showPreferences()
/** "Load interactive map": the visitor accepts External media from the placeholder itself. */
export const acceptExternalMedia = () =>
  CookieConsent.acceptCategory([...CookieConsent.getUserPreferences().acceptedCategories, 'external_media'])
