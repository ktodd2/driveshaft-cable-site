import { digest } from './emailHealth.js'

export const REORDER_WAIT_MS = 60 * 86400000
export const REORDER_CONSENT_SOURCES = new Set(['footer', 'homepage', 'exit_intent', 'blog-inline', 'checkout_optin_v1'])
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const HEX = /^[a-f0-9]{64}$/
const text = value => typeof value === 'string' ? value.trim() : ''
const lower = value => text(value).toLowerCase()
const validEmail = value => EMAIL.test(lower(value))
const time = value => value == null || value === '' ? null : Date.parse(value)
const isPaid = order => lower(order.payment_status) === 'paid'
const ignoredTest = order => order.is_test === true || order.test_mode === true || order.livemode === false
const orderPhone = order => {
  let value = text(order.phone).replace(/\D/g, '')
  if (value.length === 11 && value.startsWith('1')) value = value.slice(1)
  return value.length >= 7 ? value : ''
}
const words = value => lower(value).replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim()
const person = value => {
  const name = words(value)
  return name.length >= 6 && name.split(' ').length >= 2 ? name : ''
}
const company = value => {
  const name = words(value)
  return name.length >= 4 && !['none', 'n a', 'towing', 'towing and recovery', 'unknown', 'self', 'company'].includes(name) ? name : ''
}

export function canonicalReorderEmail(value) {
  const email = lower(value)
  if (!EMAIL.test(email)) return ''
  const [local, domain] = email.split('@')
  return ['gmail.com', 'googlemail.com'].includes(domain)
    ? `${local.split('+')[0].replace(/\./g, '')}@gmail.com`
    : email
}

const chicagoClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})
function chicagoParts(epoch) {
  return Object.fromEntries(chicagoClock.formatToParts(new Date(epoch)).filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]))
}
// Previous seven full Chicago calendar dates plus the current date. Iterative
// conversion keeps the boundary correct on both daylight-saving transitions.
export function reorderContactGapStart(now = Date.now()) {
  if (!Number.isFinite(now)) throw Error('Reorder clock unavailable')
  const current = chicagoParts(now)
  const desired = Date.UTC(current.year, current.month - 1, current.day - 7)
  let guess = desired + 6 * 3600000
  for (let i = 0; i < 3; i++) {
    const seen = chicagoParts(guess)
    const actual = Date.UTC(seen.year, seen.month - 1, seen.day, seen.hour, seen.minute, seen.second)
    guess += desired - actual
  }
  return guess
}

function validateSources(input) {
  if (!input || typeof input !== 'object') throw Error('Reorder audience unavailable')
  for (const field of ['orders', 'subscribers', 'providerContacts', 'suppressions', 'attempts', 'receipts', 'holds']) {
    if (!Array.isArray(input[field]) || input[field].some(row => !row || typeof row !== 'object' || Array.isArray(row))) throw Error(`Reorder ${field} unavailable`)
  }
  for (const row of input.providerContacts) if (!text(row.email) || !text(row.id) || typeof row.unsubscribed !== 'boolean') throw Error('Reorder provider preferences unavailable')
  for (const row of input.suppressions) if (!text(row.email)) throw Error('Reorder suppressions unavailable')
  for (const row of input.receipts) if (!text(row.email) || !Number.isFinite(time(row.sent_at))) throw Error('Reorder contact history unavailable')
  for (const row of input.attempts) {
    if (!text(row.automation) || !text(String(row.entity_id ?? '')) || !HEX.test(row.dedupe_key || '') ||
      !['pending', 'accepted', 'rejected', 'uncertain'].includes(row.status) || !Number.isFinite(time(row.started_at))) throw Error('Reorder attempt history unavailable')
  }
  for (const row of input.holds) if (!HEX.test(row.email_hash || '') || typeof row.is_active !== 'boolean' || !text(row.reason)) throw Error('Reorder review holds unavailable')
}

