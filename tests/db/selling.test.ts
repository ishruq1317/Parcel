import type { Polygon } from 'geojson'
import { expect, test } from 'vitest'
import { fixtureAt, fixturePolygon } from '../fixtures'
import { anon, demo, service, user } from './helpers'

const details = { title: 'Test field by the ridge', land_use: 'agricultural', price: 40000, access: 'track', water: true }
const message = async (call: PromiseLike<{ error: { message: string } | null }>) => (await call).error?.message
const pdf = () => new Blob(['%PDF-1.4\n% test\n'], { type: 'application/pdf' })
const jpeg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' })

/** A seller with a listing in the given state. */
async function listing(state: 'draft' | 'in_review' | 'published', patch: Record<string, unknown> = {}, boundary: Polygon = fixturePolygon) {
  const seller = await user('seller')
  const { data: id, error } = await seller.client.rpc('save_listing', { p_id: null, p: { ...details, boundary, ...patch } })
  if (error) throw error
  if (state !== 'draft') await seller.client.rpc('submit_listing', { p_id: id }).throwOnError()
  if (state === 'published') await (await user('admin')).client.rpc('review_listing', { p_id: id, p_approve: true }).throwOnError()
  return { seller, id: id as string }
}

test('a seller lists their own listings, drafts included, and nobody else’s', async () => {
  const { seller, id } = await listing('draft')
  const { data: empty } = await seller.client.rpc('save_listing', { p_id: null, p: {} }).throwOnError()
  const { data: mine } = await seller.client.rpc('my_listings').throwOnError()
  expect(mine.map((l: { id: string }) => l.id).sort()).toEqual([id, empty].sort())
  expect(mine.find((l: { id: string }) => l.id === empty)).toMatchObject({ status: 'draft', title: '', price: null, area_m2: null, shape: null, sandbox: false })

  const { data: others } = await (await user('seller')).client.rpc('my_listings').throwOnError()
  expect(others).toEqual([])
  expect((await anon().rpc('my_listings')).error).not.toBeNull()
  // A buyer cannot create a listing at all.
  expect(await message((await user('buyer')).client.rpc('save_listing', { p_id: null, p: {} }))).toBe('not_allowed')
})

test('an ownership document is readable by its owner and by reviewers only', async () => {
  const { seller, id } = await listing('published')
  const path = `${seller.id}/${id}/deed.pdf`
  const documents = seller.client.storage.from('listing-documents')
  expect((await documents.upload(path, pdf(), { contentType: 'application/pdf' })).error).toBeNull()
  await seller.client.from('listing_documents').insert({ listing_id: id, path, name: 'deed.pdf' }).throwOnError()

  const other = await user('seller')
  const buyer = await user('buyer')
  const admin = await user('admin')
  for (const client of [anon(), buyer.client, other.client]) {
    expect((await client.from('listing_documents').select('*').eq('listing_id', id)).data ?? []).toEqual([])
    expect((await client.storage.from('listing-documents').download(path)).error).not.toBeNull()
    expect((await client.storage.from('listing-documents').createSignedUrl(path, 60)).error).not.toBeNull()
    // The public face of the listing never mentions the document.
    expect(JSON.stringify((await client.rpc('get_plot', { p_id: id })).data)).not.toContain('deed')
  }
  // The bucket is private: there is no public address for the file.
  expect((await fetch(documents.getPublicUrl(path).data.publicUrl)).ok).toBe(false)

  for (const client of [seller.client, admin.client]) {
    expect((await client.from('listing_documents').select('name').eq('listing_id', id)).data).toEqual([{ name: 'deed.pdf' }])
    const { data: signed } = await client.storage.from('listing-documents').createSignedUrl(path, 60)
    expect((await fetch(signed!.signedUrl)).ok).toBe(true)
  }

  // Nobody can file a document under someone else's listing or folder.
  expect((await other.client.storage.from('listing-documents').upload(`${seller.id}/${id}/forged.pdf`, pdf(), { contentType: 'application/pdf' })).error).not.toBeNull()
  expect((await other.client.from('listing_documents').insert({ listing_id: id, path: `${other.id}/${id}/forged.pdf`, name: 'forged.pdf' })).error).not.toBeNull()
  expect((await seller.client.from('listing_documents').insert({ listing_id: id, path: `${other.id}/${id}/elsewhere.pdf`, name: 'x.pdf' })).error).not.toBeNull()
  // The bucket takes documents and pictures only.
  expect((await documents.upload(`${seller.id}/${id}/run.html`, new Blob(['<script>'], { type: 'text/html' }), { contentType: 'text/html' })).error).not.toBeNull()
})

