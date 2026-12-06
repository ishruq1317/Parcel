import type { SupabaseClient } from '@supabase/supabase-js'
import type { Polygon } from 'geojson'
import { expect, test } from 'vitest'
import { fixtureAt, fixturePolygon } from '../fixtures'
import { anon, demo, service, user } from './helpers'

const details = { title: 'Test field by the ridge', land_use: 'agricultural', price: 40000, access: 'track', water: true }
const answers = { intended_use: 'home', budget: 50000, financing: 'cash', timing: 'now', message: 'Is the plot still available?' }
const message = async (call: PromiseLike<{ error: { message: string } | null }>) => (await call).error?.message
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString()

/** A seller with a listing in the given state. */
async function listing(state: 'draft' | 'published', patch: Record<string, unknown> = {}, boundary: Polygon = fixturePolygon) {
  const seller = await user('seller')
  const { data: id, error } = await seller.client.rpc('save_listing', { p_id: null, p: { ...details, boundary, ...patch } })
  if (error) throw error
  if (state === 'published') {
    await seller.client.rpc('submit_listing', { p_id: id }).throwOnError()
    await (await user('admin')).client.rpc('review_listing', { p_id: id, p_approve: true }).throwOnError()
  }
  return { seller, id: id as string }
}
const enquire = async (client: SupabaseClient, listingId: string, patch: Record<string, unknown> = {}) =>
  (await client.rpc('create_enquiry', { p_listing: listingId, p: { ...answers, ...patch } }).throwOnError()).data as string
const mine = async (client: SupabaseClient) => (await client.rpc('my_enquiries').throwOnError()).data as Record<string, any>[]
const thread = async (client: SupabaseClient, id: string) => (await client.rpc('get_enquiry', { p_id: id }).throwOnError()).data as Record<string, any>

test('favourites belong to one person: nobody else reads, adds or removes them', async () => {
  const { id } = await listing('published', {}, fixtureAt(1000, 6000))
  const { id: draft } = await listing('draft', {}, fixtureAt(1500, 6000))
  const buyer = await user('buyer')
  const other = await user('buyer')
  await buyer.client.from('favourites').insert([{ user_id: buyer.id, listing_id: id }, { user_id: buyer.id, listing_id: draft }]).throwOnError()

  // Only what the buyer may see comes back: the draft of somebody else stays out.
  const { data: cards } = await buyer.client.rpc('my_favourites').throwOnError()
  expect(cards.map((c: { id: string }) => c.id)).toEqual([id])

  for (const client of [anon(), other.client]) {
    expect((await client.from('favourites').select('*').eq('listing_id', id)).data ?? []).toEqual([])
    expect((await client.from('favourites').insert({ user_id: buyer.id, listing_id: id })).error).not.toBeNull()
    await client.from('favourites').delete().eq('user_id', buyer.id)
  }
  expect((await other.client.rpc('my_favourites')).data).toEqual([])
  expect((await anon().rpc('my_favourites')).error).not.toBeNull()
  expect((await buyer.client.from('favourites').select('listing_id')).data).toHaveLength(2)
})