function groupedOrders(orders) {
  const nodes = orders.map((order, index) => ({ order, index, parent: index }))
  const find = index => {
    let root = index
    while (nodes[root].parent !== root) root = nodes[root].parent
    while (nodes[index].parent !== index) { const next = nodes[index].parent; nodes[index].parent = root; index = next }
    return root
  }
  const seen = new Map()
  for (const node of nodes) {
    const order = node.order
    const keys = [
      canonicalReorderEmail(order.email) && `email:${canonicalReorderEmail(order.email)}`,
      orderPhone(order) && `phone:${orderPhone(order)}`,
      person(order.name) && `name:${person(order.name)}`,
      company(order.company) && `company:${company(order.company)}`,
    ].filter(Boolean)
    for (const key of keys) {
      if (seen.has(key)) nodes[find(node.index)].parent = find(seen.get(key))
      else seen.set(key, node.index)
    }
  }
  const groups = new Map()
  for (const node of nodes) {
    const key = find(node.index)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(node.order)
  }
  return [...groups.values()]
}

function hasRefundOrDispute(order) {
  return Boolean(order.refunded_at || Number(order.refunded_amount_cents) > 0 ||
    ['refunded', 'disputed', 'chargeback'].includes(lower(order.payment_status)) ||
    ['refunded', 'disputed', 'chargeback'].includes(lower(order.status)))
}

