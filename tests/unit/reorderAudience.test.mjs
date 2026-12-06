import { test } from 'node:test'
import assert from 'node:assert/strict'
import { digest } from '../../supabase/functions/_shared/emailHealth.js'
import { buildReorderAudience, canonicalReorderEmail, reorderContactGapStart, REORDER_WAIT_MS } from '../../supabase/functions/_shared/reorderAudience.js'

const now = Date.parse('2026-12-05T23:00:00Z')
const email = 'buyer@example.test'
const orderId = '10000000-0000-4000-8000-000000000001'
const order = (patch = {}) => ({ id: orderId, email, name: 'Alex Buyer', company: 'Fixture Fleet', phone: '7135550123', payment_status: 'paid', status: 'delivered', shipping_address: { country: 'US' }, created_at: new Date(now - REORDER_WAIT_MS).toISOString(), ...patch })
const fixture = (patch = {}) => ({ orders: [order()], subscribers: [{ id: 'subscriber1', email, status: 'active', confirmed: true, source: 'footer', unsubscribed_at: null }], providerContacts: [{ id: 'contact1', email, unsubscribed: false }], suppressions: [], attempts: [], receipts: [], holds: [], ...patch })
const reasons = result => result.excluded.flatMap(row => row.reasons)

test('the exact 60-day boundary qualifies, recent or additional paid orders reset the wait', async () => {
  const result = await buildReorderAudience(fixture(), now)
  assert.equal(result.eligible.length, 1)
  assert.equal(result.eligible[0].orderId, orderId)
  assert.equal(result.eligible[0].dedupeKey, await digest(`dsc-reorder/v1/${orderId}/${await digest(email)}`))
  const recent = await buildReorderAudience(fixture({ orders: [order(), order({ id: 'order2', created_at: new Date(now - REORDER_WAIT_MS + 1).toISOString() })] }), now)
  assert.ok(reasons(recent).includes('paid_order_within_60_days'))
  assert.equal(recent.eligible.length, 0)
})

test('pending checkout, undelivered paid order, refund and unknown delivery country are held', async () => {
  for (const [patch, reason] of [
    [{ status: 'shipped' }, 'paid_order_not_delivered'],
    [{ shipping_address: {} }, 'destination_unknown_or_non_us'],
    [{ refunded_at: '2026-12-01T12:00:00Z' }, 'refund_or_dispute_review'],
  ]) assert.ok(reasons(await buildReorderAudience(fixture({ orders: [order(patch)] }), now)).includes(reason))
  const pending = order({ id: 'pending', payment_status: 'pending', status: 'pending', created_at: '2026-12-04T01:00:00Z' })
  assert.ok(reasons(await buildReorderAudience(fixture({ orders: [order(), pending] }), now)).includes('recent_unpaid_checkout'))
  const future = await buildReorderAudience(fixture({ orders: [order({ created_at: '2026-12-06T01:00:00Z' })] }), now)
  assert.ok(reasons(future).includes('order_history_review'))
})

test('only confirmed genuine signup sources qualify; purchase imports are not consent', async () => {
  for (const source of ['footer', 'homepage', 'exit_intent', 'blog-inline', 'checkout_optin_v1']) {
    const data = fixture(); data.subscribers[0].source = source
    assert.equal((await buildReorderAudience(data, now)).eligible.length, 1)
  }
  for (const patch of [{ source: 'customer-import' }, { source: 'checkout' }, { confirmed: false }, { status: 'purged' }, { status: 'pending' }]) {
    const data = fixture(); Object.assign(data.subscribers[0], patch)
    assert.ok(reasons(await buildReorderAudience(data, now)).includes('marketing_permission_unverified'))
  }
})

test('actual opt-outs and provider suppressions apply across Gmail aliases, without duplicate recipients', async () => {
  assert.equal(canonicalReorderEmail(' Foo.Bar+truck@googlemail.com '), 'foobar@gmail.com')
  const data = fixture({ orders: [order({ email: 'foo.bar+truck@gmail.com' }), order({ id: 'older', email: 'foobar@gmail.com', created_at: '2026-03-01T00:00:00Z' })], subscribers: [{ id: 's', email: 'foobar@gmail.com', status: 'active', confirmed: true, source: 'checkout_optin_v1' }], providerContacts: [{ id: 'c', email: 'foobar@gmail.com', unsubscribed: false }] })
  const result = await buildReorderAudience(data, now)
  assert.equal(result.eligible.length, 1)
  assert.equal(result.eligible[0].email, 'foobar@gmail.com')
  assert.equal(result.eligible[0].orderId, orderId)
  assert.equal(result.counts.deduplicatedAliases, 1)
  data.subscribers.push({ id: 's2', email: 'foo.bar+other@gmail.com', status: 'unsubscribed' })
  assert.ok(reasons(await buildReorderAudience(data, now)).includes('unsubscribed'))
  data.subscribers.pop(); data.suppressions.push({ email: 'foo.bar+blocked@gmail.com' })
  assert.ok(reasons(await buildReorderAudience(data, now)).includes('provider_suppressed'))
})