test('a saved search counts what was published since it was last opened, for its owner only', async () => {
  const at = fixtureAt(2000 + Math.round(Math.random() * 400), 6500 + Math.round(Math.random() * 400))
  const buyer = await user('buyer')
  const other = await user('buyer')
  const save = (name: string, area: unknown) => buyer.client.rpc('save_search', { p_name: name, p_query: 'draw=1', p_area: area, p_filters: { land_use: ['agricultural'] } })

  expect(await message(save('  ', at))).toBe('name_required')
  expect(await message(save('Point', { type: 'Point', coordinates: [-7.7, 38.7] }))).toBe('area_invalid')
  expect(await message(save('Nonsense', { type: 'Polygon', coordinates: 'nonsense' }))).toBe('area_invalid')
  expect((await anon().rpc('save_search', { p_name: 'x', p_query: '', p_area: at })).error).not.toBeNull()

  const { data: id } = await save('Near the ridge', at).throwOnError()
  const list = async (client = buyer.client) => (await client.rpc('my_saved_searches').throwOnError()).data as Record<string, any>[]
  expect(await list()).toMatchObject([{ id, name: 'Near the ridge', query: 'draw=1', new_count: 0 }])

  // A plot of another land use does not match the search; a matching one counts as new.
  await listing('published', { land_use: 'forest' }, at)
  expect((await list())[0].new_count).toBe(0)
  await listing('published', {}, at)
  expect((await list())[0].new_count).toBe(1)

  // Nobody else sees, opens, changes or deletes it.
  expect(await list(other.client)).toEqual([])
  expect(await message(other.client.rpc('open_saved_search', { p_id: id }))).toBe('not_found')
  expect((await other.client.from('saved_searches').select('*').eq('id', id)).data).toEqual([])
  await other.client.from('saved_searches').delete().eq('id', id)
  expect((await anon().from('saved_searches').select('*')).data ?? []).toEqual([])
  expect((await buyer.client.from('saved_searches').update({ name: 'Renamed' }).eq('id', id)).error).not.toBeNull()
  expect((await buyer.client.from('saved_searches').insert({ user_id: buyer.id, name: 'x', query: '', area: 'SRID=4326;POLYGON((0 0,1 0,1 1,0 0))' })).error).not.toBeNull()

  // Opening it returns the moment it was last seen and starts the count again.
  const [before] = await list()
  const { data: seen } = await buyer.client.rpc('open_saved_search', { p_id: id }).throwOnError()
  expect(new Date(seen).getTime()).toBe(new Date(before.last_seen_at).getTime())
  expect((await list())[0].new_count).toBe(0)

  await buyer.client.from('saved_searches').delete().eq('id', id).throwOnError()
  expect(await list()).toEqual([])
})

test('nobody keeps more than 20 saved searches', async () => {
  const { client } = await user('buyer')
  for (let i = 0; i < 20; i++) await client.rpc('save_search', { p_name: `Search ${i}`, p_query: '', p_area: fixturePolygon }).throwOnError()
  expect(await message(client.rpc('save_search', { p_name: 'One more', p_query: '', p_area: fixturePolygon }))).toBe('too_many')
})

test('only a buyer can enquire, once per published listing, and a demo enquiry never reaches a real seller', async () => {
  const { seller, id } = await listing('published', {}, fixtureAt(3000, 6000))
  const { id: draft } = await listing('draft', {}, fixtureAt(3500, 6000))
  const buyer = await user('buyer')
  const ask = (client: SupabaseClient, listingId = id, patch = {}) => message(client.rpc('create_enquiry', { p_listing: listingId, p: { ...answers, ...patch } }))

  expect(await ask(seller.client)).toBe('not_allowed')
  expect(await ask((await user('seller')).client)).toBe('not_allowed')
  expect((await anon().rpc('create_enquiry', { p_listing: id, p: answers })).error).not.toBeNull()
  expect(await ask(buyer.client, draft)).toBe('not_allowed')
  expect(await ask(buyer.client, crypto.randomUUID())).toBe('not_allowed')
  expect(await ask(buyer.client, id, { message: '   ' })).toBe('message_empty')
  // An answer outside the offered choices is refused by the database, whatever the page sends.
  expect((await buyer.client.rpc('create_enquiry', { p_listing: id, p: { ...answers, financing: 'barter' } })).error).not.toBeNull()

  const enquiry = await enquire(buyer.client, id)
  expect(await ask(buyer.client)).toBe('already_enquired')
  expect(await mine(seller.client)).toMatchObject([{ id: enquiry, role: 'seller', stage: 'new', unread: true, intended_use: 'home', budget: 50000, last_body: answers.message }])

  // A demo visitor can try the form; the enquiry stays in their sandbox.
  const visitor = await demo('buyer')
  const sandboxed = await enquire(visitor.client, id)
  const visitorThread = await thread(visitor.client, sandboxed)
  expect(visitorThread.sandbox).toBe(true)
  expect(visitorThread.messages.map((m: { from: string; body: string }) => [m.from, m.body])).toEqual([['me', answers.message], ['system', 'demo_not_delivered']])
  expect((await mine(seller.client)).map((e) => e.id)).toEqual([enquiry])
  expect(await thread(seller.client, sandboxed)).toBeNull()
  expect(await message(seller.client.rpc('send_message', { p_enquiry: sandboxed, p_body: 'Hello' }))).toBe('not_allowed')
  expect((await seller.client.from('messages').select('id').eq('enquiry_id', sandboxed)).data).toEqual([])
  // Nor does it count in the seller's numbers.
  const { data: stats } = await seller.client.rpc('listing_stats').throwOnError()
  expect(stats.find((s: { id: string }) => s.id === id).enquiries).toBe(1)

  // A sandbox listing takes no enquiries from real buyers.
  const demoSeller = await demo('seller')
  const { data: sandboxListings } = await demoSeller.client.rpc('my_listings').throwOnError()
  expect(await ask(buyer.client, sandboxListings[0].id)).toBe('not_allowed')
})

