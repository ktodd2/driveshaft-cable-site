import { digest } from './emailHealth.js'
import { canonicalReorderEmail } from './reorderAudience.js'

const TOKEN = /^[a-f0-9]{64}$/
const PAGE = 1000
const MAX_PAGES = 100
const MAX_PROVIDER_SYNCS = 50
const SYNC_BUDGET_MS = 40000
const normalize = value => typeof value === 'string' ? value.trim().toLowerCase() : ''

async function checked(query) {
  const result = await query
  if (!result || typeof result !== 'object' || Array.isArray(result) || result.error) throw Error('Unsubscribe storage unavailable')
  return result?.data
}
async function allRows(db, table, fields) {
  const rows = []
  for (let page = 0; page < MAX_PAGES; page++) {
    const data = await checked(db.from(table).select(fields).order('id', { ascending: true }).range(page * PAGE, page * PAGE + PAGE - 1))
    if (!Array.isArray(data) || data.some(row => !row || typeof row !== 'object' || Array.isArray(row))) throw Error('Unsubscribe identities unavailable')
    rows.push(...data)
    if (data.length < PAGE) return rows
  }
  throw Error('Unsubscribe identities incomplete')
}
function readToken(req, body) {
  const contentType = (req.headers.get('Content-Type') || '').toLowerCase()
  if (contentType.includes('application/json')) {
    let input
    try { input = JSON.parse(body) } catch { return null }
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => key !== 'token')) return null
    return input.token
  }
  if (contentType.includes('application/x-www-form-urlencoded')) {
    const form = new URLSearchParams(body)
    if ([...form.keys()].some(key => key !== 'List-Unsubscribe') || form.get('List-Unsubscribe') !== 'One-Click') return null
    return new URL(req.url).searchParams.get('token')
  }
  return null
}
function pendingAddresses(link, canonical) {
  const pending = link.provider_sync_pending ?? []
  if (!Array.isArray(pending) || pending.some(email => typeof email !== 'string' || canonicalReorderEmail(email) !== canonical)) throw Error('Unsubscribe retry unavailable')
  return pending.map(normalize)
}
function providerAliases(state, canonical) {
  if (!state || !Array.isArray(state.providerContacts) || !Array.isArray(state.suppressions)) throw Error('Provider identities unavailable')
  if (state.providerContacts.some(row => !row || typeof row.email !== 'string' || typeof row.unsubscribed !== 'boolean')) throw Error('Provider identities incomplete')
  return state.providerContacts.filter(row => canonicalReorderEmail(row.email) === canonical).map(row => normalize(row.email))
}

/**
 * A token authorizes only an unsubscribe for its subscriber's actual email and
 * known Gmail/Googlemail dot/plus aliases. Names, phones and companies never
 * expand this authority. No address is generated or guessed.
 */
