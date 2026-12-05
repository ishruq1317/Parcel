import length from '@turf/length'
import type { Polygon } from 'geojson'
import { Check, CircleAlert, ExternalLink, FileText, FileUp, ImagePlus, LoaderCircle, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { Field } from '@/components/Field'
import { MapGate } from '@/components/map/MapGate'
import { PlaceSearch } from '@/components/map/PlaceSearch'
import { PlotShape, useUnits } from '@/components/PlotCard'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import {
  addDocument,
  addPhoto,
  ApiError,
  getPlot,
  listDocuments,
  openDocument,
  photoUrl,
  removeDocument,
  removePhoto,
  saveListing,
  submitListing,
  useAsync,
  type Access,
  type ListingPatch,
  type Photo,
  type Plot,
} from '@/lib/api'
import { boundaryFromFile, MAX_BOUNDARY_FILE_BYTES, tidyPolygon } from '@/lib/boundary-file'
import { bboxOf, DEFAULT_BBOX, formatAcres, formatDistance, formatHectares, formatM2, formatPrice, formatPricePerM2, LAND_USES, padBbox, pricePerM2, validateBoundary, type Bbox, type LandUse } from '@/lib/geo'
import { DOCUMENT_TYPES, documentError, MAX_PHOTOS, PHOTO_TYPES, prepareImage } from '@/lib/image'
import { L, useLocale, useLocalePath } from '@/lib/locale'
import { EmptyState } from '../Status'

const STEPS = ['boundary', 'details', 'media', 'review'] as const
const ACCESS: Access[] = ['paved', 'track', 'none']
const choice = 'flex min-h-11 cursor-pointer items-start gap-2.5 rounded-lg border border-input bg-card px-3 py-2.5 font-normal has-data-[state=checked]:border-primary has-data-[state=checked]:bg-secondary'

interface Draft {
  boundary: Polygon | null
  visibility: 'exact' | 'approximate'
  title: string
  price: string
  place: string
  description: string
  land_use: LandUse | null
  access: Access
  water: boolean
  power: boolean
}
type Change = (patch: Partial<Draft>, send?: ListingPatch) => void

const validPrice = (text: string) => {
  const n = Number(text.replace(',', '.'))
  return text.trim() !== '' && Number.isFinite(n) && n > 0 && n <= 1e9 ? Math.round(n * 100) / 100 : null
}
/** What still stands between this draft and the review queue, with the step that fixes it. */
function missing(d: Draft): { step: number; key: string }[] {
  const check = validateBoundary(d.boundary)
  return [
    !check.ok && { step: 0, key: check.error },
    d.title.trim().length < 5 && { step: 1, key: 'errors.listingTitle' },
    !d.land_use && { step: 1, key: 'errors.listingLandUse' },
    validPrice(d.price) === null && { step: 1, key: 'errors.listingPrice' },
  ].filter((m) => m !== false)
}

// ── Step 1: the boundary ──────────────────────────────────────────────────────

function BoundaryStep({ draft, change }: { draft: Draft; change: Change }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const units = useUnits()
  const { boundary } = draft
  const [view, setView] = useState<Bbox>(() => (boundary ? padBbox(bboxOf(boundary), 0.6) : DEFAULT_BBOX))
  // What the drawing tools start from. An uploaded file replaces it.
  const [initial, setInitial] = useState(boundary)
  const [resetKey, setResetKey] = useState(0)
  const [fileError, setFileError] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const check = validateBoundary(boundary)
  const perimeter = boundary ? length({ type: 'Feature', geometry: boundary, properties: {} }, { units: 'meters' }) : null

  const setBoundary = (next: Polygon | null) => {
    if (JSON.stringify(next) === JSON.stringify(boundary)) return
    // A shape the database would refuse is kept on screen with its message, but not sent.
    change({ boundary: next }, !next || validateBoundary(next).ok ? { boundary: next } : {})
  }

  async function upload(chosen: File | undefined) {
    setFileError(null)
    if (!chosen) return
    if (chosen.size > MAX_BOUNDARY_FILE_BYTES) return setFileError('errors.boundaryFileSize')
    const polygon = await boundaryFromFile(chosen.name, await chosen.text())
    if (!polygon) return setFileError('errors.boundaryFile')
    const result = validateBoundary(polygon)
    if (!result.ok) return setFileError(result.error)
    setBoundary(polygon)
    setInitial(polygon)
    setResetKey((k) => k + 1)
    setView(padBbox(bboxOf(polygon), 0.6))
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="grid gap-3">
        <div className="flex flex-wrap gap-2">
          <PlaceSearch onPick={(place) => setView(place.bbox)} />
          <input ref={file} type="file" hidden tabIndex={-1} accept=".geojson,.json,.kml,application/geo+json,application/vnd.google-earth.kml+xml" data-testid="boundary-file" onChange={(e) => void upload(e.target.files?.[0]).then(() => (e.target.value = ''))} />
          <Button type="button" variant="outline" onClick={() => file.current?.click()}>
            <FileUp /> {t('wizard.upload')}
          </Button>
        </div>
        {fileError && (
          <p role="alert" className="text-sm font-medium text-destructive" data-testid="boundary-file-error">
            {t(fileError)}
          </p>
        )}
        <MapGate
          className="h-[min(62vh,34rem)] min-h-80 rounded-xl border"
          label={t('wizard.mapLabel')}
          bbox={view}
          draw={{
            kind: 'polygon',
            initial,
            resetKey,
            onChange: (s) => {
              if (!s.geometry) setBoundary(null)
              else if (s.finished && s.geometry.type === 'Polygon') setBoundary(tidyPolygon(s.geometry))
            },
          }}
        />
        <p className="text-sm text-muted-foreground">{t('wizard.drawHint')}</p>
      </div>

      <div className="grid content-start gap-5">
        <section aria-labelledby="figures-title" className="rounded-xl border bg-card p-4">
          <h2 id="figures-title" className="text-base font-semibold">
            {t('wizard.figures')}
          </h2>
          {check.ok ? (
            <dl className="num mt-2 grid grid-cols-2 gap-3 text-sm" aria-live="polite">
              <div data-testid="live-area" data-m2={check.area.toFixed(1)}>
                <dt className="text-xs text-muted-foreground">{t('plot.area')}</dt>
                <dd className="text-lg font-bold">{formatM2(check.area, locale)}</dd>
                <dd className="text-muted-foreground">{units === 'imperial' ? formatAcres(check.area, locale) : formatHectares(check.area, locale)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{t('plot.perimeter')}</dt>
                <dd className="text-lg font-bold">{formatDistance(perimeter ?? 0, locale)}</dd>
              </div>
            </dl>
          ) : (
            <p role={boundary ? 'alert' : undefined} className={`mt-2 text-sm ${boundary ? 'font-medium text-destructive' : 'text-muted-foreground'}`} data-testid="boundary-message">
              {t(check.error)}
            </p>
          )}
          <p className="mt-3 text-xs text-muted-foreground">{t('wizard.figuresNote')}</p>
        </section>

        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold">{t('wizard.visibility')}</legend>
          <RadioGroup value={draft.visibility} onValueChange={(v) => change({ visibility: v as Draft['visibility'] }, { location_visibility: v as Draft['visibility'] })} className="grid gap-2">
            {(['exact', 'approximate'] as const).map((v) => (
              <Label key={v} className={choice}>
                <RadioGroupItem value={v} className="mt-0.5" data-testid={`visibility-${v}`} />
                <span>
                  <span className="block font-medium">{t(`wizard.${v}`)}</span>
                  <span className="block text-sm text-muted-foreground">{t(`wizard.${v}Hint`)}</span>
                </span>
              </Label>
            ))}
          </RadioGroup>
        </fieldset>
      </div>
    </div>
  )
}

// ── Step 2: the details ───────────────────────────────────────────────────────

function DetailsStep({ draft, change, showErrors }: { draft: Draft; change: Change; showErrors: boolean }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const touch = (name: string) => () => setTouched((x) => ({ ...x, [name]: true }))
  const shown = (name: string, bad: boolean, key: string) => (bad && (showErrors || touched[name]) ? key : undefined)
  const price = validPrice(draft.price)
  const check = validateBoundary(draft.boundary)
  const ppm = price !== null && check.ok ? pricePerM2(price, check.area) : null

  return (
    <div className="grid max-w-2xl gap-5">
      <Field label={t('wizard.title')} hint={t('wizard.titleHint')} error={shown('title', draft.title.trim().length < 5, 'errors.listingTitle')}>
        {(c) => <Input {...c} value={draft.title} maxLength={120} onChange={(e) => change({ title: e.target.value }, { title: e.target.value })} onBlur={touch('title')} data-testid="listing-title" />}
      </Field>

      <fieldset>
        <legend className="mb-1.5 text-sm font-semibold">{t('landUse.label')}</legend>
        <RadioGroup value={draft.land_use ?? ''} onValueChange={(v) => change({ land_use: v as LandUse }, { land_use: v as LandUse })} className="grid grid-cols-2 gap-2">
          {LAND_USES.map((use) => (
            <Label key={use} className={choice}>
              <RadioGroupItem value={use} className="mt-0.5" data-testid={`land-use-${use}`} />
              {t(`landUse.${use}`)}
            </Label>
          ))}
        </RadioGroup>
        {showErrors && !draft.land_use && (
          <p role="alert" className="mt-1.5 text-sm font-medium text-destructive">
            {t('errors.listingLandUse')}
          </p>
        )}
      </fieldset>

      <Field label={t('wizard.price')} hint={ppm !== null ? t('wizard.ppm', { ppm: formatPricePerM2(ppm, locale) }) : t('wizard.priceHint')} error={shown('price', price === null, 'errors.listingPrice')}>
        {(c) => (
          <Input
            {...c}
            value={draft.price}
            inputMode="decimal"
            onChange={(e) => {
              const next = validPrice(e.target.value)
              change({ price: e.target.value }, next !== null ? { price: next } : {})
            }}
            onBlur={touch('price')}
            data-testid="listing-price"
          />
        )}
      </Field>

      <Field label={t('wizard.place')} hint={t('wizard.placeHint')}>
        {(c) => <Input {...c} value={draft.place} maxLength={80} onChange={(e) => change({ place: e.target.value }, { place: e.target.value })} data-testid="listing-place" />}
      </Field>

      <fieldset>
        <legend className="mb-1.5 text-sm font-semibold">{t('plot.access.label')}</legend>
        <RadioGroup value={draft.access} onValueChange={(v) => change({ access: v as Access }, { access: v as Access })} className="grid gap-2 sm:grid-cols-3">
          {ACCESS.map((a) => (
            <Label key={a} className={choice}>
              <RadioGroupItem value={a} className="mt-0.5" data-testid={`access-${a}`} />
              {t(`plot.access.${a}`)}
            </Label>
          ))}
        </RadioGroup>
      </fieldset>

      <div className="grid gap-1">
        {(['water', 'power'] as const).map((key) => (
          <Label key={key} className="flex min-h-11 cursor-pointer items-center justify-between gap-3 font-normal">
            {t(`plot.${key}`)}
            <Switch checked={draft[key]} onCheckedChange={(on) => change({ [key]: on }, { [key]: on })} data-testid={`listing-${key}`} />
          </Label>
        ))}
      </div>

      <Field label={t('plot.description')} hint={t('wizard.descriptionHint')}>
        {(c) => <Textarea {...c} value={draft.description} maxLength={5000} rows={6} onChange={(e) => change({ description: e.target.value }, { description: e.target.value })} data-testid="listing-description" />}
      </Field>
    </div>
  )
}

// ── Step 3: photos and the ownership document ─────────────────────────────────

function MediaStep({ id, photos, setPhotos }: { id: string; photos: Photo[]; setPhotos: (next: Photo[]) => void }) {
  const { t } = useTranslation()
  const documents = useAsync(() => listDocuments(id), [id])
  const [busy, setBusy] = useState(false)
  const [problems, setProblems] = useState<string[]>([])
  const photoInput = useRef<HTMLInputElement>(null)
  const documentInput = useRef<HTMLInputElement>(null)
  const say = (file: File, key: string) => setProblems((list) => [...list, `${file.name}: ${t(key)}`])
  const keyOf = (error: unknown) => (error instanceof ApiError ? error.key : error instanceof Error && error.message.startsWith('errors.') ? error.message : 'errors.generic')

  async function addPhotos(files: File[]) {
    setProblems([])
    setBusy(true)
    let list = photos
    for (const file of files) {
      if (list.length >= MAX_PHOTOS) {
        say(file, 'errors.photoCount')
        continue
      }
      try {
        const saved = await addPhoto(id, await prepareImage(file), list.length)
        list = [...list, saved]
        setPhotos(list)
      } catch (error) {
        say(file, keyOf(error))
      }
    }
    setBusy(false)
  }

  async function addDocuments(files: File[]) {
    setProblems([])
    setBusy(true)
    for (const file of files) {
      const problem = documentError(file)
      if (problem) say(file, problem)
      else await addDocument(id, file).catch((error: unknown) => say(file, keyOf(error)))
    }
    documents.reload()
    setBusy(false)
  }

  return (
    <div className="grid max-w-3xl gap-8">
      <section aria-labelledby="photos-title">
        <h2 id="photos-title" className="text-lg">
          {t('wizard.photos')}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{t('wizard.photosHint', { max: MAX_PHOTOS })}</p>
        <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="photo-list">
          {photos.map((photo, i) => (
            <li key={photo.id} className="relative overflow-hidden rounded-lg border">
              <img src={photoUrl(photo.path)} alt={t('plot.photoAlt', { n: i + 1, total: photos.length })} className="aspect-[4/3] w-full object-cover" />
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                className="absolute top-1 right-1 shadow-soft"
                aria-label={t('wizard.removePhoto', { n: i + 1 })}
                onClick={() =>
                  void removePhoto(photo).then(
                    () => setPhotos(photos.filter((p) => p.id !== photo.id)),
                    () => toast.error(t('common.failed')),
                  )
                }
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
        <input ref={photoInput} type="file" hidden tabIndex={-1} multiple accept={PHOTO_TYPES.join(',')} data-testid="photo-file" onChange={(e) => void addPhotos([...(e.target.files ?? [])]).then(() => (e.target.value = ''))} />
        <Button type="button" variant="outline" className="mt-3" disabled={busy || photos.length >= MAX_PHOTOS} onClick={() => photoInput.current?.click()}>
          {busy ? <LoaderCircle className="animate-spin" /> : <ImagePlus />} {t('wizard.addPhotos')}
        </Button>
      </section>

      <section aria-labelledby="documents-title">
        <h2 id="documents-title" className="text-lg">
          {t('wizard.document')}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{t('wizard.documentHint')}</p>
        <ul className="mt-3 grid gap-2" data-testid="document-list">
          {documents.data?.map((doc) => (
            <li key={doc.id} className="flex items-center gap-2 rounded-lg border bg-card p-2 pl-3 text-sm">
              <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{doc.name}</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => void openDocument(doc.path).catch(() => toast.error(t('common.failed')))}>
                <ExternalLink /> {t('wizard.openDocument')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t('wizard.removeDocument', { name: doc.name })}
                onClick={() => void removeDocument(doc).then(documents.reload, () => toast.error(t('common.failed')))}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
        <input ref={documentInput} type="file" hidden tabIndex={-1} accept={DOCUMENT_TYPES.join(',')} data-testid="document-file" onChange={(e) => void addDocuments([...(e.target.files ?? [])]).then(() => (e.target.value = ''))} />
        <Button type="button" variant="outline" className="mt-3" disabled={busy} onClick={() => documentInput.current?.click()}>
          <FileUp /> {t('wizard.addDocument')}
        </Button>
      </section>

      {problems.length > 0 && (
        <ul role="alert" className="grid gap-1 text-sm font-medium text-destructive" data-testid="upload-problems">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ── Step 4: review and submit ─────────────────────────────────────────────────

function ReviewStep({ draft, photos, goTo }: { draft: Draft; photos: Photo[]; goTo: (step: number) => void }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const check = validateBoundary(draft.boundary)
  const price = validPrice(draft.price)
  const gaps = missing(draft)
  const rows: [string, ReactNode][] = [
    [t('plot.area'), check.ok ? `${formatM2(check.area, locale)} · ${formatHectares(check.area, locale)}` : '–'],
    [t('plot.price'), price !== null ? formatPrice(price, locale) : '–'],
    [t('plot.ppm'), price !== null && check.ok ? formatPricePerM2(pricePerM2(price, check.area) ?? 0, locale) : '–'],
    [t('landUse.label'), draft.land_use ? t(`landUse.${draft.land_use}`) : '–'],
    [t('plot.location'), [draft.place.trim(), t(`wizard.${draft.visibility}`)].filter(Boolean).join(' · ')],
    [t('plot.access.label'), t(`plot.access.${draft.access}`)],
    [t('plot.utilities'), `${t(draft.water ? 'plot.water' : 'plot.noWater')} · ${t(draft.power ? 'plot.power' : 'plot.noPower')}`],
    [t('wizard.photos'), String(photos.length)],
  ]
  return (
    <div className="grid max-w-3xl gap-5">
      {gaps.length > 0 ? (
        <section aria-labelledby="gaps-title" className="rounded-xl border border-destructive/40 bg-card p-4" data-testid="gaps">
          <h2 id="gaps-title" className="flex items-center gap-2 text-base font-semibold">
            <CircleAlert className="size-4 text-destructive" aria-hidden="true" /> {t('wizard.gaps')}
          </h2>
          <ul className="mt-2 grid gap-1.5 text-sm">
            {gaps.map((gap) => (
              <li key={gap.key} className="flex flex-wrap items-center justify-between gap-2">
                {t(gap.key)}
                <Button type="button" variant="outline" size="sm" onClick={() => goTo(gap.step)}>
                  {t('wizard.fix')}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="flex items-center gap-2 rounded-xl border bg-card p-4 text-sm" data-testid="ready">
          <Check className="size-4 text-moss" aria-hidden="true" /> {t('wizard.ready')}
        </p>
      )}
      <div className="grid gap-4 rounded-xl border bg-card p-4 sm:grid-cols-[14rem_minmax(0,1fr)]">
        <PlotShape polygon={draft.boundary} landUse={draft.land_use} approximate={draft.visibility === 'approximate'} className="aspect-[16/10] w-full rounded-lg border" />
        <div>
          <h2 className="text-xl">{draft.title.trim() || t('listings.untitled')}</h2>
          <dl className="num mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {rows.map(([term, value]) => (
              <div key={term}>
                <dt className="text-xs text-muted-foreground">{term}</dt>
                <dd className="font-medium">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      {draft.description.trim() && <p className="text-sm whitespace-pre-line text-muted-foreground">{draft.description.trim()}</p>}
      <p className="text-sm text-muted-foreground">{t('wizard.reviewNote')}</p>
    </div>
  )
}

// ── The wizard ────────────────────────────────────────────────────────────────

function Editor({ listing }: { listing: Plot }) {
  const { t } = useTranslation()
  const lp = useLocalePath()
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  const [photos, setPhotos] = useState(listing.photos)
  const [submitting, setSubmitting] = useState(false)
  // Once the review step has been seen, the details step shows what is missing without waiting for a blur.
  const [reviewed, setReviewed] = useState(false)
  // A draft may lack anything; the database sends null for what is not there yet.
  const [draft, setDraft] = useState<Draft>(() => ({
    boundary: listing.geometry ?? null,
    visibility: listing.approximate ? 'approximate' : 'exact',
    title: listing.title ?? '',
    price: listing.price ? String(listing.price) : '',
    place: listing.place ?? '',
    description: listing.description ?? '',
    land_use: listing.land_use ?? null,
    access: listing.access ?? 'none',
    water: Boolean(listing.water),
    power: Boolean(listing.power),
  }))

  // Autosave: changes collect here and go out a second after the last one, in order.
  const pending = useRef<ListingPatch>({})
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const sending = useRef<Promise<boolean>>(Promise.resolve(true))
  const [saved, setSaved] = useState<{ state: 'idle' | 'saving' | 'saved' | 'error'; error?: string }>({ state: 'idle' })

  function flush() {
    clearTimeout(timer.current)
    sending.current = sending.current.then(async () => {
      const patch = pending.current
      if (!Object.keys(patch).length) return true
      pending.current = {}
      try {
        await saveListing(listing.id, patch)
        setSaved({ state: Object.keys(pending.current).length ? 'saving' : 'saved' })
        return true
      } catch (error) {
        // Kept for the next try; anything changed since then wins.
        pending.current = { ...patch, ...pending.current }
        setSaved({ state: 'error', error: error instanceof ApiError ? error.key : 'errors.generic' })
        return false
      }
    })
    return sending.current
  }
  const change: Change = (patch, send = {}) => {
    setDraft((d) => ({ ...d, ...patch }))
    if (!Object.keys(send).length) return
    Object.assign(pending.current, send)
    setSaved({ state: 'saving' })
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), 1000)
  }
  // Leaving the page sends what is still waiting.
  const leave = useRef(flush)
  useEffect(() => {
    leave.current = flush
  })
  useEffect(() => () => void leave.current(), [])

  const goTo = (next: number) => {
    void flush()
    if (next === STEPS.length - 1) setReviewed(true)
    setStep(next)
    window.scrollTo({ top: 0 })
  }
  const gaps = missing(draft)

  async function submit() {
    setSubmitting(true)
    try {
      if (!(await flush())) return
      await submitListing(listing.id)
      toast.success(t('wizard.submitted'))
      await navigate(lp('/app'))
    } catch (error) {
      toast.error(t(error instanceof ApiError ? error.key : 'errors.generic'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8">
      <title>{`${t('wizard.heading')} · Parcela`}</title>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl">{t('wizard.heading')}</h1>
          <p className="mt-1 text-muted-foreground">{t('wizard.intro')}</p>
        </div>
        <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite" data-testid="save-state" data-state={saved.state}>
          {saved.state === 'saving' && t('wizard.saving')}
          {saved.state === 'saved' && (
            <>
              <Check className="size-4 text-moss" aria-hidden="true" /> {t('wizard.saved')}
            </>
          )}
          {saved.state === 'error' && (
            <>
              <span className="font-medium text-destructive">{t('wizard.saveFailed', { reason: t(saved.error ?? 'errors.generic') })}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => void flush()}>
                {t('common.retry')}
              </Button>
            </>
          )}
        </p>
      </div>

      {listing.rejection_reason && (
        <p className="mt-4 flex gap-2.5 rounded-lg border border-destructive/40 bg-card p-3 text-sm" data-testid="rejection">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
          <span>{t('wizard.rejected', { reason: listing.rejection_reason })}</span>
        </p>
      )}

      <nav aria-label={t('wizard.steps')} className="mt-6">
        <ol className="grid grid-cols-4 gap-1 sm:gap-2">
          {STEPS.map((name, i) => (
            <li key={name}>
              <button
                type="button"
                onClick={() => goTo(i)}
                aria-current={i === step ? 'step' : undefined}
                className="flex w-full flex-col gap-1 rounded-lg border-t-4 border-border px-1 pt-2 pb-1 text-left text-sm outline-none hover:border-moss/60 focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=step]:border-primary aria-[current=step]:font-semibold"
                data-testid={`step-${name}`}
              >
                <span className="num text-xs text-muted-foreground">{t('wizard.stepOf', { n: i + 1, total: STEPS.length })}</span>
                <span className="max-sm:sr-only">{t(`wizard.step.${name}`)}</span>
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <section aria-labelledby="step-title" className="mt-6">
        <h2 id="step-title" className="mb-4 text-2xl">
          {t(`wizard.step.${STEPS[step]}`)}
        </h2>
        {step === 0 && <BoundaryStep draft={draft} change={change} />}
        {step === 1 && <DetailsStep draft={draft} change={change} showErrors={reviewed} />}
        {step === 2 && <MediaStep id={listing.id} photos={photos} setPhotos={setPhotos} />}
        {step === 3 && <ReviewStep draft={draft} photos={photos} goTo={goTo} />}
      </section>

      <div className="mt-8 flex flex-wrap justify-between gap-2 border-t pt-4">
        <Button asChild variant="ghost">
          <L to="/app">{t('wizard.later')}</L>
        </Button>
        <div className="flex gap-2">
          {step > 0 && (
            <Button type="button" variant="outline" onClick={() => goTo(step - 1)}>
              {t('common.back')}
            </Button>
          )}
          {step < STEPS.length - 1 ? (
            <Button type="button" variant="cta" onClick={() => goTo(step + 1)} data-testid="wizard-next">
              {t('common.next')}
            </Button>
          ) : (
            <Button type="button" variant="cta" disabled={gaps.length > 0 || submitting} onClick={() => void submit()} data-testid="wizard-submit">
              {t('wizard.submit')}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

/** Four steps from an empty draft to the review queue. Every change is saved as a draft. */
export default function ListingWizard() {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const { data: listing, loading, error, reload } = useAsync(() => getPlot(id), [id])

  if (loading)
    return (
      <div className="mx-auto grid w-full max-w-7xl gap-4 px-4 py-8" aria-busy="true">
        <Skeleton className="h-9 w-1/2" />
        <Skeleton className="h-[50vh] w-full rounded-xl" />
      </div>
    )
  if (error)
    return (
      <EmptyState title={t('search.errorTitle')} text={t(error.key)}>
        <Button onClick={reload}>{t('common.retry')}</Button>
      </EmptyState>
    )
  const back = (
    <Button asChild variant="cta">
      <L to="/app">{t('nav.listings')}</L>
    </Button>
  )
  if (!listing?.is_owner) return <EmptyState title={t('plot.notFoundTitle')} text={t('plot.notFoundText')}>{back}</EmptyState>
  if (listing.status !== 'draft' && listing.status !== 'rejected') return <EmptyState title={t('wizard.lockedTitle')} text={t('wizard.lockedText')}>{back}</EmptyState>
  return <Editor key={listing.id} listing={listing} />
}