test('a conversation is read and written by its buyer and its seller only', async () => {
  const { seller, id } = await listing('published', {}, fixtureAt(4000, 6000))
  const buyer = await user('buyer')
  const enquiry = await enquire(buyer.client, id)
  const when = [inDays(3), inDays(2)]

  for (const client of [anon(), (await user('buyer')).client, (await user('seller')).client, (await demo('buyer')).client]) {
    expect((await client.from('enquiries').select('id').eq('id', enquiry)).data ?? []).toEqual([])
    expect((await client.from('messages').select('id').eq('enquiry_id', enquiry)).data ?? []).toEqual([])
    expect((await client.rpc('get_enquiry', { p_id: enquiry })).data ?? null).toBeNull()
    expect(JSON.stringify((await client.rpc('my_enquiries')).data ?? [])).not.toContain(enquiry)
    expect((await client.rpc('send_message', { p_enquiry: enquiry, p_body: 'Hello' })).error).not.toBeNull()
    expect((await client.rpc('propose_viewing', { p_enquiry: enquiry, p_times: when })).error).not.toBeNull()
    expect((await client.rpc('set_enquiry_stage', { p_id: enquiry, p_stage: 'closed' })).error).not.toBeNull()
    expect((await client.rpc('share_boundary', { p_id: enquiry, p_shared: true })).error).not.toBeNull()
  }

  // The two of them read the rows; neither writes them except through the functions.
  for (const client of [buyer.client, seller.client]) {
    expect((await client.from('messages').select('body').eq('enquiry_id', enquiry)).data).toEqual([{ body: answers.message }])
    expect((await client.from('messages').insert({ enquiry_id: enquiry, body: 'forged' })).error).not.toBeNull()
    expect((await client.from('enquiries').update({ stage: 'closed' }).eq('id', enquiry)).error).not.toBeNull()
    expect((await client.from('enquiries').delete().eq('id', enquiry)).error).not.toBeNull()
  }

  // Opening the thread marks it read; the seller's first answer moves it on.
  expect(await thread(seller.client, enquiry)).toMatchObject({ role: 'seller', stage: 'new', other_name: 'Test buyer', messages: [{ from: 'other', body: answers.message }] })
  expect((await mine(seller.client))[0].unread).toBe(false)
  expect(await message(seller.client.rpc('send_message', { p_enquiry: enquiry, p_body: ' ' }))).toBe('message_empty')
  await seller.client.rpc('send_message', { p_enquiry: enquiry, p_body: 'Yes, it is.' }).throwOnError()
  expect((await mine(buyer.client))[0]).toMatchObject({ role: 'buyer', stage: 'replied', unread: true, last_body: 'Yes, it is.', other_name: 'Test seller' })

  // Viewing: one to three times, all in the future; the other side answers, once, with a time that was offered.
  const propose = (times: unknown) => message(buyer.client.rpc('propose_viewing', { p_enquiry: enquiry, p_times: times }))
  expect(await propose([])).toBe('viewing_times')
  expect(await propose([inDays(-1)])).toBe('viewing_times')
  expect(await propose([inDays(1), inDays(2), inDays(3), inDays(4)])).toBe('viewing_times')
  await buyer.client.rpc('propose_viewing', { p_enquiry: enquiry, p_times: when, p_note: 'Either day suits me.' }).throwOnError()
  const request = (await thread(seller.client, enquiry)).messages.at(-1)
  expect(request).toMatchObject({ from: 'other', body: 'Either day suits me.', viewing_accepted: null, viewing_declined: false })
  // Stored earliest first.
  expect(request.viewing_times.map((t: string) => new Date(t).toISOString())).toEqual([when[1], when[0]])
  expect((await mine(seller.client))[0].stage).toBe('viewing')

  expect(await message(buyer.client.rpc('answer_viewing', { p_message: request.id, p_time: request.viewing_times[0] }))).toBe('not_allowed')
  expect(await message(seller.client.rpc('answer_viewing', { p_message: request.id, p_time: inDays(9) }))).toBe('viewing_times')
  await seller.client.rpc('answer_viewing', { p_message: request.id, p_time: request.viewing_times[1] }).throwOnError()
  expect(await message(seller.client.rpc('answer_viewing', { p_message: request.id, p_time: null }))).toBe('not_allowed')
  expect(new Date((await thread(buyer.client, enquiry)).messages.at(-1).viewing_accepted).toISOString()).toBe(when[0])

  // The pipeline is the seller's.
  expect(await message(buyer.client.rpc('set_enquiry_stage', { p_id: enquiry, p_stage: 'offer' }))).toBe('not_allowed')
  await seller.client.rpc('set_enquiry_stage', { p_id: enquiry, p_stage: 'offer' }).throwOnError()
  expect((await thread(buyer.client, enquiry)).stage).toBe('offer')
})