export function createReorderUnsubscribeHandler({ db, provider, clock = Date.now }) {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
  }
  const json = (body, status = 200) => Response.json(body, { status, headers })
  return async req => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers })
    // Link scanners and ordinary GET visits cannot unsubscribe a customer.
    if (req.method !== 'POST') return json({ error: 'Use the confirmation button in the unsubscribe page.' }, 405)
    try {
      const body = await req.text()
      if (body.length > 4096) return json({ error: 'Invalid unsubscribe link.' }, 400)
      const token = readToken(req, body)
      if (typeof token !== 'string' || !TOKEN.test(token)) return json({ error: 'Invalid unsubscribe link.' }, 400)
      const tokenHash = await digest(token)
      const link = await checked(db.from('marketing_unsubscribe_links')
        .select('subscriber_id,unsubscribed_at,provider_sync_status,provider_sync_pending')
        .eq('token_hash', tokenHash).maybeSingle())
      if (!link) return json({ error: 'Invalid unsubscribe link.' }, 400)
      const subscriber = await checked(db.from('newsletter_subscribers').select('id,email,unsubscribed_at').eq('id', link.subscriber_id).maybeSingle())
      const canonical = canonicalReorderEmail(subscriber?.email)
      if (!subscriber || !canonical) return json({ error: 'Invalid unsubscribe link.' }, 400)
      const started = clock()
      const now = new Date(started).toISOString()
      const priorPending = pendingAddresses(link, canonical)
      const [subscribers, orders] = await Promise.all([
        allRows(db, 'newsletter_subscribers', 'id,email,unsubscribed_at'),
        allRows(db, 'orders', 'id,email'),
      ])
      const samePerson = row => canonicalReorderEmail(row.email) === canonical
      const known = new Set([
        normalize(subscriber.email), ...priorPending,
        ...subscribers.filter(samePerson).map(row => normalize(row.email)),
        ...orders.filter(samePerson).map(row => normalize(row.email)),
      ])
      const rowsByEmail = new Map()
      for (const row of subscribers.filter(samePerson)) {
        if (typeof row.id !== 'string' || !row.id) throw Error('Unsubscribe identity unavailable')
        const email = normalize(row.email)
        if (!rowsByEmail.has(email)) rowsByEmail.set(email, [])
        rowsByEmail.get(email).push(row)
      }
      // Retain the first opt-out timestamp and every source/confirmation field.
      // A primary row may disappear between the two reads; optOut still creates
      // a durable unsubscribed tombstone for its actual known email below.
      async function optOut(email) {
        let matches = rowsByEmail.get(email)
        if (!matches?.length) {
          // DO NOTHING on conflict: a racing signup's consent metadata must not
          // be replaced by the tombstone's source or confirmed=false values.
          await checked(db.from('newsletter_subscribers').upsert({
            email, source: 'unsubscribe', status: 'unsubscribed', confirmed: false, unsubscribed_at: now,
          }, { onConflict: 'email', ignoreDuplicates: true }))
          const current = await checked(db.from('newsletter_subscribers').select('id,email,unsubscribed_at').eq('email', email).maybeSingle())
          if (!current?.id) throw Error('Unsubscribe tombstone unavailable')
          matches = [current]
          rowsByEmail.set(email, matches)
        }
        for (const row of matches) {
          await checked(db.from('newsletter_subscribers').update({
            status: 'unsubscribed', unsubscribed_at: row.unsubscribed_at || now,
          }).eq('id', row.id))
        }
      }
      async function savePending(addresses) {
        await checked(db.from('marketing_unsubscribe_links').update({
          unsubscribed_at: link.unsubscribed_at || now,
          provider_sync_status: addresses.length ? 'pending' : 'complete',
          provider_sync_pending: addresses,
          ...(addresses.length ? {} : {last_provider_sync_at:new Date(clock()).toISOString()}),
        }).eq('token_hash', tokenHash))
      }
      // Commit all database-known aliases BEFORE contacting the provider. A
      // provider outage cannot undo this choice or permit a website re-send.
      for (const email of [...known].sort()) await optOut(email)
      await savePending([...known].sort())
      let state
      try { state = await provider.state() }
      catch { return json({ success: true, providerSync: 'pending' }) }
      let aliases
      try { aliases = providerAliases(state, canonical) }
      catch { return json({ success: true, providerSync: 'pending' }) }
      for (const email of aliases) known.add(email)
      // Persist newly discovered provider aliases before writing tombstones or
      // patching the provider so a stopped run can safely retry all remaining.
      await savePending([...known].sort())
      for (const email of aliases) await optOut(email)
      const providerPreferences = new Map()
      for (const row of state.providerContacts.filter(samePerson)) {
        const email = normalize(row.email)
        providerPreferences.set(email, providerPreferences.has(email) ? providerPreferences.get(email) && row.unsubscribed : row.unsubscribed)
      }
      // Retries prioritize outstanding addresses. Already unsubscribed provider
      // contacts need no second PATCH, while newly discovered active aliases do.
      // A complete list also proves that an absent contact is not subscribed;
      // still PATCH an outstanding/first-run address so a404 can clear its retry.
      const wasPending = new Set(priorPending)
      const queue = [...new Set([...priorPending.sort(), ...[...known].sort()])].filter(email =>
        providerPreferences.has(email) ? providerPreferences.get(email) === false : !link.unsubscribed_at || wasPending.has(email))
      const remaining = new Set(queue)
      await savePending(queue)
      let syncedCount = 0
      for (const email of queue) {
        if (syncedCount >= MAX_PROVIDER_SYNCS || clock() - started >= SYNC_BUDGET_MS) break
        syncedCount++
        let synced = false
        try { synced = await provider.unsubscribe(email) === true } catch { /* Retain the durable retry entry. */ }
        if (synced) remaining.delete(email)
        await savePending([...remaining].sort())
      }
      return json({ success: true, providerSync: remaining.size ? 'pending' : 'complete' })
    } catch {
      return json({ error: 'We could not finish this request. Contact admin@driveshaftcable.com to stop marketing emails.' }, 503)
    }
  }
}
