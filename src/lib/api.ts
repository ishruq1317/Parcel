import type { FeatureCollection, Polygon } from 'geojson'
import { useCallback, useEffect, useState } from 'react'
import type { Bbox, Filters, LandUse } from './geo'
import { supabase } from './supabase'

export type ListingStatus = 'draft' | 'in_review' | 'published' | 'rejected' | 'sold'
export type Access = 'paved' | 'track' | 'none'

/** A listing as the public may see it (see `listing_card` in the database). */
export interface PlotCard {
  id: string
  title: string
  place: string
  price: number
  area_m2: number
  price_per_m2: number
  land_use: LandUse
  access: Access
  water: boolean
  power: boolean
  approximate: boolean
  verified: boolean
  is_demo: boolean
  status: ListingStatus
  published_at: string | null
  lng: number
  lat: number
  photo: string | null
}
export interface Photo {
  id: string
  path: string
  width: number
  height: number
}
export interface Plot extends PlotCard {
  description: string
  perimeter_m: number
  /** False when only the approximate circle is shown. */
  exact_shown: boolean
  geometry: Polygon
  is_owner: boolean
  seller_name: string
  rejection_reason: string | null
  photos: Photo[]
}
export type Plots = FeatureCollection<Polygon, PlotCard> & { total: number }
export interface Similar {
  plots: (PlotCard & { distance_m: number })[]
  context: { count: number; median_ppm: number | null; min_ppm: number | null; max_ppm: number | null } | null
}

/** Errors raised by the database carry a short code as their message; everything else becomes a generic one. */
export class ApiError extends Error {
  /** i18n key */
  key: string
  constructor(message: string) {
    super(message)
    this.key = /^[a-z_]+$/.test(message) ? `errors.db.${message}` : 'errors.generic'
  }
}
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args)
  if (error) {
    console.error(name, error)
    throw new ApiError(error.message)
  }
  return data as T
}

export const searchPlots = (bbox: Bbox, zoom: number, filters: Filters, shape?: Polygon) =>
  shape
    ? rpc<Plots>('plots_in_area', { p_area: shape, p_zoom: zoom, p_filters: filters })
    : rpc<Plots>('plots_in_bbox', { p_west: bbox[0], p_south: bbox[1], p_east: bbox[2], p_north: bbox[3], p_zoom: zoom, p_filters: filters })
export const getPlot = (id: string) => rpc<Plot | null>('get_plot', { p_id: id })
export const similarPlots = (id: string) => rpc<Similar | null>('similar_plots', { p_id: id })

export const photoUrl = (path: string) => supabase.storage.from('listing-photos').getPublicUrl(path).data.publicUrl

