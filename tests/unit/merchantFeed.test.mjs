import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { runInNewContext } from 'node:vm'
import {
  buildMerchantFeed, createMerchantFeedHandler, escapeFeedXml, loadMerchantFeedData,
  FEED_PRODUCT_FIELDS, FEED_INVENTORY_FIELDS, FEED_SALE_FIELDS,
} from '../../supabase/functions/_shared/merchantFeed.js'

const NOW = Date.parse('2026-12-05T22:00:00Z')
const sale = overrides => ({
  id: 'public-sale', is_active: true, scope: 'sitewide', product_id: null,
  discount_percent: 10, starts_at: '2026-12-05T21:00:00Z', ends_at: '2026-12-05T23:00:00Z',
  ...overrides,
})
function catalog() {
  const common = { is_active: true, is_storefront: true, short_description: 'Approved public product copy.', description: '', images: ['/inuse.jpeg'] }
  const products = [
    { ...common, id: '1', slug: 'driveshaft-cable', name: 'Driveshaft Cable', sku: 'KTDC-001', base_price_cents: 300, min_order_quantity: 10, order_quantity_step: 10, tiers: [{ min: 200, price: 245 }, { min: 50, price: 290 }, { min: 100, price: 270 }] },
    { ...common, id: 'driveshaft-cable-xl', slug: 'driveshaft-cable-xl', name: 'Driveshaft Cable XL', sku: 'KTDC-XL-001', base_price_cents: 500, min_order_quantity: 10, order_quantity_step: 10, tiers: [{ min: 100, price: 450 }, { min: 200, price: 408 }, { min: 50, price: 483 }] },
    { ...common, id: 'driveshaft-cable-cutters', slug: 'driveshaft-cable-cutters', name: 'Driveshaft Cable Cutters', sku: 'KTDC-CUT-001', base_price_cents: 2500, min_order_quantity: 1, order_quantity_step: 1, tiers: [] },
    { ...common, id: '3', slug: 'value-brake-caging-bolt', name: 'Value Brake Caging Bolt', sku: 'KTDC-VBC-18', base_price_cents: 2199, min_order_quantity: 1, order_quantity_step: 1, tiers: [{ min: 5, price: 2099 }, { min: 10, price: 1999 }, { min: 20, price: 1899 }] },
  ]
  return { products, inventory: products.map(product => ({ product_id: product.id, stock_quantity: 1000 })), sales: [] }
}
function item(xml, id) {
  return xml.split('<item>').find(part => part.includes(`<g:id>${id}</g:id>`))?.split('</item>')[0]
}
function publicDb(data, { failTable, pageSize = 1000 } = {}) {
  const calls = []
  const db = { from(table) {
    assert.ok(['products', 'product_inventory', 'sales'].includes(table), `unexpected private table: ${table}`)
    const call = { table, filters: [], orders: [] }
    calls.push(call)
    const query = {
      select(fields) { call.fields = fields; return query },
      eq(key, value) { call.filters.push([key, value]); return query },
      in(key, values) { call.membership = [key, values]; return query },
      order(key) { call.orders.push(key); return query },
      async range(start, end) {
        call.range = [start, end]
        if (table === failTable) return { data: null, error: { message: 'private database detail' } }
        let rows = data[table === 'product_inventory' ? 'inventory' : table]
        for (const [key, value] of call.filters) rows = rows.filter(row => row[key] === value)
        if (call.membership) rows = rows.filter(row => call.membership[1].includes(row[call.membership[0]]))
        return { data: rows.slice(start, Math.min(end + 1, start + pageSize)), error: null }
      },
    }
    return query
  } }
  return { db, calls }
}