/** Pure policy, supplied complete sources only. No reads, writes or sends. */
export async function buildReorderAudience(input, now = Date.now()) {
  validateSources(input)
  if (!Number.isFinite(now)) throw Error('Reorder clock unavailable')
  const { orders, subscribers, providerContacts, suppressions, attempts, receipts, holds } = input
  const gapStart = reorderContactGapStart(now)
  const hashes = new Map()
  const hash = async value => { if (!hashes.has(value)) hashes.set(value, await digest(value)); return hashes.get(value) }
  const eligible = [], excluded = []
  const reasonCounts = {}
  // Reconstruct the existing marketing sender's per-recipient attempt identities
  // so a missing receipt after provider acceptance cannot permit another send.
  const legacyReferences = new Map()
  for (const attempt of attempts.filter(row => row.automation === 'send-marketing-email' && time(row.started_at) >= gapStart)) {
    const key = String(attempt.entity_id)
    if (!legacyReferences.has(key)) legacyReferences.set(key, new Set([1]))
    for (const receipt of receipts) if (String(receipt.campaign_id) === key && Number.isSafeInteger(receipt.cycle) && receipt.cycle > 0) legacyReferences.get(key).add(receipt.cycle)
  }
  const recentAttemptKeys = new Set(attempts.filter(row => time(row.started_at) >= gapStart).map(row => row.dedupe_key))

  for (const related of groupedOrders(orders.filter(order => !ignoredTest(order)))) {
    const paid = related.filter(isPaid)
    if (!paid.length) continue
    const reasons = new Set()
    const paidEmails = [...new Set(paid.map(order => lower(order.email)))].sort()
    const canonicalEmails = new Set(related.map(order => canonicalReorderEmail(order.email)).filter(Boolean))
    if (canonicalEmails.size > 1) reasons.add('alias_identity_review')
    if (paid.some(order => !validEmail(order.email))) reasons.add('invalid_email')
    if (paid.some(order => !text(order.id) || !Number.isFinite(time(order.created_at)) || time(order.created_at) > now + 60000)) reasons.add('order_history_review')
    paid.sort((a, b) => (time(b.created_at) || 0) - (time(a.created_at) || 0) || text(a.id).localeCompare(text(b.id)))
    const latest = paid[0]
    const primary = lower(latest.email)
    const allEmails = [...new Set([...related.map(order => lower(order.email)).filter(validEmail), ...paidEmails.filter(validEmail)])]
    const matchesIdentity = row => canonicalEmails.has(canonicalReorderEmail(row.email))
    const preferences = subscribers.filter(matchesIdentity)
    const contacts = providerContacts.filter(matchesIdentity)
    const identityEmails = [...new Set([...allEmails, ...preferences.map(row => lower(row.email)), ...contacts.map(row => lower(row.email))].filter(validEmail))]
    const signedUp = preferences.filter(row => row.status === 'active' && row.confirmed === true &&
      !row.unsubscribed_at && REORDER_CONSENT_SOURCES.has(row.source) && text(row.id))
    // Send to the address that actually subscribed, preferring the latest order's
    // exact email. Gmail aliases do not create extra recipients or new order cycles.
    signedUp.sort((a, b) => Number(lower(b.email) === primary) - Number(lower(a.email) === primary) || lower(a.email).localeCompare(lower(b.email)))
    const subscriber = signedUp[0]
    const email = subscriber ? lower(subscriber.email) : primary
    if (!subscriber) reasons.add('marketing_permission_unverified')
    if (preferences.some(row => row.status === 'unsubscribed' || row.unsubscribed_at)) reasons.add('unsubscribed')
    if (contacts.some(row => row.unsubscribed)) reasons.add('provider_unsubscribed')
    if (suppressions.some(matchesIdentity)) reasons.add('provider_suppressed')
    const contact = contacts.find(row => lower(row.email) === email && row.unsubscribed === false)
    const created = time(latest.created_at)
    if (!Number.isFinite(created) || now - created < REORDER_WAIT_MS) reasons.add('paid_order_within_60_days')
    if (paid.some(order => order.status !== 'delivered')) reasons.add('paid_order_not_delivered')
    if (!latest.shipping_address || lower(latest.shipping_address.country) !== 'us') reasons.add('destination_unknown_or_non_us')
    if (related.some(hasRefundOrDispute)) reasons.add('refund_or_dispute_review')
    if (related.some(order => !isPaid(order) && !['cancelled', 'canceled'].includes(lower(order.status)) && Number.isFinite(time(order.created_at)) && time(order.created_at) >= gapStart)) reasons.add('recent_unpaid_checkout')
    const relatedIds = new Set(related.map(order => String(order.id)))
    if (attempts.some(row => relatedIds.has(String(row.entity_id)) && time(row.started_at) >= gapStart)) reasons.add('recent_email_attempt')
    if (receipts.some(row => matchesIdentity(row) && time(row.sent_at) >= gapStart)) reasons.add('recent_marketing_contact')
    for (const order of related) for (const field of ['reorder_reminder_sent_at', 'winback_email_sent_at', 'testimonial_request_sent_at']) {
      if (order[field] != null && order[field] !== '') {
        if (!Number.isFinite(time(order[field]))) reasons.add('contact_history_review')
        else if (time(order[field]) >= gapStart) reasons.add('recent_customer_contact')
      }
    }
    if (latest.reorder_reminder_sent_at) reasons.add('order_cycle_already_contacted')
    const emailHash = await hash(email)
    const idempotencyKey = `dsc-reorder/v1/${latest.id}/${emailHash}`
    const dedupeKey = await hash(idempotencyKey)
    if (attempts.some(row => row.dedupe_key === dedupeKey || (row.automation === 'customer-reorder' && String(row.entity_id) === String(latest.id)))) reasons.add('order_cycle_attempt_exists')
    const identityHashes = new Set(await Promise.all([...new Set([...identityEmails, ...canonicalEmails, email])].map(hash)))
    if (holds.some(row => row.is_active && identityHashes.has(row.email_hash))) reasons.add('manual_review_hold')
    for (const candidateEmail of new Set([...identityEmails, email])) {
      const candidateHash = await hash(candidateEmail)
      for (const [campaignId, cycles] of legacyReferences) for (const cycle of cycles) {
        if (recentAttemptKeys.has(await hash(JSON.stringify(['send-marketing-email', campaignId, [cycle, candidateHash]])))) reasons.add('recent_marketing_attempt')
      }
    }
    if (reasons.size) {
      const list = [...reasons].sort()
      for (const reason of list) reasonCounts[reason] = (reasonCounts[reason] || 0) + paidEmails.length
      // Keep each paid-customer address represented even when several identities
      // are held together. Eligible Gmail aliases, however, receive only one mail.
      for (const heldEmail of paidEmails) excluded.push({ email: heldEmail, reasons: list })
    } else eligible.push({
      email, name: text(latest.name), company: text(latest.company), orderId: latest.id,
      orderCreatedAt: latest.created_at, subscriberId: subscriber.id, contactId: contact?.id || null,
      emailHash, dedupeKey, idempotencyKey,
    })
  }
  eligible.sort((a, b) => a.email.localeCompare(b.email))
  excluded.sort((a, b) => a.email.localeCompare(b.email))
  return {
    eligible, excluded, checkedAt: new Date(now).toISOString(),
    counts: { totalIdentities: new Set(orders.filter(order => isPaid(order) && !ignoredTest(order)).map(order => lower(order.email))).size,
      eligible: eligible.length, excluded: excluded.length,
      deduplicatedAliases: new Set(orders.filter(order => isPaid(order) && !ignoredTest(order)).map(order => lower(order.email))).size - eligible.length - excluded.length, reasons: reasonCounts },
  }
}
