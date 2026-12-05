import type { SupabaseClient } from '@supabase/supabase-js'
import type { FeatureCollection, Polygon } from 'geojson'
import { expect, test } from 'vitest'
import { fixtureAt, FIXTURE_AREA_M2, fixturePolygon, REGION, selfIntersecting, tooSmall } from '../fixtures'
import { anon, demo, service, user } from './helpers'

type Plots = FeatureCollection<Polygon, Record<string, any>> & { total: number }
const bbox = { p_west: REGION.west, p_south: REGION.south, p_east: REGION.east, p_north: REGION.north }
const details = { title: 'Test field by the ridge', land_use: 'agricultural', price: 40000, access: 'track', water: true }

async function search(client: SupabaseClient, filters: Record<string, unknown> = {}, zoom = 14) {
  const { data, error } = await client.rpc('plots_in_bbox', { ...bbox, p_zoom: zoom, p_filters: filters })
  if (error) throw error
  return data as Plots
}
const ids = (plots: Plots) => plots.features.map((f) => f.properties.id as string)
const message = async (call: PromiseLike<{ error: { message: string } | null }>) => (await call).error?.message

/** A seller with a listing in the given state. */
async function listing(state: 'draft' | 'in_review' | 'published', patch: Record<string, unknown> = {}, boundary: Polygon = fixturePolygon) {
  const seller = await user('seller')
  const { data: id, error } = await seller.client.rpc('save_listing', { p_id: null, p: { ...details, boundary, ...patch } })
  if (error) throw error
  if (state !== 'draft') await seller.client.rpc('submit_listing', { p_id: id }).throwOnError()
  if (state === 'published') await (await user('admin')).client.rpc('review_listing', { p_id: id, p_approve: true }).throwOnError()
  return { seller, id: id as string }
}

test('the seed gives anonymous visitors 40 demo plots, every one labelled', async () => {
  const plots = await search(anon())
  const seeded = plots.features.filter((f) => String(f.properties.id).startsWith('10000000-'))
  expect(seeded).toHaveLength(40)
  expect(seeded.every((f) => f.properties.is_demo === true && f.properties.status === 'published')).toBe(true)
  expect(new Set(seeded.map((f) => f.properties.land_use))).toEqual(new Set(['building', 'agricultural', 'forest', 'mixed']))
  expect(plots.total).toBe(plots.features.length)
})

test('the server computes area, perimeter and price per m² from the boundary', async () => {
  const { seller, id } = await listing('draft')
  const { data: plot } = await seller.client.rpc('get_plot', { p_id: id }).throwOnError()
  expect(Math.abs(plot.area_m2 - FIXTURE_AREA_M2) / FIXTURE_AREA_M2).toBeLessThan(0.01)
  expect(Math.abs(plot.perimeter_m - 600) / 600).toBeLessThan(0.01)
  expect(plot.price_per_m2).toBeCloseTo(40000 / plot.area_m2, 2)
  // A client cannot write the computed figures, or anything else, straight into the table.
  expect((await seller.client.from('listings').update({ area_m2: 1 }).eq('id', id)).error).not.toBeNull()
  expect((await seller.client.from('listings').insert({ owner: seller.id })).error).not.toBeNull()
})

test('a self-intersecting, too small or malformed boundary is rejected with a clear code', async () => {
  const { client } = await user('seller')
  const save = (boundary: unknown) => message(client.rpc('save_listing', { p_id: null, p: { boundary } }))
  expect(await save(selfIntersecting)).toBe('boundary_invalid')
  expect(await save(tooSmall)).toBe('boundary_area')
  expect(await save({ type: 'Point', coordinates: [-7.7, 38.7] })).toBe('boundary_invalid')
  expect(await save({ type: 'Polygon', coordinates: 'nonsense' })).toBe('boundary_invalid')
  // A ring with a hole is not "one closed ring".
  const [outer] = fixturePolygon.coordinates
  const hole = [
    [-7.7195, 38.7497],
    [-7.7195, 38.7499],
    [-7.719, 38.7499],
    [-7.719, 38.7497],
    [-7.7195, 38.7497],
  ]
  expect(await save({ type: 'Polygon', coordinates: [outer, hole] })).toBe('boundary_invalid')
})