test('four live product shapes use minimum-order totals, independent tiers and pack units', () => {
  const data = catalog()
  let result = buildMerchantFeed(data, NOW)
  assert.equal(result.itemCount, 4)
  assert.equal(result.maxAge, 60)
  assert.match(result.xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/)
  assert.match(item(result.xml, 'KTDC-001'), /<g:price>30.00 USD<\/g:price>/)
  assert.match(item(result.xml, 'KTDC-XL-001'), /<g:price>50.00 USD<\/g:price>/)
  assert.match(item(result.xml, 'KTDC-CUT-001'), /<g:price>25.00 USD<\/g:price>/)
  const bolts = item(result.xml, 'KTDC-VBC-18')
  assert.match(bolts, /<g:price>21.99 USD<\/g:price>/, 'one catalog unit is a 10-pack, not ten packs')
  assert.match(bolts, /<g:unit_pricing_measure>10ct<\/g:unit_pricing_measure>/)
  assert.match(bolts, /10-Pack/)
  assert.doesNotMatch(result.xml, /<g:(?:gtin|mpn|identifier_exists|multipack|shipping)>/)
  assert.doesNotMatch(bolts, /<g:brand>/, 'unverified accessory manufacturer is not relabeled')
  assert.doesNotMatch(item(result.xml, 'KTDC-CUT-001'), /<g:brand>/)
  assert.match(item(result.xml, 'KTDC-001'), /<g:brand>Driveshaft Cable<\/g:brand>/)
  data.products[0].min_order_quantity = 100
  data.products[1].min_order_quantity = 100
  data.products[3].min_order_quantity = 5
  result = buildMerchantFeed(data, NOW)
  assert.match(item(result.xml, 'KTDC-001'), /<g:price>270.00 USD<\/g:price>/)
  assert.match(item(result.xml, 'KTDC-XL-001'), /<g:price>450.00 USD<\/g:price>/)
  assert.match(item(result.xml, 'KTDC-VBC-18'), /<g:price>104.95 USD<\/g:price>/)
})

test('public sales use shared unit rounding after the correct tier and stop at expiry', () => {
  const data = catalog()
  data.products[0].min_order_quantity = 200
  data.sales = [sale({ discount_percent: 10 }), sale({ id: 'standard-only', scope: 'product', product_id: '1', discount_percent: 5 })]
  let result = buildMerchantFeed(data, NOW)
  assert.match(item(result.xml, 'KTDC-001'), /<g:price>490.00 USD<\/g:price>/)
  assert.match(item(result.xml, 'KTDC-001'), /<g:sale_price>416.00 USD<\/g:sale_price>/, '245 × 85% rounds to 208 cents before multiplying by 200')
  assert.match(item(result.xml, 'KTDC-XL-001'), /<g:sale_price>45.00 USD<\/g:sale_price>/)
  assert.match(item(result.xml, 'KTDC-VBC-18'), /<g:sale_price>19.79 USD<\/g:sale_price>/)
  assert.match(result.xml, /2026-12-05T21:00:00.000Z\/2026-12-05T23:00:00.000Z/)
  result = buildMerchantFeed(data, Date.parse('2026-12-05T23:00:00Z'))
  assert.doesNotMatch(result.xml, /<g:sale_price>/, 'end boundary is exclusive')
  data.sales = [sale({ is_active: false }), sale({ id: 'future', starts_at: '2026-12-06T00:00:00Z', ends_at: '2026-12-06T02:00:00Z' })]
  assert.doesNotMatch(buildMerchantFeed(data, NOW).xml, /<g:sale_price>/)
})

test('cache expires before relevant starts/ends and ignores hidden-product sale windows', () => {
  const data = catalog()
  data.sales = [sale({ ends_at: '2026-12-05T22:00:10Z' })]
  assert.equal(buildMerchantFeed(data, NOW).maxAge, 10)
  assert.equal(buildMerchantFeed(data, NOW + 9500).maxAge, 0)
  data.sales = [sale({ starts_at: '2026-12-05T22:00:07Z' })]
  assert.equal(buildMerchantFeed(data, NOW).maxAge, 7)
  data.sales = [sale({ scope: 'product', product_id: 'hidden', ends_at: '2026-12-05T22:00:01Z' })]
  assert.equal(buildMerchantFeed(data, NOW).maxAge, 60)
})

test('only full minimum quantities are in stock; bolt inventory counts packs', () => {
  const data = catalog()
  data.inventory[0].stock_quantity = 9
  data.inventory[1].stock_quantity = 10
  data.inventory[2].stock_quantity = 0
  data.inventory[3].stock_quantity = 1
  const { xml } = buildMerchantFeed(data, NOW)
  assert.match(item(xml, 'KTDC-001'), /<g:availability>out_of_stock<\/g:availability>/)
  assert.match(item(xml, 'KTDC-XL-001'), /<g:availability>in_stock<\/g:availability>/)
  assert.match(item(xml, 'KTDC-CUT-001'), /<g:availability>out_of_stock<\/g:availability>/)
  assert.match(item(xml, 'KTDC-VBC-18'), /<g:availability>in_stock<\/g:availability>/)
  assert.match(item(xml, 'KTDC-001'), /<g:price>30.00 USD<\/g:price>/, 'low stock does not silently change the advertised minimum')
})