test('the true boundary of an "approximate" listing is shown to the one buyer the seller approves', async () => {
  const { seller, id } = await listing('published', { location_visibility: 'approximate' }, fixtureAt(5000, 6000))
  const buyer = await user('buyer')
  const other = await user('buyer')
  const enquiry = await enquire(buyer.client, id)
  await enquire(other.client, id)
  const shown = async (client: SupabaseClient) => {
    const { data: plot } = await client.rpc('get_plot', { p_id: id }).throwOnError()
    // The true plot has four corners; the public shape is a circle of many points.
    expect(plot.geometry.coordinates[0].length === 5).toBe(plot.exact_shown)
    return plot.exact_shown as boolean
  }

  expect(await shown(buyer.client)).toBe(false)
  expect(await message(buyer.client.rpc('share_boundary', { p_id: enquiry, p_shared: true }))).toBe('not_allowed')
  expect(await thread(seller.client, enquiry)).toMatchObject({ listing_approximate: true, boundary_shared: false })

  await seller.client.rpc('share_boundary', { p_id: enquiry, p_shared: true }).throwOnError()
  expect(await shown(buyer.client)).toBe(true)
  for (const client of [anon(), other.client, (await demo('buyer')).client]) expect(await shown(client)).toBe(false)
  expect((await thread(buyer.client, enquiry)).messages.at(-1)).toMatchObject({ from: 'system', body: 'boundary_shared' })

  // Saying it twice adds no second note; taking it back hides the boundary again.
  await seller.client.rpc('share_boundary', { p_id: enquiry, p_shared: true }).throwOnError()
  expect((await thread(buyer.client, enquiry)).messages.filter((m: { from: string }) => m.from === 'system')).toHaveLength(1)
  await seller.client.rpc('share_boundary', { p_id: enquiry, p_shared: false }).throwOnError()
  expect(await shown(buyer.client)).toBe(false)
  expect((await thread(buyer.client, enquiry)).messages.at(-1).body).toBe('boundary_hidden')
})

test('a seller sees views, saves and enquiries for their own listings, without their own or demo visits', async () => {
  const { seller, id } = await listing('published', {}, fixtureAt(6000, 6000))
  const { id: draft } = await listing('draft', {}, fixtureAt(6500, 6000))
  const buyer = await user('buyer')
  const visitor = await demo('buyer')

  await anon().rpc('record_view', { p_id: id }).throwOnError()
  await anon().rpc('record_view', { p_id: id }).throwOnError()
  await buyer.client.rpc('record_view', { p_id: id }).throwOnError()
  await seller.client.rpc('record_view', { p_id: id }).throwOnError()
  await visitor.client.rpc('record_view', { p_id: id }).throwOnError()
  await anon().rpc('record_view', { p_id: draft }).throwOnError()
  await buyer.client.from('favourites').insert({ user_id: buyer.id, listing_id: id }).throwOnError()
  await visitor.client.from('favourites').insert({ user_id: visitor.id, listing_id: id }).throwOnError()
  await enquire(buyer.client, id)

  const { data: stats } = await seller.client.rpc('listing_stats').throwOnError()
  expect(stats).toMatchObject([{ id, title: details.title, status: 'published', views: 3, saves: 1, enquiries: 1 }])
  expect(stats[0].days).toHaveLength(30)
  expect(stats[0].days.at(-1)).toMatchObject({ views: 3, saves: 1, enquiries: 1 })
  expect((await seller.client.rpc('listing_stats', { p_days: 7 })).data[0].days).toHaveLength(7)
  expect((await seller.client.rpc('listing_stats', { p_days: 100000 })).data[0].days).toHaveLength(90)

  // A draft is not counted, other people get no numbers, and the counter table is closed.
  expect((await service.from('listing_views').select('*').eq('listing_id', draft)).data).toEqual([])
  expect((await buyer.client.rpc('listing_stats')).data).toEqual([])
  expect(JSON.stringify((await (await user('seller')).client.rpc('listing_stats')).data)).not.toContain(id)
  expect((await anon().rpc('listing_stats')).error).not.toBeNull()
  for (const client of [anon(), buyer.client, seller.client]) {
    expect((await client.from('listing_views').select('*')).error).not.toBeNull()
    expect((await client.from('listing_views').insert({ listing_id: id, views: 1000 })).error).not.toBeNull()
  }
})