test('an "approximate" listing never returns its polygon to anyone but the owner and admins', async () => {
  const { seller, id } = await listing('published', { location_visibility: 'approximate' }, fixtureAt(3000, 2000))
  const trueRing = fixtureAt(3000, 2000).coordinates[0]
  const buyer = await user('buyer')
  const admin = await user('admin')

  for (const client of [anon(), buyer.client, (await demo('buyer')).client]) {
    const { data: plot } = await client.rpc('get_plot', { p_id: id }).throwOnError()
    expect(plot.exact_shown).toBe(false)
    expect(plot.approximate).toBe(true)
    // A circle, not the plot: many points, and none of them is a true corner.
    const ring = plot.geometry.coordinates[0] as number[][]
    expect(ring.length).toBeGreaterThan(16)
    for (const [lng, lat] of trueRing) expect(ring.some(([x, y]) => Math.abs(x - lng) < 1e-5 && Math.abs(y - lat) < 1e-5)).toBe(false)
    // The centre is snapped to a grid of 0.005°.
    expect(Math.abs(plot.lng / 0.005 - Math.round(plot.lng / 0.005))).toBeLessThan(1e-3)
    expect(Math.abs(plot.lat / 0.005 - Math.round(plot.lat / 0.005))).toBeLessThan(1e-3)
    // Area and price stay visible.
    expect(Math.abs(plot.area_m2 - FIXTURE_AREA_M2) / FIXTURE_AREA_M2).toBeLessThan(0.01)

    const found = (await search(client, {}, 16)).features.find((f) => f.properties.id === id)!
    expect(found.geometry.coordinates[0].length).toBeGreaterThan(16)
    expect(JSON.stringify(found)).not.toContain(trueRing[1][0].toFixed(5))
    // The table itself gives nothing away either.
    expect((await client.from('listings').select('*').eq('id', id)).data ?? []).toEqual([])
  }

  for (const client of [seller.client, admin.client]) {
    const { data: plot } = await client.rpc('get_plot', { p_id: id }).throwOnError()
    expect(plot.exact_shown).toBe(true)
    expect(plot.geometry.coordinates[0]).toHaveLength(5)
  }

  // A search area drawn somewhere the public circle does not reach finds nothing, even though it is close.
  const { data: probe } = await anon().rpc('plots_in_area', { p_area: fixtureAt(3000, 3500), p_filters: {} }).throwOnError()
  expect(ids(probe as Plots)).not.toContain(id)
})

test('drafts and listings in review are invisible to everyone but their owner and admins', async () => {
  const { seller, id } = await listing('in_review', {}, fixtureAt(-2000, 0))
  const other = await user('seller')
  const admin = await user('admin')
  for (const client of [anon(), other.client]) {
    expect((await client.rpc('get_plot', { p_id: id })).data).toBeNull()
    expect(ids(await search(client))).not.toContain(id)
    expect((await client.rpc('similar_plots', { p_id: id })).data).toBeNull()
  }
  expect((await seller.client.rpc('get_plot', { p_id: id })).data.status).toBe('in_review')
  expect((await admin.client.rpc('get_plot', { p_id: id })).data.status).toBe('in_review')
  // Not searchable until approved, even for the owner.
  expect(ids(await search(seller.client))).not.toContain(id)
})

test('only the owner can change, submit or delete a listing, and only while it is a draft', async () => {
  const { seller, id } = await listing('draft', {}, fixtureAt(-4000, 0))
  const other = await user('seller')
  const buyer = await user('buyer')
  expect(await message(buyer.client.rpc('save_listing', { p_id: null, p: details }))).toBe('not_allowed')
  expect(await message(anon().rpc('save_listing', { p_id: null, p: details }))).toBeTruthy()
  expect(await message(other.client.rpc('save_listing', { p_id: id, p: { title: 'Taken over' } }))).toBe('not_editable')
  expect(await message(other.client.rpc('submit_listing', { p_id: id }))).toBe('not_editable')
  await other.client.from('listings').delete().eq('id', id)
  expect((await service.from('listings').select('title').eq('id', id).single()).data).toEqual({ title: details.title })

  await seller.client.rpc('submit_listing', { p_id: id }).throwOnError()
  expect(await message(seller.client.rpc('save_listing', { p_id: id, p: { price: 1 } }))).toBe('not_editable')
  // Withdraw, edit, delete.
  await seller.client.rpc('set_listing_status', { p_id: id, p_status: 'draft' }).throwOnError()
  await seller.client.rpc('save_listing', { p_id: id, p: { price: 45000 } }).throwOnError()
  await seller.client.from('listings').delete().eq('id', id).throwOnError()
  expect((await service.from('listings').select('id').eq('id', id)).data).toEqual([])
})

