import { expect, test } from 'vitest'
import { anon, demo, service, user } from './helpers'

test('sign-up can choose buyer or seller, never admin', async () => {
  const client = anon()
  const { data } = await client.auth.signUp({
    email: `db-${crypto.randomUUID()}@example.com`,
    password: 'correct horse battery 9',
    options: { data: { role: 'admin', display_name: 'Mallory' } },
  })
  const { data: profile } = await service.from('profiles').select('role').eq('id', data.user!.id).single()
  expect(profile!.role).toBe('buyer')
})

test('a user cannot change their own role or demo flag', async () => {
  const { client, id } = await user('buyer')
  const { error } = await client.from('profiles').update({ role: 'admin' }).eq('id', id)
  expect(error).not.toBeNull()
  expect((await client.from('profiles').update({ is_demo: true }).eq('id', id)).error).not.toBeNull()
  // …but may change their own name.
  await client.from('profiles').update({ display_name: 'New name' }).eq('id', id).throwOnError()
  const { data } = await service.from('profiles').select('role, is_demo, display_name').eq('id', id).single()
  expect(data).toEqual({ role: 'buyer', is_demo: false, display_name: 'New name' })
})

test('profiles are private: no anonymous reads, no reading or changing other users', async () => {
  const a = await user('buyer')
  const b = await user('seller')
  expect((await anon().from('profiles').select('id')).data ?? []).toEqual([])
  expect((await a.client.from('profiles').select('id')).data).toEqual([{ id: a.id }])
  await a.client.from('profiles').update({ display_name: 'hacked' }).eq('id', b.id)
  const { data } = await service.from('profiles').select('display_name').eq('id', b.id).single()
  expect(data!.display_name).toBe('Test seller')
})

test('the demo sandbox is only for anonymous accounts, and each visitor gets their own', async () => {
  const real = await user('buyer')
  expect((await real.client.rpc('enter_demo', { p_role: 'seller' })).error).not.toBeNull()
  expect((await anon().rpc('enter_demo', { p_role: 'seller' })).error).not.toBeNull()

  const one = await demo('seller')
  const two = await demo('buyer')
  expect(one.id).not.toBe(two.id)
  const { data } = await one.client.from('profiles').select('id, role, is_demo')
  expect(data).toEqual([{ id: one.id, role: 'seller', is_demo: true }])
})

test('sandboxes past the age limit are purged, newer ones are kept', async () => {
  const old = await demo('buyer')
  // Age limit of zero: everything that exists right now is "old".
  await service.rpc('purge_demo_sandboxes', { p_older_than: '0 seconds' }).throwOnError()
  const fresh = await demo('buyer')
  await service.rpc('purge_demo_sandboxes').throwOnError() // the scheduled call: 24 hours
  const { data } = await service.from('profiles').select('id').in('id', [old.id, fresh.id])
  expect(data).toEqual([{ id: fresh.id }])
  // Visitors cannot trigger the purge themselves.
  expect((await fresh.client.rpc('purge_demo_sandboxes', { p_older_than: '0 seconds' })).error).not.toBeNull()
})

test('the audit log cannot be read or written by ordinary users', async () => {
  const { client } = await user('seller')
  expect((await client.from('audit_log').select('id')).data ?? []).toEqual([])
  expect((await client.from('audit_log').insert({ action: 'x', entity: 'y' })).error).not.toBeNull()
})
