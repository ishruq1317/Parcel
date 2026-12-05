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
