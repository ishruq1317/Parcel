import type { Polygon } from 'geojson'
import { Bookmark, List, Map as MapIcon, MapPin, PenLine, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useMemo, useState, useSyncExternalStore, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import { Field } from '@/components/Field'
import { MapGate, useMapAllowed } from '@/components/map/MapGate'
import { PlaceSearch } from '@/components/map/PlaceSearch'
import { CompareButton, FavouriteButton } from '@/components/PlotActions'
import { PlotCard } from '@/components/PlotCard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { ApiError, saveSearch, searchPlots, useAsync } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useForm } from '@/lib/form'
import { bboxOf, countFilters, DEFAULT_BBOX, LAND_USES, padBbox, parseSearch, polygonFrom, searchParams, validateBoundary, type Bbox, type Filters, type LandUse, type SearchState } from '@/lib/geo'
import { L } from '@/lib/locale'
import { EmptyState } from './Status'

const RANGES = ['price', 'area', 'ppm'] as const
const FLAGS = ['road', 'water', 'power'] as const
const amount = z
  .string()
  .trim()
  .refine((v) => v === '' || (Number.isFinite(Number(v)) && Number(v) >= 0), 'errors.number')
const schema = z
  .object({ price_min: amount, price_max: amount, area_min: amount, area_max: amount, ppm_min: amount, ppm_max: amount })
  .superRefine((v, ctx) => {
    for (const key of RANGES) {
      const [min, max] = [v[`${key}_min`], v[`${key}_max`]]
      if (min !== '' && max !== '' && Number(min) > Number(max)) ctx.addIssue({ code: 'custom', path: [`${key}_max`], message: 'errors.range' })
    }
  })

const wide = matchMedia('(min-width: 1024px)')
const useWide = () =>
  useSyncExternalStore(
    (cb) => {
      wide.addEventListener('change', cb)
      return () => wide.removeEventListener('change', cb)
    },
    () => wide.matches,
  )

function FiltersForm({ filters, onApply }: { filters: Filters; onApply: (filters: Filters) => void }) {
  const { t } = useTranslation()
  const text = (value: number | undefined) => (value === undefined ? '' : String(value))
  const form = useForm(schema, {
    price_min: text(filters.price_min),
    price_max: text(filters.price_max),
    area_min: text(filters.area_min),
    area_max: text(filters.area_max),
    ppm_min: text(filters.ppm_min),
    ppm_max: text(filters.ppm_max),
  })
  const [uses, setUses] = useState<LandUse[]>(filters.land_use ?? [])
  const [flags, setFlags] = useState({ road: Boolean(filters.road), water: Boolean(filters.water), power: Boolean(filters.power) })

  function submit(e: FormEvent) {
    e.preventDefault()
    const values = form.validate()
    if (!values) return
    const next: Filters = {}
    for (const key of ['price_min', 'price_max', 'area_min', 'area_max', 'ppm_min', 'ppm_max'] as const) if (values[key] !== '') next[key] = Number(values[key])
    if (uses.length) next.land_use = uses
    for (const key of FLAGS) if (flags[key]) next[key] = true
    onApply(next)
  }

  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col" data-testid="filters-form">
      <div className="grid flex-1 content-start gap-5 overflow-y-auto px-4 pb-4">
        {RANGES.map((key) => (
          <fieldset key={key}>
            <legend className="mb-1.5 text-sm font-semibold">{t(`search.${key}`)}</legend>
            <div className="grid grid-cols-2 gap-2">
              <Field label={t('common.from')} error={form.errors[`${key}_min`]}>
                {(c) => <Input {...c} {...form.field(`${key}_min`)} inputMode="decimal" data-testid={`${key}-min`} />}
              </Field>
              <Field label={t('common.to')} error={form.errors[`${key}_max`]}>
                {(c) => <Input {...c} {...form.field(`${key}_max`)} inputMode="decimal" data-testid={`${key}-max`} />}
              </Field>
            </div>
            {key === 'area' && <p className="mt-1.5 text-xs text-muted-foreground">{t('search.areaHint')}</p>}
          </fieldset>
        ))}
        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold">{t('landUse.label')}</legend>
          <div className="grid grid-cols-2 gap-2">
            {LAND_USES.map((use) => (
              <Label key={use} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-input bg-card px-3 py-2 font-normal has-data-[state=checked]:border-primary has-data-[state=checked]:bg-secondary">
                <Checkbox checked={uses.includes(use)} onCheckedChange={(on) => setUses((list) => (on === true ? [...list, use] : list.filter((u) => u !== use)))} />
                {t(`landUse.${use}`)}
              </Label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-1">
          {FLAGS.map((key) => (
            <Label key={key} className="flex min-h-11 cursor-pointer items-center justify-between gap-3 font-normal">
              {t(`search.${key}`)}
              <Switch checked={flags[key]} onCheckedChange={(on) => setFlags((f) => ({ ...f, [key]: on }))} data-testid={`flag-${key}`} />
            </Label>
          ))}
        </div>
      </div>
      <SheetFooter className="flex-row border-t">
        <Button type="button" variant="outline" className="flex-1" onClick={() => onApply({})}>
          {t('common.reset')}
        </Button>
        <Button type="submit" variant="cta" className="flex-1" data-testid="apply-filters">
          {t('search.show')}
        </Button>
      </SheetFooter>
    </form>
  )
}

/** Names the current search and keeps it. Mount it only while it is open. */
function SaveSearchDialog({ state, onClose }: { state: SearchState; onClose: () => void }) {
  const { t } = useTranslation()
  const [name, setName] = useState(state.q ?? '')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('errors.db.name_required')
    setBusy(true)
    try {
      const [w, s, east, n] = state.bbox
      await saveSearch(name.trim(), searchParams(state).toString(), state.shape ?? polygonFrom([[w, s], [east, s], [east, n], [w, n]]), state.filters)
      toast.success(t('buyer.searchSavedToast'))
      onClose()
    } catch (err) {
      setError(err instanceof ApiError ? err.key : 'errors.generic')
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('buyer.saveSearch')}</DialogTitle>
          <DialogDescription>{t('buyer.saveSearchText')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void submit(e)} noValidate className="grid gap-4">
          <Field label={t('buyer.searchName')} error={error}>
            {(c) => <Input {...c} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required data-testid="search-name" />}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="cta" disabled={busy} data-testid="confirm-save-search">
              {t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export default function Search() {
  const { t } = useTranslation()
  const { session, profile } = useAuth()
  const { pathname, search } = useLocation()
  const [saving, setSaving] = useState(false)
  const [params, setParams] = useSearchParams()
  const key = params.toString()
  // The URL is the state: the area searched, every filter and a drawn area can be shared or reloaded.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const state = useMemo(() => parseSearch(params), [key])
  // Set when a saved search is opened: plots published after that moment are marked as new.
  const since = Date.parse(params.get('since') ?? '')
  const zoom = Math.log2(720 / (state.bbox[2] - state.bbox[0]))
  const { data, error, loading, reload } = useAsync(() => searchPlots(state.bbox, zoom, state.filters, state.shape), [key])

  const isWide = useWide()
  const mapAllowed = useMapAllowed()
  const [view, setView] = useState<'list' | 'map'>('list')
  const [filtersOpen, setFiltersOpen] = useState(false)
  /** Where the visitor has moved the map to, until they search there. */
  const [moved, setMoved] = useState<Bbox | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [fly, setFly] = useState<{ lng: number; lat: number; key: number } | null>(null)
  const [drawing, setDrawing] = useState(false)
  const [draft, setDraft] = useState<Polygon | null>(null)

  const update = (patch: Partial<SearchState>) => {
    setMoved(null)
    setParams(searchParams({ ...state, ...patch }))
  }
  const active = countFilters(state.filters)
  // A search area may be any size; it only has to be a shape whose sides do not cross.
  const draftCheck = draft ? validateBoundary(draft, false) : null
  const plots = data?.features ?? []
  const preview = plots.find((f) => f.properties.id === selected)

  // A plot picked on the map is brought into view in the list.
  useEffect(() => {
    if (selected) document.querySelector(`[data-plot="${selected}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selected])

  const count = data ? t('search.count', { count: data.total }) : t('common.loading')
  return (
    <div className="flex flex-1 flex-col lg:flex-row">
      <title>{`${t('search.title')} · Parcela`}</title>
      <section className={`w-full shrink-0 lg:block lg:w-[30rem] xl:w-[34rem] ${view === 'map' ? 'hidden' : ''}`} aria-labelledby="results-title">
        <div className="sticky top-16 z-20 grid gap-2 border-b bg-background/95 px-4 py-3 backdrop-blur">
          <div className="flex gap-2">
            {mapAllowed && <PlaceSearch initial={state.q} onPick={(place) => update({ bbox: place.bbox, q: place.name, shape: undefined })} />}
            <Button variant="outline" onClick={() => setFiltersOpen(true)} className={mapAllowed ? '' : 'flex-1'} data-testid="open-filters">
              <SlidersHorizontal /> {t('search.filters')}
              {active > 0 && (
                <span className="num grid size-5 place-items-center rounded-full bg-primary text-xs text-primary-foreground" aria-label={t('search.filtersActive', { count: active })}>
                  {active}
                </span>
              )}
            </Button>
          </div>
          <div className="flex items-center justify-between gap-2">
            <h1 id="results-title" className="text-base font-semibold" aria-live="polite" data-testid="result-count">
              {count}
              {state.shape && <span className="font-normal text-muted-foreground"> {t('search.inArea')}</span>}
            </h1>
            <div className="flex items-center gap-3">
              {active > 0 && (
                <Button variant="link" size="sm" className="h-auto p-0" onClick={() => update({ filters: {} })}>
                  {t('search.clearFilters')}
                </Button>
              )}
              {!session ? (
                <Button asChild variant="link" size="sm" className="h-auto p-0">
                  <L to={`/login?next=${encodeURIComponent(pathname + search)}`}>
                    <Bookmark /> {t('buyer.saveSearch')}
                  </L>
                </Button>
              ) : (
                profile?.role === 'buyer' && (
                  <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setSaving(true)} data-testid="save-search">
                    <Bookmark /> {t('buyer.saveSearch')}
                  </Button>
                )
              )}
            </div>
          </div>
          {data && data.total > plots.length && <p className="text-xs text-muted-foreground">{t('search.capped', { shown: plots.length, total: data.total })}</p>}
        </div>

        <div className="grid gap-3 p-4 pb-20 lg:pb-4" data-testid="results">
          {loading && !data && Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-32 w-full rounded-xl" />)}
          {error && (
            <EmptyState title={t('search.errorTitle')} text={t(error.key)}>
              <Button onClick={reload}>{t('common.retry')}</Button>
            </EmptyState>
          )}
          {data && !plots.length && (
            <EmptyState title={t('search.emptyTitle')} text={t('search.emptyText')}>
              {active > 0 && <Button onClick={() => update({ filters: {} })}>{t('search.clearFilters')}</Button>}
              <Button variant="outline" onClick={() => update({ bbox: DEFAULT_BBOX, shape: undefined, filters: {}, q: undefined })}>
                {t('search.emptyReset')}
              </Button>
            </EmptyState>
          )}
          {plots.map((f) => (
            <PlotCard
              key={f.properties.id}
              row
              plot={f.properties}
              shape={f.geometry}
              active={hover === f.properties.id || selected === f.properties.id}
              onMouseEnter={() => setHover(f.properties.id)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(f.properties.id)}
              onBlur={() => setHover(null)}
              // Clicking a card flies the map to its plot; the title opens the plot page.
              onActivate={() => {
                setSelected(f.properties.id)
                setFly({ lng: f.properties.lng, lat: f.properties.lat, key: Date.now() })
              }}
              footer={
                f.properties.published_at &&
                Date.parse(f.properties.published_at) > since && (
                  <Badge className="self-start bg-primary text-primary-foreground" data-testid="new-badge">
                    {t('buyer.new')}
                  </Badge>
                )
              }
              actions={
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSelected(f.properties.id)
                      setFly({ lng: f.properties.lng, lat: f.properties.lat, key: Date.now() })
                      setView('map')
                    }}
                  >
                    <MapPin /> {t('search.showOnMap')}
                  </Button>
                  <FavouriteButton id={f.properties.id} compact />
                  <CompareButton id={f.properties.id} compact />
                </>
              }
            />
          ))}
        </div>
      </section>

      {(isWide || view === 'map') && (
        <div className="relative h-[calc(100dvh-4rem)] min-h-80 flex-1 lg:sticky lg:top-16">
          <MapGate
            // Positioned, not sized: in the phone layout the wrapper gets its height from flex, which a percentage cannot read.
            className="absolute inset-0"
            label={t('search.mapLabel')}
            bbox={state.bbox}
            plots={data}
            shape={state.shape}
            highlightId={hover ?? selected}
            onHover={setHover}
            onSelect={setSelected}
            onMove={(bbox, byUser) => byUser && setMoved(bbox)}
            flyTo={fly}
            draw={drawing ? { kind: 'polygon', onChange: (s) => setDraft(s.finished && s.geometry?.type === 'Polygon' ? s.geometry : null) } : null}
          />
          {mapAllowed && (
            <div className="pointer-events-none absolute inset-x-0 top-3 z-10 flex flex-col items-center gap-2 px-14">
              {drawing ? (
                <div className="pointer-events-auto flex max-w-lg flex-wrap items-center justify-center gap-2 rounded-xl border bg-card p-2 pl-3 text-sm shadow-soft">
                  <p className={`flex-1 basis-56 ${draftCheck && !draftCheck.ok ? 'font-medium text-destructive' : ''}`} role="status">
                    {draftCheck && !draftCheck.ok ? t(draftCheck.error) : t('search.drawHint')}
                  </p>
                  <Button
                    size="sm"
                    variant="cta"
                    disabled={!draftCheck?.ok}
                    onClick={() => {
                      setDrawing(false)
                      if (draft) update({ shape: draft, bbox: padBbox(bboxOf(draft)) })
                    }}
                    data-testid="use-area"
                  >
                    {t('search.drawUse')}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setDrawing(false)}>
                    {t('common.cancel')}
                  </Button>
                </div>
              ) : (
                <div className="pointer-events-auto flex flex-wrap justify-center gap-2">
                  {moved && !state.shape && (
                    <Button variant="cta" className="shadow-soft" onClick={() => update({ bbox: moved })} data-testid="search-this-area">
                      {t('search.thisArea')}
                    </Button>
                  )}
                  {state.shape ? (
                    <Button variant="secondary" className="shadow-soft" onClick={() => update({ shape: undefined })} data-testid="clear-area">
                      <X /> {t('search.drawClear')}
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      className="shadow-soft"
                      onClick={() => {
                        setDraft(null)
                        setDrawing(true)
                      }}
                      data-testid="draw-area"
                    >
                      <PenLine /> {t('search.draw')}
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
          {preview && !drawing && (
            <div className="absolute inset-x-3 bottom-10 z-10 mx-auto max-w-md lg:hidden">
              <PlotCard row plot={preview.properties} shape={preview.geometry} />
              <Button variant="secondary" size="icon-sm" className="absolute -top-3 -right-2 z-20 rounded-full shadow-soft" onClick={() => setSelected(null)} aria-label={t('search.closePreview')}>
                <X />
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Phones show the list or the map; this switches between them. Sticky, so it never covers the footer; higher over the map, to keep its attribution readable. */}
      <div className={`pointer-events-none sticky bottom-4 z-30 flex h-0 justify-center *:pointer-events-auto lg:hidden ${view === 'map' ? '*:-translate-y-[calc(100%+2rem)]' : '*:-translate-y-full'}`}>
        <Button className="rounded-full shadow-lg" onClick={() => setView(view === 'list' ? 'map' : 'list')} data-testid="toggle-view">
          {view === 'list' ? <MapIcon /> : <List />} {t(view === 'list' ? 'search.map' : 'search.list')}
        </Button>
      </div>

      {saving && <SaveSearchDialog state={state} onClose={() => setSaving(false)} />}
      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <SheetContent side="left" className="w-full gap-0 sm:max-w-md">
          <SheetHeader>
            <SheetTitle>{t('search.filters')}</SheetTitle>
            <SheetDescription>{count}</SheetDescription>
          </SheetHeader>
          <FiltersForm
            filters={state.filters}
            onApply={(filters) => {
              setFiltersOpen(false)
              update({ filters })
            }}
          />
        </SheetContent>
      </Sheet>
    </div>
  )
}