test('a new paid alias matched by phone, full name or business cannot leave an old buyer eligible', async () => {
  for (const match of ['phone', 'name', 'company']) {
    const alias = order({ id: 'alias', email: 'new-address@example.test', name: 'Other Person', phone: '8325550123', company: 'Other Fleet', created_at: '2026-12-04T00:00:00Z' })
    alias[match] = order()[match]
    const result = await buildReorderAudience(fixture({ orders: [order(), alias] }), now)
    assert.equal(result.eligible.length, 0)
    assert.ok(reasons(result).includes('alias_identity_review'))
    assert.ok(reasons(result).includes('paid_order_within_60_days'))
    assert.equal(result.excluded.length, 2)
  }
})

test('recent contact uses seven complete Chicago dates, including daylight-saving boundaries', async () => {
  assert.equal(new Date(reorderContactGapStart(now)).toISOString(), '2026-11-28T06:00:00.000Z')
  assert.equal(new Date(reorderContactGapStart(Date.parse('2026-11-08T23:00:00Z'))).toISOString(), '2026-11-01T05:00:00.000Z')
  assert.equal(new Date(reorderContactGapStart(Date.parse('2026-03-15T23:00:00Z'))).toISOString(), '2026-03-08T06:00:00.000Z')
  const data = fixture({ receipts: [{ email, campaign_id: 22, cycle: 1, sent_at: '2026-11-28T06:00:00Z' }] })
  assert.ok(reasons(await buildReorderAudience(data, now)).includes('recent_marketing_contact'))
  data.receipts[0].sent_at = '2026-11-28T05:59:59.999Z'
  assert.equal((await buildReorderAudience(data, now)).eligible.length, 1)
})

test('accepted, pending, uncertain and rejected per-order attempts permanently hold the same order cycle', async () => {
  for (const status of ['accepted', 'pending', 'uncertain', 'rejected']) {
    const data = fixture({ attempts: [{ automation: 'customer-reorder', entity_id: orderId, dedupe_key: await digest('old-key'), status, started_at: '2026-03-01T00:00:00Z' }] })
    assert.ok(reasons(await buildReorderAudience(data, now)).includes('order_cycle_attempt_exists'))
  }
  const data = fixture({ orders: [order({ reorder_reminder_sent_at: '2026-07-01T00:00:00Z' })] })
  assert.ok(reasons(await buildReorderAudience(data, now)).includes('order_cycle_already_contacted'))
  const newCycle = fixture({ orders: [order({ id: 'older', created_at: '2026-03-01T00:00:00Z', reorder_reminder_sent_at: '2026-07-01T00:00:00Z' }), order()], attempts: [{ automation: 'customer-reorder', entity_id: 'older', dedupe_key: await digest('old-cycle'), status: 'accepted', started_at: '2026-07-01T00:00:00Z' }] })
  assert.equal((await buildReorderAudience(newCycle, now)).eligible.length, 1)
})

test('legacy campaign attempt survives missing receipt, and old-order automated contacts still enforce the recent gap', async () => {
  const key = await digest(JSON.stringify(['send-marketing-email', '22', [1, await digest(email)]]))
  const data = fixture({ attempts: [{ automation: 'send-marketing-email', entity_id: '22', dedupe_key: key, status: 'uncertain', started_at: '2026-12-04T00:00:00Z' }] })
  assert.ok(reasons(await buildReorderAudience(data, now)).includes('recent_marketing_attempt'))
  const old = order({ id: 'older', created_at: '2026-01-01T00:00:00Z', testimonial_request_sent_at: '2026-12-04T00:00:00Z' })
  assert.ok(reasons(await buildReorderAudience(fixture({ orders: [order(), old] }), now)).includes('recent_customer_contact'))
})

test('explicit review holds use only hashes and provider state must be complete', async () => {
  const data = fixture({ holds: [{ email_hash: await digest(email), reason: 'external_refund_review', is_active: true }] })
  assert.ok(reasons(await buildReorderAudience(data, now)).includes('manual_review_hold'))
  data.holds[0].is_active = false
  assert.equal((await buildReorderAudience(data, now)).eligible.length, 1)
  data.providerContacts[0].unsubscribed = true
  assert.ok(reasons(await buildReorderAudience(data, now)).includes('provider_unsubscribed'))
  data.providerContacts = []
  const optedInWithoutProviderContact = await buildReorderAudience(data, now)
  assert.equal(optedInWithoutProviderContact.eligible.length, 1)
  assert.equal(optedInWithoutProviderContact.eligible[0].contactId, null)
})

test('missing or malformed source collections fail closed instead of producing a partial audience', async () => {
  for (const key of Object.keys(fixture())) {
    const data = fixture(); delete data[key]
    await assert.rejects(buildReorderAudience(data, now), /unavailable/)
  }
  for (const patch of [{ providerContacts: [{ email, id: 'c' }] }, { receipts: [{ email, sent_at: 'not-a-date' }] }, { holds: [{ email_hash: await digest(email), reason: 'review' }] }, { attempts: [{ status: 'accepted' }] }]) {
    await assert.rejects(buildReorderAudience(fixture(patch), now), /unavailable/)
  }
})
