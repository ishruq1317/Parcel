import { Eye, EyeOff } from 'lucide-react'
import { useState, type ComponentProps, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Footer } from '@/components/layout/Footer'
import { LanguageMenu } from '@/components/layout/LanguageMenu'
import { Logo } from '@/components/Logo'
import { PlotPattern } from '@/components/PlotPattern'
import { Input } from '@/components/ui/input'
import { L } from '@/lib/locale'

/** Split screen: a brand panel and the form. On phones the brand panel becomes a short header. */
export function AuthShell({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-dvh flex-col">
      <div className="grid flex-1 lg:grid-cols-2">
        <aside className="relative flex items-center justify-between gap-4 overflow-hidden bg-forest px-6 py-4 text-sand lg:flex-col lg:items-start lg:p-12">
          <PlotPattern className="absolute inset-0 hidden size-full lg:block" />
          <L to="/" aria-label={t('nav.home')} className="relative rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-sand/60">
            <Logo />
          </L>
          <p className="relative max-w-md text-right text-sm font-semibold lg:text-left lg:text-4xl lg:leading-tight lg:font-extrabold lg:tracking-tight">
            {t('auth.promise')}
          </p>
        </aside>
        <main id="main" className="flex items-start justify-center px-6 py-8 lg:items-center">
          <div className="w-full max-w-sm">
            <div className="mb-6 flex justify-end text-sm text-muted-foreground">
              <LanguageMenu />
            </div>
            <h1 className="text-3xl">{title}</h1>
            {intro && <p className="mt-2 text-muted-foreground">{intro}</p>}
            <div className="mt-6 grid gap-4">{children}</div>
          </div>
        </main>
      </div>
      <Footer />
    </div>
  )
}

/** Password field with show/hide and a Caps Lock hint. */
export function PasswordInput(props: ComponentProps<typeof Input>) {
  const { t } = useTranslation()
  const [show, setShow] = useState(false)
  const [caps, setCaps] = useState(false)
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState('CapsLock'))
  return (
    <div>
      <div className="relative">
        <Input {...props} type={show ? 'text' : 'password'} onKeyUp={onKey} onKeyDown={onKey} className="pr-12" />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-pressed={show}
          aria-label={t(show ? 'auth.hidePassword' : 'auth.showPassword')}
          className="absolute top-0 right-0 grid size-11 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      {caps && (
        <p role="status" className="mt-1 text-xs font-medium text-clay-text">
          {t('auth.capsLock')}
        </p>
      )}
    </div>
  )
}

export function FormError({ message }: { message?: string }) {
  if (!message) return null
  return (
    <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
      {message}
    </p>
  )
}