test('photos go into the owner’s folder only, as pictures of limited size', async () => {
  const { seller, id } = await listing('draft')
  const other = await user('seller')
  const photos = seller.client.storage.from('listing-photos')
  const path = `${seller.id}/${id}/one.jpg`
  expect((await photos.upload(path, jpeg(), { contentType: 'image/jpeg' })).error).toBeNull()
  await seller.client.from('listing_photos').insert({ listing_id: id, path, width: 800, height: 600 }).throwOnError()

  expect((await photos.upload(`${seller.id}/${id}/page.html`, new Blob(['<script>'], { type: 'text/html' }), { contentType: 'text/html' })).error).not.toBeNull()
  expect((await photos.upload(`${seller.id}/${id}/huge.jpg`, new Blob([new Uint8Array(2 * 1024 * 1024 + 1)], { type: 'image/jpeg' }), { contentType: 'image/jpeg' })).error).not.toBeNull()
  expect((await other.client.storage.from('listing-photos').upload(`${seller.id}/${id}/theirs.jpg`, jpeg(), { contentType: 'image/jpeg' })).error).not.toBeNull()
  expect((await other.client.from('listing_photos').insert({ listing_id: id, path: `${other.id}/${id}/theirs.jpg`, width: 1, height: 1 })).error).not.toBeNull()

  // Only the owner can take a photo away again, row and file.
  await other.client.from('listing_photos').delete().eq('listing_id', id)
  await other.client.storage.from('listing-photos').remove([path])
  expect((await service.from('listing_photos').select('path').eq('listing_id', id)).data).toEqual([{ path }])
  expect((await photos.remove([path])).data).toHaveLength(1)
})

test('only the owner can delete a listing', async () => {
  const { seller, id } = await listing('published')
  await (await user('seller')).client.from('listings').delete().eq('id', id)
  await anon().from('listings').delete().eq('id', id)
  expect((await service.from('listings').select('id').eq('id', id)).data).toHaveLength(1)
  await seller.client.from('listings').delete().eq('id', id).throwOnError()
  expect((await service.from('listings').select('id').eq('id', id)).data).toHaveLength(0)
})

test('the review queue is for admins and shows the true boundary, never a sandbox listing', async () => {
  const boundary = fixtureAt(5000, -3000)
  const { seller, id } = await listing('in_review', { location_visibility: 'approximate' }, boundary)
  const demoSeller = await demo('seller')
  const { data: sandboxId } = await demoSeller.client.rpc('save_listing', { p_id: null, p: { ...details, boundary: fixtureAt(6000, -3000) } }).throwOnError()
  await demoSeller.client.rpc('submit_listing', { p_id: sandboxId }).throwOnError()
  const admin = await user('admin')

  for (const client of [seller.client, (await user('buyer')).client, demoSeller.client]) expect(await message(client.rpc('admin_listings', { p_status: 'in_review' }))).toBe('not_allowed')
  expect((await anon().rpc('admin_listings', { p_status: 'in_review' })).error).not.toBeNull()

  const { data: queue } = await admin.client.rpc('admin_listings', { p_status: 'in_review' }).throwOnError()
  const item = queue.find((l: { id: string }) => l.id === id)
  expect(item.geometry.coordinates[0]).toHaveLength(boundary.coordinates[0].length)
  expect(item.geometry.coordinates[0][0][0]).toBeCloseTo(boundary.coordinates[0][0][0], 6)
  expect(item).toMatchObject({ seller_name: 'Test seller', documents: [] })
  expect(queue.some((l: { id: string }) => l.id === sandboxId)).toBe(false)

  // Published listings appear for an ownership check only when they came with a document.
  await admin.client.rpc('review_listing', { p_id: id, p_approve: true }).throwOnError()
  const checks = async () => ((await admin.client.rpc('admin_listings', { p_status: 'published' }).throwOnError()).data as { id: string }[]).map((l) => l.id)
  expect(await checks()).not.toContain(id)
  const path = `${seller.id}/${id}/deed.pdf`
  await seller.client.storage.from('listing-documents').upload(path, pdf(), { contentType: 'application/pdf' })
  await seller.client.from('listing_documents').insert({ listing_id: id, path, name: 'deed.pdf' }).throwOnError()
  expect(await checks()).toContain(id)
})