test('the demo opens with its own fictional data for a seller and for a buyer', async () => {
  const seller = await demo('seller')
  const { data: listings } = await seller.client.rpc('my_listings').throwOnError()
  expect(listings).toHaveLength(3)
  expect(listings.every((l: { sandbox: boolean; status: string }) => l.sandbox && l.status === 'published')).toBe(true)
  const { data: stats } = await seller.client.rpc('listing_stats').throwOnError()
  expect(stats).toHaveLength(3)
  expect(stats.every((s: { views: number; saves: number }) => s.views > 0 && s.saves > 0)).toBe(true)
  expect(stats.reduce((sum: number, s: { enquiries: number }) => sum + s.enquiries, 0)).toBe(3)
  const enquiries = await mine(seller.client)
  expect(enquiries.map((e) => e.stage).sort()).toEqual(['new', 'offer', 'viewing'])
  expect(enquiries.every((e) => e.role === 'seller' && /\(demo buyer\)$/.test(e.other_name))).toBe(true)

  // The sample conversations work like real ones, and entering again copies nothing twice.
  const fresh = enquiries.find((e) => e.stage === 'new')!
  await seller.client.rpc('send_message', { p_enquiry: fresh.id, p_body: 'Yes, it is still available.' }).throwOnError()
  expect((await thread(seller.client, fresh.id)).stage).toBe('replied')
  await seller.client.rpc('enter_demo', { p_role: 'seller' }).throwOnError()
  expect((await seller.client.rpc('my_listings')).data).toHaveLength(3)
  expect(await mine(seller.client)).toHaveLength(3)

  // It all stays in this visitor's sandbox.
  const elsewhere = await demo('seller')
  expect(JSON.stringify(await mine(elsewhere.client))).not.toContain(fresh.id)
  expect((await anon().rpc('get_plot', { p_id: listings[0].id })).data).toBeNull()

  const buyer = await demo('buyer')
  expect((await buyer.client.rpc('my_favourites').throwOnError()).data).toHaveLength(2)
  expect((await buyer.client.rpc('my_saved_searches').throwOnError()).data).toMatchObject([{ name: 'Estremoz – Arraiolos', query: 'bbox=-8.2,38.5,-7.3,39' }])
  const [own] = await mine(buyer.client)
  expect(own).toMatchObject({ role: 'buyer', stage: 'viewing' })
  const sample = await thread(buyer.client, own.id)
  expect(sample.messages.map((m: { from: string }) => m.from)).toEqual(['me', 'other', 'system'])
  expect(sample.messages[2].body).toBe('demo_thread')
  await buyer.client.rpc('answer_viewing', { p_message: sample.messages[1].id, p_time: sample.messages[1].viewing_times[0] }).throwOnError()
  await buyer.client.rpc('enter_demo', { p_role: 'buyer' }).throwOnError()
  expect(await mine(buyer.client)).toHaveLength(1)
})

