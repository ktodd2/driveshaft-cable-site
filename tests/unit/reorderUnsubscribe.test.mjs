import { test } from 'node:test'
import assert from 'node:assert/strict'
import { digest } from '../../supabase/functions/_shared/emailHealth.js'
import { createReorderUnsubscribeHandler } from '../../supabase/functions/_shared/reorderUnsubscribe.js'

const token = 'a'.repeat(64)
const now = Date.parse('2026-12-05T23:00:00Z')
const initialOptOut = '2026-01-02T03:04:05Z'
const primary = 'first.last@gmail.com'
const aliases = [primary, 'firstlast+updates@googlemail.com', 'first.last+orders@gmail.com', 'firstlast+news@gmail.com']
function database(tables, events = []) {
  let nextId = 0
  const failures = new Map()
  const db = { tables, failures, events, from(table) {
    let action = 'select', change, options, filters = []
    const query = {
      select() { return this },
      order() { return this },
      eq(key, value) { filters.push([key, value]); return this },
      update(value) { action = 'update'; change = value; return this },
      upsert(value, opts) { action = 'upsert'; change = value; options = opts; return this },
      async range(start, end) { return run(start, end) },
      async maybeSingle() {
        const result = await run()
        if (result.error) return result
        return result.data.length > 1 ? { error: { message: 'multiple' } } : { data: result.data[0] || null, error: null }
      },
      then(resolve, reject) { return run().then(resolve, reject) },
    }
    async function run(start, end) {
      events.push({ table, action })
      const failure = failures.get(`${table}:${action}`)
      if (failure) return { data: null, error: { message: failure } }
      const source = tables[table] || []
      const matching = source.filter(row => filters.every(([key, value]) => row[key] === value))
      if (action === 'update') {
        for (const row of matching) Object.assign(row, structuredClone(change))
        return { data: matching.map(row => structuredClone(row)), error: null }
      }
      if (action === 'upsert') {
        assert.deepEqual(options, { onConflict: 'email', ignoreDuplicates: true })
        if (!source.some(row => row.email === change.email)) source.push({ id: `tombstone${++nextId}`, ...structuredClone(change) })
        return { data: null, error: null }
      }
      const selected = start == null ? matching : matching.slice(start, end + 1)
      return { data: structuredClone(selected), error: null }
    }
    return query
  } }
  return db
}
async function fixture() {
  const tokenHash = await digest(token), events = []
  const tables = {
    marketing_unsubscribe_links: [{ token_hash: tokenHash, subscriber_id: 'primary', provider_sync_status: 'pending', provider_sync_pending: [], unsubscribed_at: null }],
    newsletter_subscribers: [
      { id: 'primary', email: primary, source: 'footer', confirmed: true, confirmed_at: '2026-01-01T00:00:00Z', status: 'active', unsubscribed_at: null },
      { id: 'old-alias', email: aliases[1], source: 'checkout_optin_v1', confirmed: true, confirmed_at: '2026-02-01T00:00:00Z', status: 'unsubscribed', unsubscribed_at: initialOptOut },
      { id: 'unrelated', email: 'another@example.test', name: 'Same Person', company: 'Same Fleet', phone: '7135550123', source: 'footer', confirmed: true, status: 'active', unsubscribed_at: null },
    ],
    orders: [
      { id: 'o1', email: aliases[2] },
      { id: 'o2', email: 'another@example.test', name: 'Same Person', company: 'Same Fleet', phone: '7135550123' },
    ],
  }
  const db = database(tables, events)
  const state = {
    providerContacts: aliases.concat('another@example.test').map((email, index) => ({ id: `contact${index}`, email, unsubscribed: false, company: 'Same Fleet', phone: '7135550123' })),
    suppressions: [],
  }
  const provider = {
    stateCalls: 0, calls: [], failures: new Set(), failState: false,
    async state() { this.stateCalls++; events.push({ provider: 'state' }); if (this.failState) throw Error('provider unavailable'); return structuredClone(state) },
    async unsubscribe(email) { events.push({ provider: 'unsubscribe', email }); this.calls.push(email); if (this.failures.has(email)) return false; const contact = state.providerContacts.find(row => row.email === email); if (contact) contact.unsubscribed = true; return true },
  }
  const handler = createReorderUnsubscribeHandler({ db, provider, clock: () => now })
  return { db, tables, provider, state, events, handler, tokenHash }
}
const request = (value = token) => new Request('https://fixture.test/customer-reorder-unsubscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: value }) })
async function result(handler, req = request()) { const response = await handler(req); return { response, body: await response.json() } }

test('GET and invalid capabilities cannot read identities or change subscriptions', async () => {
  const f = await fixture()
  assert.equal((await f.handler(new Request('https://fixture.test/customer-reorder-unsubscribe?token=' + token))).status, 405)
  for (const req of [request('short'), new Request('https://fixture.test/customer-reorder-unsubscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{broken' }), new Request('https://fixture.test/customer-reorder-unsubscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, email: 'another@example.test' }) })]) assert.equal((await f.handler(req)).status, 400)
  assert.equal(f.events.length, 0)
  assert.equal(f.provider.stateCalls, 0)
  const unknown = await result(f.handler, request('b'.repeat(64)))
  assert.equal(unknown.response.status, 400)
  assert.ok(f.events.every(event => event.table === 'marketing_unsubscribe_links' && event.action === 'select'))
  assert.equal(f.tables.newsletter_subscribers[0].status, 'active')
})

test('known Gmail aliases opt out globally, creating tombstones without altering consent evidence or another customer', async () => {
  const f = await fixture()
  const before = structuredClone(f.tables.newsletter_subscribers)
  const { response, body } = await result(f.handler)
  assert.equal(response.status, 200)
  assert.deepEqual(body, { success: true, providerSync: 'complete' })
  assert.deepEqual(f.provider.calls.sort(), [...aliases].sort())
  for (const address of aliases) assert.equal(f.tables.newsletter_subscribers.find(row => row.email === address)?.status, 'unsubscribed')
  for (const original of before.slice(0, 2)) {
    const after = f.tables.newsletter_subscribers.find(row => row.id === original.id)
    assert.equal(after.source, original.source)
    assert.equal(after.confirmed, original.confirmed)
    assert.equal(after.confirmed_at, original.confirmed_at)
  }
  assert.equal(f.tables.newsletter_subscribers.find(row => row.id === 'old-alias').unsubscribed_at, initialOptOut)
  assert.deepEqual(f.tables.newsletter_subscribers.find(row => row.id === 'unrelated'), before[2])
  for (const address of [aliases[2], aliases[3]]) {
    const row = f.tables.newsletter_subscribers.find(row => row.email === address)
    assert.equal(row.source, 'unsubscribe')
    assert.equal(row.confirmed, false)
  }
  const link = f.tables.marketing_unsubscribe_links[0]
  assert.equal(link.provider_sync_status, 'complete')
  assert.deepEqual(link.provider_sync_pending, [])
  assert.equal(link.unsubscribed_at, new Date(now).toISOString())
  assert.ok(!JSON.stringify(body).includes('@'))
  assert.ok(!JSON.stringify(f.tables).includes(token), 'raw capabilities are never persisted')
  const readAt = f.events.findIndex(event => event.provider === 'state')
  const firstWrites = f.events.slice(0, readAt).filter(event => event.action === 'update' || event.action === 'upsert')
  assert.ok(firstWrites.some(event => event.table === 'newsletter_subscribers'))
  assert.ok(firstWrites.some(event => event.table === 'marketing_unsubscribe_links'))
})

test('provider read failure preserves database opt-outs and a durable pending retry list', async () => {
  const f = await fixture(); f.provider.failState = true
  const { response, body } = await result(f.handler)
  assert.equal(response.status, 200)
  assert.deepEqual(body, { success: true, providerSync: 'pending' })
  for (const address of aliases.slice(0, 3)) assert.equal(f.tables.newsletter_subscribers.find(row => row.email === address)?.status, 'unsubscribed')
  assert.deepEqual(f.provider.calls, [])
  assert.deepEqual(f.tables.marketing_unsubscribe_links[0].provider_sync_pending, aliases.slice(0, 3).sort())
  assert.equal(f.tables.marketing_unsubscribe_links[0].provider_sync_status, 'pending')
})

test('partial provider failure retains remaining addresses and a later retry completes without consent changes', async () => {
  const f = await fixture(); f.provider.failures.add(aliases[3])
  const first = await result(f.handler)
  assert.deepEqual(first.body, { success: true, providerSync: 'pending' })
  assert.deepEqual(f.tables.marketing_unsubscribe_links[0].provider_sync_pending, [aliases[3]])
  const snapshot = structuredClone(f.tables.newsletter_subscribers)
  f.provider.failures.clear(); f.provider.calls.length = 0
  const retry = await result(f.handler)
  assert.deepEqual(retry.body, { success: true, providerSync: 'complete' })
  assert.deepEqual(f.tables.marketing_unsubscribe_links[0].provider_sync_pending, [])
  assert.deepEqual(f.tables.newsletter_subscribers, snapshot)
  assert.deepEqual(f.provider.calls, [aliases[3]], 'retry targets the remaining failed address, not already synced contacts')
})

test('RFC8058 form POST uses the same unsubscribe-only capability and does not accept caller-selected addresses', async () => {
  const f = await fixture()
  const req = new Request('https://fixture.test/customer-reorder-unsubscribe?token=' + token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' }, body: 'List-Unsubscribe=One-Click' })
  assert.equal((await result(f.handler, req)).body.providerSync, 'complete')
  const other = await fixture()
  const wrong = new Request('https://fixture.test/customer-reorder-unsubscribe?token=' + token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click&email=another%40example.test' })
  assert.equal((await other.handler(wrong)).status, 400)
  assert.equal(other.events.length, 0)
})

test('database pagination is complete before provider access; failed reads or writes cannot claim success', async () => {
  const f = await fixture()
  for (let i = 0; i < 1000; i++) f.tables.orders.push({ id: `other${String(i).padStart(4, '0')}`, email: `other${i}@example.test` })
  const last = 'firstlast+last@gmail.com'; f.tables.orders.push({ id: 'zzzz', email: last })
  assert.equal((await result(f.handler)).body.providerSync, 'complete')
  assert.ok(f.provider.calls.includes(last))
  const failedRead = await fixture(); failedRead.db.failures.set('orders:select', 'private details')
  assert.equal((await failedRead.handler(request())).status, 503)
  assert.equal(failedRead.provider.stateCalls, 0)
  const failedWrite = await fixture(); failedWrite.db.failures.set('newsletter_subscribers:update', 'private details')
  const failure = await result(failedWrite.handler)
  assert.equal(failure.response.status, 503)
  assert.equal(failedWrite.provider.stateCalls, 0)
  assert.ok(!JSON.stringify(failure.body).includes('private details'))
})

test('non-Gmail plus addressing is not inferred as an alias, nor are phone or company matches', async () => {
  const f = await fixture()
  f.tables.newsletter_subscribers[0].email = 'buyer@example.test'
  f.tables.orders.push({ id: 'plus', email: 'buyer+other@example.test', company: 'Same Fleet', phone: '7135550123' })
  f.state.providerContacts.push({ id: 'plus', email: 'buyer+other@example.test', unsubscribed: false })
  assert.deepEqual((await result(f.handler)).body, { success: true, providerSync: 'complete' })
  assert.deepEqual(f.provider.calls, ['buyer@example.test'])
  assert.ok(!f.tables.newsletter_subscribers.some(row => row.email === 'buyer+other@example.test'))
})

test('a racing signup is opted out without losing its affirmative signup metadata', async () => {
  const f = await fixture()
  const originalFrom = f.db.from
  let raced = false
  f.db.from = table => {
    const query = originalFrom(table)
    const upsert = query.upsert
    query.upsert = function (row, options) {
      if (table === 'newsletter_subscribers' && row.email === aliases[2] && !raced) {
        raced = true
        f.tables.newsletter_subscribers.push({ id: 'racing', email: row.email, source: 'checkout_optin_v1', confirmed: true, confirmed_at: '2026-12-05T22:59:00Z', status: 'active', unsubscribed_at: null })
      }
      return upsert.call(this, row, options)
    }
    return query
  }
  assert.equal((await result(f.handler)).body.providerSync, 'complete')
  const row = f.tables.newsletter_subscribers.find(row => row.id === 'racing')
  assert.equal(row.status, 'unsubscribed')
  assert.equal(row.source, 'checkout_optin_v1')
  assert.equal(row.confirmed, true)
  assert.equal(row.confirmed_at, '2026-12-05T22:59:00Z')
})


test('retry includes newly discovered active provider aliases while leaving completed addresses alone', async () => {
  const f = await fixture(); f.provider.failures.add(aliases[3])
  assert.equal((await result(f.handler)).body.providerSync, 'pending')
  f.provider.failures.clear(); f.provider.calls.length = 0
  const added = 'firstlast+newer@gmail.com'
  f.state.providerContacts.push({ id: 'added', email: added, unsubscribed: false })
  assert.equal((await result(f.handler)).body.providerSync, 'complete')
  assert.deepEqual(f.provider.calls, [aliases[3], added])
  const tombstone = f.tables.newsletter_subscribers.find(row => row.email === added)
  assert.equal(tombstone.status, 'unsubscribed')
  assert.equal(tombstone.confirmed, false)
})