/**
 * Runs an async function when `deps` change. Answers that arrive late for old deps are dropped.
 * While new deps are loading, `data` still holds the previous answer and `loading` is true.
 */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [tick, setTick] = useState(0)
  const key = JSON.stringify([...deps, tick])
  const [state, setState] = useState<{ data?: T; error?: ApiError; key?: string }>({})
  useEffect(() => {
    let live = true
    fn().then(
      (data) => live && setState({ data, key }),
      (error: unknown) => live && setState({ error: error instanceof ApiError ? error : new ApiError(''), key }),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const loading = state.key !== key
  return { data: state.data, error: loading ? undefined : state.error, loading, reload: useCallback(() => setTick((n) => n + 1), []) }
}

// ── Selling ───────────────────────────────────────────────────────────────────

/** One of the seller's own listings. A draft may still lack its boundary, land use and price. */
export interface OwnListing extends Omit<PlotCard, 'price' | 'area_m2' | 'price_per_m2' | 'land_use' | 'lng' | 'lat'> {
  price: number | null
  area_m2: number | null
  price_per_m2: number | null
  land_use: LandUse | null
  lng: number | null
  lat: number | null
  shape: Polygon | null
  updated_at: string
  rejection_reason: string | null
  /** A demo visitor's listing: nobody else ever sees it. */
  sandbox: boolean
}
/** What the wizard edits. Sent as a patch: only the fields that changed. */
export interface ListingPatch {
  title?: string
  description?: string
  place?: string
  land_use?: LandUse
  price?: number
  location_visibility?: 'exact' | 'approximate'
  access?: Access
  water?: boolean
  power?: boolean
  /** Null removes the boundary from the draft. */
  boundary?: Polygon | null
}
export interface Doc {
  id: string
  name: string
  path: string
}

export const myListings = () => rpc<OwnListing[]>('my_listings', {})
/** Creates the draft when `id` is null. Returns the listing's id. */
export const saveListing = (id: string | null, patch: ListingPatch) => rpc<string>('save_listing', { p_id: id, p: patch })
export const submitListing = (id: string) => rpc<void>('submit_listing', { p_id: id })
export const setListingStatus = (id: string, status: ListingStatus) => rpc<void>('set_listing_status', { p_id: id, p_status: status })
export const demoApprove = (id: string) => rpc<void>('demo_approve', { p_id: id })

async function check<T>(call: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await call
  if (error) {
    console.error(error)
    throw new ApiError(error.message)
  }
  return data
}
const userId = async () => (await supabase.auth.getSession()).data.session!.user.id
const PHOTOS = 'listing-photos'
const DOCUMENTS = 'listing-documents'

/** Stores a photo that `prepareImage` has already resized and stripped of its metadata. */
export async function addPhoto(listingId: string, image: { blob: Blob; width: number; height: number }, position: number) {
  const path = `${await userId()}/${listingId}/${crypto.randomUUID()}.jpg`
  await check(supabase.storage.from(PHOTOS).upload(path, image.blob, { contentType: 'image/jpeg', cacheControl: '31536000' }))
  return (await check(supabase.from('listing_photos').insert({ listing_id: listingId, path, position, width: image.width, height: image.height }).select('id, path, width, height').single<Photo>()))!
}
export async function removePhoto(photo: Photo) {
  await check(supabase.from('listing_photos').delete().eq('id', photo.id))
  await check(supabase.storage.from(PHOTOS).remove([photo.path]))
}

export const listDocuments = async (listingId: string) => (await check(supabase.from('listing_documents').select('id, name, path').eq('listing_id', listingId).order('created_at').overrideTypes<Doc[]>())) ?? []
export async function addDocument(listingId: string, file: File) {
  const extension = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase().replace(/[^a-z0-9]/g, '') : 'bin'
  const path = `${await userId()}/${listingId}/${crypto.randomUUID()}.${extension}`
  await check(supabase.storage.from(DOCUMENTS).upload(path, file, { contentType: file.type }))
  return (await check(supabase.from('listing_documents').insert({ listing_id: listingId, path, name: file.name.slice(0, 200) }).select('id, name, path').single<Doc>()))!
}
export async function removeDocument(doc: Doc) {
  await check(supabase.from('listing_documents').delete().eq('id', doc.id))
  await check(supabase.storage.from(DOCUMENTS).remove([doc.path]))
}
/** Opens a private document in a new tab, through a signed link that stops working after a minute. */
export async function openDocument(path: string) {
  // The tab is opened inside the click, before the link is known, so the browser does not block it.
  const tab = window.open('', '_blank')
  try {
    const { signedUrl } = (await check(supabase.storage.from(DOCUMENTS).createSignedUrl(path, 60)))!
    if (!tab) return void (location.href = signedUrl)
    tab.opener = null
    tab.location.href = signedUrl
  } catch (error) {
    tab?.close()
    throw error
  }
}

/** Removes the listing and its files. */
export async function deleteListing(id: string) {
  // shortcut: files are removed first, so a failure in between leaves a listing without files, never files without a listing.
  const photos = (await check(supabase.from('listing_photos').select('path').eq('listing_id', id).overrideTypes<{ path: string }[]>())) ?? []
  const documents = await listDocuments(id)
  if (photos.length) await check(supabase.storage.from(PHOTOS).remove(photos.map((p) => p.path)))
  if (documents.length) await check(supabase.storage.from(DOCUMENTS).remove(documents.map((d) => d.path)))
  await check(supabase.from('listings').delete().eq('id', id))
}

// ── Trust: reports and review ─────────────────────────────────────────────────

export const REPORT_REASONS = ['not_owner', 'wrong_details', 'scam', 'duplicate', 'other'] as const
export type ReportReason = (typeof REPORT_REASONS)[number]
export const reportListing = (id: string, reason: ReportReason, details: string) => rpc<void>('report_listing', { p_id: id, p_reason: reason, p_details: details })

export interface ReviewItem extends PlotCard {
  description: string
  updated_at: string
  perimeter_m: number
  seller_name: string
  geometry: Polygon
  documents: Doc[]
}
export interface Report {
  id: string
  reason: ReportReason
  details: string
  created_at: string
  listing_id: string
  listing_title: string
  listing_status: ListingStatus
  reporter_name: string
}
export const adminListings = (status: 'in_review' | 'published') => rpc<ReviewItem[]>('admin_listings', { p_status: status })
export const reviewListing = (id: string, approve: boolean, reason?: string) => rpc<void>('review_listing', { p_id: id, p_approve: approve, p_reason: reason ?? null })
export const setVerified = (id: string, verified: boolean) => rpc<void>('set_verified', { p_id: id, p_verified: verified })
export const takeDownListing = (id: string, reason: string) => rpc<void>('take_down_listing', { p_id: id, p_reason: reason })
export const adminReports = () => rpc<Report[]>('admin_reports', {})
export const resolveReport = (id: string) => rpc<void>('resolve_report', { p_id: id })

// ── Buying: favourites, saved searches ────────────────────────────────────────

export const myFavourites = () => rpc<(PlotCard & { shape: Polygon | null })[]>('my_favourites', {})
export const favouriteIds = async () => ((await check(supabase.from('favourites').select('listing_id').overrideTypes<{ listing_id: string }[]>())) ?? []).map((f) => f.listing_id)
export async function setFavourite(listingId: string, on: boolean) {
  if (on) await check(supabase.from('favourites').upsert({ user_id: await userId(), listing_id: listingId }, { ignoreDuplicates: true }))
  else await check(supabase.from('favourites').delete().eq('listing_id', listingId))
}

export interface SavedSearch {
  id: string
  name: string
  /** The search page's query string. */
  query: string
  created_at: string
  last_seen_at: string
  /** Plots published since the search was last opened. */
  new_count: number
}
export const mySavedSearches = () => rpc<SavedSearch[]>('my_saved_searches', {})
export const saveSearch = (name: string, query: string, area: Polygon, filters: Filters) => rpc<string>('save_search', { p_name: name, p_query: query, p_area: area, p_filters: filters })
/** Marks the search as seen. Returns when it was last opened, so the page can mark what is new since then. */
export const openSavedSearch = (id: string) => rpc<string>('open_saved_search', { p_id: id })
export const deleteSavedSearch = (id: string) => check(supabase.from('saved_searches').delete().eq('id', id))

// ── Enquiries ─────────────────────────────────────────────────────────────────

export const INTENDED_USES = ['home', 'farming', 'forestry', 'leisure', 'investment', 'other'] as const
export const FINANCING = ['cash', 'mortgage', 'undecided'] as const
export const TIMINGS = ['now', 'three_months', 'this_year', 'exploring'] as const
export const STAGES = ['new', 'replied', 'viewing', 'offer', 'closed'] as const
export type Stage = (typeof STAGES)[number]
/** The structured part of an enquiry: what lets a seller judge it at a glance. */
export interface EnquiryAnswers {
  intended_use: (typeof INTENDED_USES)[number]
  budget: number | null
  financing: (typeof FINANCING)[number]
  timing: (typeof TIMINGS)[number]
}
interface EnquiryBase extends EnquiryAnswers {
  id: string
  role: 'buyer' | 'seller'
  stage: Stage
  created_at: string
  listing_id: string
  listing_title: string
  listing_place: string
  listing_price: number
  /** The other person in the conversation. */
  other_name: string
}
export interface EnquirySummary extends EnquiryBase {
  updated_at: string
  unread: boolean
  last_body: string | null
}
export interface Message {
  id: string
  /** A system note's body is a translation key under `enquiry.system`. */
  from: 'me' | 'other' | 'system'
  body: string
  /** Set on a viewing request: the proposed times. */
  viewing_times: string[] | null
  viewing_accepted: string | null
  viewing_declined: boolean
  created_at: string
}
export interface Enquiry extends EnquiryBase {
  boundary_shared: boolean
  sandbox: boolean
  listing_status: ListingStatus
  listing_approximate: boolean
  messages: Message[]
}

export const createEnquiry = (listingId: string, answers: EnquiryAnswers & { message: string }) => rpc<string>('create_enquiry', { p_listing: listingId, p: answers })
export const myEnquiries = () => rpc<EnquirySummary[]>('my_enquiries', {})
/** Opening a conversation also marks it as read. */
export const getEnquiry = (id: string) => rpc<Enquiry | null>('get_enquiry', { p_id: id })
/** The signed-in buyer's enquiry about a listing, if there is one. */
export const myEnquiryFor = async (listingId: string) =>
  (await check(supabase.from('enquiries').select('id').eq('listing_id', listingId).eq('buyer', await userId()).maybeSingle<{ id: string }>()))?.id ?? null
export const sendMessage = (id: string, body: string) => rpc<void>('send_message', { p_enquiry: id, p_body: body })
export const proposeViewing = (id: string, times: string[], note: string) => rpc<void>('propose_viewing', { p_enquiry: id, p_times: times, p_note: note })
/** `time` null declines all proposed times. */
export const answerViewing = (messageId: string, time: string | null) => rpc<void>('answer_viewing', { p_message: messageId, p_time: time })
export const setEnquiryStage = (id: string, stage: Stage) => rpc<void>('set_enquiry_stage', { p_id: id, p_stage: stage })
export const shareBoundary = (id: string, shared: boolean) => rpc<void>('share_boundary', { p_id: id, p_shared: shared })

/** Calls `onChange` when the thread changes: at once over the realtime connection, and every 20 s in case that connection is not there. */
export function watchEnquiry(id: string, onChange: () => void) {
  const channel = supabase
    .channel(`enquiry-${id}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `enquiry_id=eq.${id}` }, onChange)
    .subscribe()
  const timer = setInterval(() => document.visibilityState === 'visible' && onChange(), 20_000)
  return () => {
    clearInterval(timer)
    void supabase.removeChannel(channel)
  }
}

// ── Numbers for sellers ───────────────────────────────────────────────────────

export interface ListingStats {
  id: string
  title: string
  status: ListingStatus
  /** Totals over the days below. */
  views: number
  saves: number
  enquiries: number
  days: { day: string; views: number; saves: number; enquiries: number }[]
}
export const listingStats = () => rpc<ListingStats[]>('listing_stats', {})

const viewed = new Set<string>()
/** Counts the opening of a plot page, once per plot and visit. Failing to count is never the visitor's problem. */
export function recordView(id: string) {
  if (viewed.has(id)) return
  viewed.add(id)
  void supabase.rpc('record_view', { p_id: id }).then(() => {})
}

// ── Account ───────────────────────────────────────────────────────────────────

export const updateProfile = async (patch: { display_name?: string; notify_enquiries?: boolean; notify_messages?: boolean }) =>
  void (await check(supabase.from('profiles').update(patch).eq('id', await userId())))
export const exportMyData = () => rpc<Record<string, unknown>>('export_my_data', {})
/** Removes the account and everything that belongs to it. */
export async function deleteMyAccount() {
  // Stored files first: only the Storage API can remove them.
  for (const listing of await myListings()) await deleteListing(listing.id)
  await rpc<void>('delete_my_account', {})
}