test('the export holds the caller’s data and nobody else’s', async () => {
  const { seller, id } = await listing('published', {}, fixtureAt(7000, 6000))
  const buyer = await user('buyer')
  const other = await user('buyer')
  await buyer.client.from('favourites').insert({ user_id: buyer.id, listing_id: id }).throwOnError()
  await buyer.client.rpc('save_search', { p_name: 'Mine', p_query: 'draw=1', p_area: fixtureAt(7000, 6000) }).throwOnError()
  const enquiry = await enquire(buyer.client, id)
  const secret = 'Only the other buyer and the seller read this.'
  await enquire(other.client, id, { message: secret })
  await buyer.client.rpc('report_listing', { p_id: id, p_reason: 'scam', p_details: 'Seen elsewhere' }).throwOnError()

  const { data: mineOnly } = await buyer.client.rpc('export_my_data').throwOnError()
  expect(mineOnly).toMatchObject({
    account: { id: buyer.id, email: buyer.email },
    profile: { id: buyer.id, role: 'buyer' },
    listings: [],
    favourites: [{ listing_id: id }],
    saved_searches: [{ name: 'Mine', query: 'draw=1' }],
    enquiries: [{ id: enquiry, my_role: 'buyer', messages: [{ from: 'me', body: answers.message }] }],
    reports: [{ listing_id: id, reason: 'scam', details: 'Seen elsewhere' }],
  })
  const text = JSON.stringify(mineOnly)
  for (const foreign of [other.id, other.email, seller.id, seller.email, secret]) expect(text).not.toContain(foreign)

  // The seller's export has the listing with its true boundary and both conversations, without the buyers' accounts.
  const { data: sellers } = await seller.client.rpc('export_my_data').throwOnError()
  expect(sellers.listings).toMatchObject([{ id, title: details.title, boundary: { type: 'Polygon' } }])
  expect(sellers.enquiries.map((e: { my_role: string }) => e.my_role)).toEqual(['seller', 'seller'])
  for (const foreign of [buyer.email, other.email]) expect(JSON.stringify(sellers)).not.toContain(foreign)
  expect((await anon().rpc('export_my_data')).error).not.toBeNull()
})

test('deleting an account removes everything that belonged to it and nothing else', async () => {
  const { seller, id } = await listing('published', {}, fixtureAt(8000, 6000))
  const buyer = await user('buyer')
  const stays = await user('buyer')
  await buyer.client.from('favourites').insert({ user_id: buyer.id, listing_id: id }).throwOnError()
  await stays.client.from('favourites').insert({ user_id: stays.id, listing_id: id }).throwOnError()
  await buyer.client.rpc('save_search', { p_name: 'Mine', p_query: '', p_area: fixturePolygon }).throwOnError()
  const enquiry = await enquire(buyer.client, id)
  const kept = await enquire(stays.client, id)
  await seller.client.rpc('send_message', { p_enquiry: enquiry, p_body: 'Hello' }).throwOnError()
  expect((await anon().rpc('delete_my_account')).error).not.toBeNull()

  await buyer.client.rpc('delete_my_account').throwOnError()
  expect((await service.auth.admin.getUserById(buyer.id)).data.user).toBeNull()
  expect((await service.from('profiles').select('id').eq('id', buyer.id)).data).toEqual([])
  expect((await service.from('favourites').select('listing_id').eq('user_id', buyer.id)).data).toEqual([])
  expect((await service.from('saved_searches').select('id').eq('user_id', buyer.id)).data).toEqual([])
  expect((await service.from('enquiries').select('id').eq('id', enquiry)).data).toEqual([])
  expect((await service.from('messages').select('id').eq('enquiry_id', enquiry)).data).toEqual([])
  // The log notes that an account was deleted, not whose.
  const { data: log } = await service.from('audit_log').select('*').eq('action', 'account.delete').order('id', { ascending: false }).limit(20)
  expect(log!.length).toBeGreaterThan(0)
  expect(JSON.stringify(log)).not.toContain(buyer.id)
  // The seller, the listing and the other buyer's conversation are untouched.
  expect((await mine(seller.client)).map((e) => e.id)).toEqual([kept])
  expect((await anon().rpc('get_plot', { p_id: id })).data).not.toBeNull()

  // When the seller goes, the listing goes too, and with it what others had attached to it.
  await seller.client.rpc('delete_my_account').throwOnError()
  expect((await anon().rpc('get_plot', { p_id: id })).data).toBeNull()
  expect(await mine(stays.client)).toEqual([])
  expect((await stays.client.from('favourites').select('listing_id')).data).toEqual([])
  expect((await service.from('profiles').select('id').eq('id', stays.id)).data).toEqual([{ id: stays.id }])
})
