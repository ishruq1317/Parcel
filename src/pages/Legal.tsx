import { FileWarning } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { categories, openCookieSettings, POLICY_VERSION, storageItems } from '@/lib/consent'
import { L } from '@/lib/locale'

const docs = ['privacy', 'cookies', 'terms', 'imprint'] as const
type Doc = (typeof docs)[number]
interface Section {
  h: string
  p: string[]
}

/** Generated from the same registry as the banner, so the page and the banner always agree. */
function StorageTables() {
  const { t } = useTranslation()
  const cols = ['name', 'type', 'purpose', 'provider', 'lifetime'] as const
  return (
    <section>
      <h2 className="mt-10 text-xl">{t('legal.cookies.listTitle')}</h2>
      {categories.map((c) => (
        <div key={c} className="mt-6">
          <h3 className="text-base font-semibold">{t(`consent.cat.${c}.title`)}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{t(`consent.cat.${c}.text`)}</p>
          <div className="mt-3 overflow-x-auto rounded-lg border bg-card" tabIndex={0} role="group" aria-label={t(`consent.cat.${c}.title`)}>
            <table className="w-full min-w-[40rem] text-left text-sm" data-testid={`storage-${c}`}>
              <thead>
                <tr className="border-b text-muted-foreground">
                  {cols.map((col) => (
                    <th key={col} scope="col" className="px-3 py-2 font-medium">
                      {t(`consent.col.${col}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {storageItems
                  .filter((i) => i.category === c)
                  .map((i) => (
                    <tr key={i.name} className="border-b last:border-0">
                      <th scope="row" className="px-3 py-2 font-mono text-[13px] font-medium">
                        {i.name}
                      </th>
                      <td className="px-3 py-2">{t(`consent.type.${i.type}`)}</td>
                      <td className="px-3 py-2">{t(`consent.item.${i.key}`)}</td>
                      <td className="px-3 py-2">{i.provider}</td>
                      <td className="px-3 py-2">{t(`consent.life.${i.lifetime}`)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </section>
  )
}

export default function Legal({ doc }: { doc: Doc }) {
  const { t } = useTranslation()
  const sections = t(`legal.${doc}.sections`, { returnObjects: true }) as Section[]
  return (
    <article className="mx-auto w-full max-w-3xl px-4 py-10">
      <title>{`${t(`legal.${doc}.title`)} · Parcela`}</title>
      <nav aria-label={t('legal.nav')} className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {docs.map((d) => (
          <L
            key={d}
            to={`/${d}`}
            aria-current={d === doc ? 'page' : undefined}
            className="rounded-sm py-1 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline aria-[current=page]:font-semibold aria-[current=page]:text-foreground"
          >
            {t(`legal.${d}.title`)}
          </L>
        ))}
      </nav>
      <h1 className="mt-6 text-3xl sm:text-4xl">{t(`legal.${doc}.title`)}</h1>
      <p role="note" className="mt-5 flex gap-3 rounded-lg border border-clay/50 bg-card p-3 text-sm" data-testid="template-note">
        <FileWarning className="mt-0.5 size-4 shrink-0 text-clay-text" aria-hidden="true" />
        {t('legal.templateNote')}
      </p>
      <p className="mt-5 text-lg text-muted-foreground">{t(`legal.${doc}.intro`)}</p>
      {sections.map((s) => (
        <section key={s.h}>
          <h2 className="mt-8 text-xl">{s.h}</h2>
          {s.p.map((p) => (
            <p key={p} className="mt-2 leading-relaxed">
              {p}
            </p>
          ))}
        </section>
      ))}
      {doc === 'cookies' && (
        <>
          <Button variant="outline" className="mt-5" onClick={openCookieSettings} data-testid="change-choices">
            {t('legal.cookies.change')}
          </Button>
          <StorageTables />
          <p className="mt-8 text-sm text-muted-foreground">{t('legal.version', { version: POLICY_VERSION })}</p>
        </>
      )}
    </article>
  )
}