test('review: incomplete drafts cannot be submitted, only admins decide, a rejection needs a reason', async () => {
  const seller = await user('seller')
  const { data: empty } = await seller.client.rpc('save_listing', { p_id: null, p: { title: 'No boundary yet' } }).throwOnError()
  expect(await message(seller.client.rpc('submit_listing', { p_id: empty }))).toBe('incomplete')

  const { id } = await listing('in_review', {}, fixtureAt(-6000, 0))
  const admin = await user('admin')
  expect(await message(seller.client.rpc('review_listing', { p_id: id, p_approve: true }))).toBe('not_allowed')
  expect(await message(seller.client.rpc('set_verified', { p_id: id, p_verified: true }))).toBe('not_allowed')
  expect(await message(admin.client.rpc('review_listing', { p_id: id, p_approve: false }))).toBe('reason_required')
  await admin.client.rpc('review_listing', { p_id: id, p_approve: false, p_reason: 'The boundary covers the road.' }).throwOnError()
  expect((await service.from('listings').select('status, rejection_reason').eq('id', id).single()).data).toEqual({
    status: 'rejected',
    rejection_reason: 'The boundary covers the road.',
  })
  expect(await message(admin.client.rpc('review_listing', { p_id: id, p_approve: true }))).toBe('not_in_review')
  const { data: log } = await admin.client.from('audit_log').select('action').eq('entity_id', id)
  expect(log).toEqual([{ action: 'listing.reject' }])
})

test('a published listing is searchable, can be verified, and leaves the search when sold', async () => {
  const { seller, id } = await listing('published', {}, fixtureAt(-8000, 0))
  const admin = await user('admin')
  expect(ids(await search(anon()))).toContain(id)
  await admin.client.rpc('set_verified', { p_id: id, p_verified: true }).throwOnError()
  expect((await anon().rpc('get_plot', { p_id: id })).data).toMatchObject({ verified: true, is_demo: false, exact_shown: true, seller_name: 'Test seller' })
  await seller.client.rpc('set_listing_status', { p_id: id, p_status: 'sold' }).throwOnError()
  expect(ids(await search(anon()))).not.toContain(id)
  expect((await anon().rpc('get_plot', { p_id: id })).data.status).toBe('sold')
  // A seller cannot publish by themselves.
  expect(await message(seller.client.rpc('set_listing_status', { p_id: id, p_status: 'in_review' }))).toBe('not_allowed')
})

test("a demo seller's listing stays in their sandbox", async () => {
  const one = await demo('seller')
  const { data: id } = await one.client.rpc('save_listing', { p_id: null, p: { ...details, boundary: fixtureAt(0, -3000) } }).throwOnError()
  await one.client.rpc('submit_listing', { p_id: id }).throwOnError()
  // Real admins never see sandbox listings in review; the demo seller approves their own.
  expect(await message((await user('admin')).client.rpc('review_listing', { p_id: id, p_approve: true }))).toBe('not_in_review')
  await one.client.rpc('demo_approve', { p_id: id }).throwOnError()

  expect(ids(await search(one.client))).toContain(id)
  expect((await one.client.rpc('get_plot', { p_id: id })).data).toMatchObject({ is_demo: true, status: 'published' })
  for (const client of [anon(), (await demo('seller')).client, (await user('buyer')).client]) {
    expect(ids(await search(client))).not.toContain(id)
    expect((await client.rpc('get_plot', { p_id: id })).data).toBeNull()
  }
  // Only sandbox listings can be self-approved.
  const real = await listing('in_review', {}, fixtureAt(0, -5000))
  expect(await message(real.seller.client.rpc('demo_approve', { p_id: real.id }))).toBe('not_allowed')
})