test('an admin can take a published listing down, with a reason the seller can read', async () => {
  const { seller, id } = await listing('published', {}, fixtureAt(7000, -3000))
  const admin = await user('admin')
  expect(await message(seller.client.rpc('take_down_listing', { p_id: id, p_reason: 'because' }))).toBe('not_allowed')
  expect(await message(admin.client.rpc('take_down_listing', { p_id: id, p_reason: ' ' }))).toBe('reason_required')
  await admin.client.rpc('take_down_listing', { p_id: id, p_reason: 'The boundary covers a public road.' }).throwOnError()

  expect((await anon().rpc('get_plot', { p_id: id })).data).toBeNull()
  const { data: own } = await seller.client.rpc('get_plot', { p_id: id }).throwOnError()
  expect(own).toMatchObject({ status: 'rejected', rejection_reason: 'The boundary covers a public road.' })
  const { data: log } = await service.from('audit_log').select('action, actor_id').eq('entity_id', id).eq('action', 'listing.take_down')
  expect(log).toEqual([{ action: 'listing.take_down', actor_id: admin.id }])
  expect(await message(admin.client.rpc('take_down_listing', { p_id: id, p_reason: 'again' }))).toBe('not_found')
})

test('reports reach reviewers, one per person and listing; a demo visitor’s report stays in the sandbox', async () => {
  const { seller, id } = await listing('published', {}, fixtureAt(8000, -3000))
  const { id: draftId } = await listing('draft', {}, fixtureAt(9000, -3000))
  const buyer = await user('buyer')
  const admin = await user('admin')
  const report = (client: typeof buyer.client, listingId = id, reason = 'scam', text = '') => message(client.rpc('report_listing', { p_id: listingId, p_reason: reason, p_details: text }))

  expect((await anon().rpc('report_listing', { p_id: id, p_reason: 'scam' })).error).not.toBeNull()
  expect(await report(seller.client)).toBe('not_allowed') // not your own listing
  expect(await report(buyer.client, draftId)).toBe('not_allowed') // nothing you cannot see
  expect(await report(buyer.client, id, 'scam', 'first')).toBeUndefined()
  expect(await report(buyer.client, id, 'duplicate', 'second thoughts')).toBeUndefined()
  expect(await report((await demo('buyer')).client, id, 'other', 'from the demo')).toBeUndefined()
  // No writing around the function.
  expect((await buyer.client.from('reports').insert({ listing_id: id, reporter: buyer.id, reason: 'scam' })).error).not.toBeNull()

  const mine = (await admin.client.rpc('admin_reports').throwOnError()).data.filter((r: { listing_id: string }) => r.listing_id === id)
  expect(mine).toHaveLength(1)
  expect(mine[0]).toMatchObject({ reason: 'duplicate', details: 'second thoughts', reporter_name: 'Test buyer', listing_status: 'published' })
  // A reporter sees their own report; the seller sees none; only admins list them all.
  expect((await buyer.client.from('reports').select('reason')).data).toEqual([{ reason: 'duplicate' }])
  expect((await seller.client.from('reports').select('reason')).data).toEqual([])
  expect(await message(buyer.client.rpc('admin_reports'))).toBe('not_allowed')
  expect(await message(buyer.client.rpc('resolve_report', { p_id: mine[0].id }))).toBe('not_allowed')

  await admin.client.rpc('resolve_report', { p_id: mine[0].id }).throwOnError()
  const open = (await admin.client.rpc('admin_reports').throwOnError()).data.filter((r: { listing_id: string }) => r.listing_id === id)
  expect(open).toEqual([])
  expect(await message(admin.client.rpc('resolve_report', { p_id: mine[0].id }))).toBe('not_found')
})