test('XML text is escaped and media uses only real public image fields', () => {
  const data = catalog()
  data.products[0].name = `Cable & <script> "double" 'single'\u0000\ud800 🚛`
  data.products[0].short_description = 'Approved <b>copy</b> & details'
  data.products[0].images = ['https://private.invalid/secret.png?token=secret', 'https://project.supabase.co/storage/v1/object/sign/product-images/x.png?token=secret', '/inuse.jpeg', '/inuse.jpeg', 'https://project.supabase.co/storage/v1/object/public/product-images/actual.jpeg']
  const { xml } = buildMerchantFeed(data, NOW)
  assert.match(xml, /Cable &amp; &lt;script&gt; &quot;double&quot; &apos;single&apos;/)
  assert.match(xml, /🚛/)
  assert.doesNotMatch(xml, /\u0000|\ud800|token=|private\.invalid|<script>/u)
  assert.match(item(xml, 'KTDC-001'), /<g:image_link>https:\/\/driveshaftcable.com\/inuse.jpeg<\/g:image_link>/)
  assert.match(item(xml, 'KTDC-001'), /<g:additional_image_link>https:\/\/project.supabase.co\/storage\/v1\/object\/public\/product-images\/actual.jpeg/)
  assert.equal(escapeFeedXml('a\t\nb\r<&'), 'a\t\nb\r&lt;&amp;')
})

test('missing/invalid public inputs fail closed instead of publishing guessed prices or empty feeds', () => {
  for (const mutate of [
    data => { data.products = [] },
    data => { data.inventory.pop() },
    data => { data.products[0].base_price_cents = null },
    data => { data.products[0].tiers = null },
    data => { data.products[0].min_order_quantity = 0 },
    data => { data.products[0].order_quantity_step = 0 },
    data => { data.products[0].sku = data.products[1].sku },
    data => { data.products[0].images = ['https://unknown.invalid/image.jpg'] },
    data => { data.sales = [sale({ discount_percent: 100 })] },
    data => { data.sales = [sale({ starts_at: 'invalid' })] },
  ]) {
    const data = catalog(); mutate(data)
    assert.throws(() => buildMerchantFeed(data, NOW), /unavailable/)
  }
})

test('database reads are explicit, public, filtered and fail on any source error', async () => {
  const data = catalog()
  data.products.push({ ...data.products[0], id: 'hidden', sku: 'HIDDEN', is_storefront: false })
  const { db, calls } = publicDb(data)
  const loaded = await loadMerchantFeedData(db)
  assert.equal(loaded.products.length, 4)
  assert.deepEqual(new Set(calls.map(call => call.table)), new Set(['products', 'sales', 'product_inventory']))
  assert.equal(calls.find(call => call.table === 'products').fields, FEED_PRODUCT_FIELDS)
  assert.equal(calls.find(call => call.table === 'sales').fields, FEED_SALE_FIELDS)
  const inventoryCall = calls.find(call => call.table === 'product_inventory')
  assert.equal(inventoryCall.fields, FEED_INVENTORY_FIELDS)
  assert.equal(inventoryCall.membership[1].length, 4)
  assert.ok(calls.every(call => !call.fields.includes('*')))
  for (const table of ['products', 'sales', 'product_inventory']) {
    await assert.rejects(() => loadMerchantFeedData(publicDb(data, { failTable: table }).db), /unavailable/)
  }
})

test('pagination reads subsequent rows instead of silently truncating a full page', async () => {
  const data = catalog()
  data.sales = Array.from({ length: 1001 }, (_, index) => sale({ id: `sale-${index}`, is_active: true, scope: 'product', product_id: 'hidden' }))
  const { db, calls } = publicDb(data)
  assert.equal((await loadMerchantFeedData(db)).sales.length, 1001)
  assert.deepEqual(calls.filter(call => call.table === 'sales').map(call => call.range), [[0, 999], [1000, 1999]])
})