test('filters: every result matches, and the counts agree with the unfiltered set', async () => {
  const client = anon()
  const all = (await search(client)).features.map((f) => f.properties)
  const cases: [Record<string, unknown>, (p: Record<string, any>) => boolean][] = [
    [{ price_min: 20000, price_max: 60000 }, (p) => p.price >= 20000 && p.price <= 60000],
    [{ area_min: 10000 }, (p) => p.area_m2 >= 10000],
    [{ area_max: 3000 }, (p) => p.area_m2 <= 3000],
    [{ ppm_min: 1, ppm_max: 5 }, (p) => p.price_per_m2 >= 1 && p.price_per_m2 <= 5],
    [{ land_use: ['forest', 'mixed'] }, (p) => ['forest', 'mixed'].includes(p.land_use)],
    [{ road: true }, (p) => p.access !== 'none'],
    [{ water: true, power: true }, (p) => p.water && p.power],
    [{ land_use: ['building'], water: true, price_max: 100000 }, (p) => p.land_use === 'building' && p.water && p.price <= 100000],
  ]
  for (const [filters, matches] of cases) {
    const found = await search(client, filters)
    expect(found.features.length, JSON.stringify(filters)).toBe(all.filter(matches).length)
    expect(found.features.every((f) => matches(f.properties))).toBe(true)
  }
  expect(all.filter(cases[0][1]).length).toBeGreaterThan(0)
})

test('search by bounding box and by a drawn area; geometry is simplified when zoomed out', async () => {
  const client = anon()
  // A box around Estremoz only.
  const { data: east } = await client.rpc('plots_in_bbox', { p_west: -7.66, p_south: 38.78, p_east: -7.5, p_north: 38.92 }).throwOnError()
  const all = await search(client)
  expect((east as Plots).features.length).toBeGreaterThan(0)
  expect((east as Plots).features.length).toBeLessThan(all.features.length)
  expect((east as Plots).features.every((f) => f.properties.lng > -7.68 && f.properties.lat > 38.76)).toBe(true)

  const area: Polygon = { type: 'Polygon', coordinates: [[[-7.66, 38.78], [-7.5, 38.78], [-7.5, 38.92], [-7.66, 38.92], [-7.66, 38.78]]] }
  const { data: drawn } = await client.rpc('plots_in_area', { p_area: area }).throwOnError()
  expect(ids(drawn as Plots).sort()).toEqual(ids(east as Plots).sort())
  expect(await message(client.rpc('plots_in_area', { p_area: selfIntersecting }))).toBe('area_invalid')

  const points = (plots: Plots) => plots.features.reduce((n, f) => n + f.geometry.coordinates[0].length, 0)
  expect(points(await search(client, {}, 6))).toBeLessThan(points(await search(client, {}, 18)))
})

test('similar plots: nearby, never the plot itself, with a price comparison for the same land use', async () => {
  const seedId = '10000000-0000-4000-8000-000000000001'
  const { data } = await anon().rpc('similar_plots', { p_id: seedId }).throwOnError()
  expect(data.plots.length).toBeGreaterThan(0)
  expect(data.plots.length).toBeLessThanOrEqual(6)
  expect(data.plots.every((p: Record<string, any>) => p.id !== seedId && p.distance_m <= 10000)).toBe(true)
  expect(data.context.count).toBeGreaterThanOrEqual(0)
  if (data.context.count > 0) expect(data.context.min_ppm).toBeLessThanOrEqual(data.context.median_ppm)
})

test('a search returns at most 500 features and says how many there are', async () => {
  const owner = (await user('seller')).id
  // 520 small plots far away from everything else (Gulf of Guinea).
  const rows = Array.from({ length: 520 }, (_, i) => {
    const [lng, lat] = [3 + (i % 26) * 0.002, 1 + Math.floor(i / 26) * 0.002]
    return {
      owner,
      status: 'published',
      title: `Cap test ${i}`,
      land_use: 'mixed',
      price: 1000 + i,
      published_at: new Date().toISOString(),
      boundary: `SRID=4326;POLYGON((${lng} ${lat}, ${lng + 0.001} ${lat}, ${lng + 0.001} ${lat + 0.001}, ${lng} ${lat + 0.001}, ${lng} ${lat}))`,
    }
  })
  await service.from('listings').insert(rows).throwOnError()
  try {
    const { data } = await anon().rpc('plots_in_bbox', { p_west: 2.9, p_south: 0.9, p_east: 3.2, p_north: 1.2, p_zoom: 10 }).throwOnError()
    expect((data as Plots).features).toHaveLength(500)
    expect((data as Plots).total).toBe(520)
  } finally {
    await service.from('listings').delete().eq('owner', owner).throwOnError()
  }
})