test('GET/HEAD are public, do not personalize, and reject mutations without loading data', async () => {
  let reads = 0
  const data = catalog()
  data.products[0].customer_email = 'private@example.invalid'
  data.products[0].loyalty_discount = 99
  data.products[0].coupon = 'SECRET_COUPON'
  const handler = createMerchantFeedHandler(async () => { reads++; return data }, { clock: () => NOW })
  const url = 'https://example.invalid/merchant-feed?email=private@example.invalid&coupon=SECRET_COUPON'
  const result = await handler(new Request(url, { headers: { Authorization: 'Bearer private-user-jwt', Cookie: 'session=private' } }))
  const xml = await result.text()
  assert.equal(result.status, 200)
  assert.equal(result.headers.get('Content-Type'), 'application/rss+xml; charset=utf-8')
  assert.equal(result.headers.get('Cache-Control'), 'public, max-age=60, must-revalidate')
  assert.doesNotMatch(xml, /private@example|SECRET_COUPON|loyalty|private-user-jwt|session=/)
  assert.match(item(xml, 'KTDC-001'), /<g:price>30.00 USD<\/g:price>/)
  const head = await handler(new Request(url, { method: 'HEAD' }))
  assert.equal(head.status, 200)
  assert.equal(await head.text(), '')
  assert.equal(head.headers.get('Cache-Control'), result.headers.get('Cache-Control'))
  for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) {
    assert.equal((await handler(new Request(url, { method }))).status, 405)
  }
  assert.equal(reads, 2)
})

test('all feed read/validation failures are noncacheable 503 without private error detail', async () => {
  for (const load of [async () => { throw Error('secret key and private database details') }, async () => ({ products: [], inventory: [], sales: [] })]) {
    const handler = createMerchantFeedHandler(load, { clock: () => NOW })
    for (const method of ['GET', 'HEAD']) {
      const result = await handler(new Request('https://example.invalid/feed', { method }))
      assert.equal(result.status, 503)
      assert.equal(result.headers.get('Cache-Control'), 'no-store')
      assert.equal(result.headers.get('Retry-After'), '60')
      assert.equal(await result.text(), method === 'HEAD' ? '' : 'Product feed temporarily unavailable')
    }
  }
})

test('actual edge entry uses only the publishable RLS client and fails without its configuration', async () => {
  const compiled = await build({ entryPoints: ['supabase/functions/merchant-feed/index.ts'], bundle: true, write: false, platform: 'node', format: 'cjs', plugins: [{
    name: 'offline-supabase', setup(plugin) {
      plugin.onResolve({ filter: /^https:/ }, args => ({ path: args.path, namespace: 'offline' }))
      plugin.onLoad({ filter: /.*/, namespace: 'offline' }, () => ({ contents: 'export const createClient = (...args) => globalThis.__createClient(...args)', loader: 'js' }))
    },
  }] })
  const calls = []
  const env = { SUPABASE_URL: 'https://project.supabase.co', STORE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture', STORE_SUPABASE_SECRET_KEY: 'sb_secret_never_use' }
  let handler
  const { db } = publicDb(catalog())
  const context = { Request, Response, Headers, URL, Date, console, Deno: { env: { get: name => env[name] }, serve: value => { handler = value } }, __createClient: (...args) => { calls.push(args); return db } }
  runInNewContext(compiled.outputFiles[0].text, context)
  assert.equal((await handler(new Request('https://example.invalid/feed', { headers: { Authorization: 'Bearer private-user' } }))).status, 200)
  assert.equal(calls[0][1], 'sb_publishable_fixture')
  assert.equal(calls[0][2].auth.persistSession, false)
  assert.equal(calls[0][2].auth.autoRefreshToken, false)
  assert.equal(calls[0][2].auth.detectSessionInUrl, false)
  assert.equal(calls[0][2].global.headers, undefined, 'caller credentials are never forwarded')
  delete env.STORE_SUPABASE_PUBLISHABLE_KEY
  assert.equal((await handler(new Request('https://example.invalid/feed'))).status, 503, 'secret key is not an anonymous-key fallback')
  assert.equal(calls.length, 1)
  const source = await readFile('supabase/functions/merchant-feed/index.ts', 'utf8')
  assert.doesNotMatch(source, /getSupabaseSecretKey|SERVICE_ROLE|\.insert\(|\.update\(|\.delete\(|\.rpc\(/)
})
