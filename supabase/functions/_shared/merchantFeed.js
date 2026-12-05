import { activeSalesForProduct, saleUnitPrice } from './salePricing.js'

const SITE_ORIGIN = 'https://driveshaftcable.com'
const PAGE_SIZE = 1000
const MAX_PAGES = 100
const MAX_CACHE_SECONDS = 60

// Explicit public projections keep customer, order, coupon and loyalty data
// outside this endpoint. Do not replace these with select('*').
export const FEED_PRODUCT_FIELDS = 'id,slug,name,sku,base_price_cents,tiers,min_order_quantity,order_quantity_step,short_description,description,images,is_active,is_storefront'
export const FEED_INVENTORY_FIELDS = 'product_id,stock_quantity'
export const FEED_SALE_FIELDS = 'id,discount_percent,scope,product_id,starts_at,ends_at,is_active'

function requireValue(condition) {
  if (!condition) throw new Error('Merchant catalog unavailable')
}

async function allRows(query) {
  const rows = []
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await query().range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1)
    requireValue(!error && Array.isArray(data))
    rows.push(...data)
    if (data.length < PAGE_SIZE) return rows
  }
  throw new Error('Merchant catalog unavailable')
}

export async function loadMerchantFeedData(db) {
  const [products, sales] = await Promise.all([
    allRows(() => db.from('products').select(FEED_PRODUCT_FIELDS)
      .eq('is_active', true).eq('is_storefront', true)
      .order('sort_order', { ascending: true }).order('id', { ascending: true })),
    // Future windows are needed to shorten cache lifetime before a sale starts.
    allRows(() => db.from('sales').select(FEED_SALE_FIELDS)
      .eq('is_active', true).order('id', { ascending: true })),
  ])
  requireValue(products.length > 0)
  const inventory = []
  for (let start = 0; start < products.length; start += 100) {
    const ids = products.slice(start, start + 100).map(product => product.id)
    inventory.push(...await allRows(() => db.from('product_inventory')
      .select(FEED_INVENTORY_FIELDS).in('product_id', ids)
      .order('product_id', { ascending: true })))
  }
  return { products, inventory, sales }
}

// Escape markup and remove characters disallowed by XML 1.0, including lone
// surrogates, without damaging non-ASCII product copy or emoji.
export function escapeFeedXml(value) {
  return Array.from(String(value)).filter(character => {
    const code = character.codePointAt(0)
    return code === 9 || code === 10 || code === 13 ||
      (code >= 0x20 && code <= 0xD7FF) || (code >= 0xE000 && code <= 0xFFFD) ||
      (code >= 0x10000 && code <= 0x10FFFF)
  }).join('').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
  })[character])
}

const element = (name, value) => `      <g:${name}>${escapeFeedXml(value)}</g:${name}>`
const money = cents => `${(cents / 100).toFixed(2)} USD`
const positiveInteger = value => Number.isSafeInteger(value) && value > 0
const nonemptyString = value => typeof value === 'string' && value.trim().length > 0

function publicImages(images) {
  requireValue(Array.isArray(images))
  const result = []
  for (const image of images) {
    if (!nonemptyString(image)) continue
    try {
      const url = new URL(image, SITE_ORIGIN)
      // Current approved media is on the storefront or public product storage.
      // Never export signed storage URLs, credentials or query-string tokens.
      const owned = url.origin === SITE_ORIGIN
      const publicStorage = url.hostname.endsWith('.supabase.co') &&
        url.pathname.startsWith('/storage/v1/object/public/product-images/')
      if (url.protocol !== 'https:' || url.username || url.password || url.search ||
          url.hash || !(owned || publicStorage)) continue
      if (!result.includes(url.href)) result.push(url.href)
    } catch { /* Another actual public gallery image may still be usable. */ }
  }
  requireValue(result.length > 0)
  return result.slice(0, 11)
}

function minimumTierPrice(product) {
  requireValue(positiveInteger(product.base_price_cents) && Array.isArray(product.tiers))
  const thresholds = new Set()
  for (const tier of product.tiers) {
    requireValue(positiveInteger(tier?.min) && positiveInteger(tier?.price) && !thresholds.has(tier.min))
    thresholds.add(tier.min)
  }
  return [...product.tiers].sort((a, b) => b.min - a.min)
    .find(tier => tier.min <= product.min_order_quantity)?.price ?? product.base_price_cents
}

function checkedSales(sales) {
  requireValue(Array.isArray(sales))
  return sales.filter(sale => sale?.is_active === true).map(sale => {
    requireValue(nonemptyString(sale.id) && Number.isFinite(sale.discount_percent) &&
      sale.discount_percent > 0 && sale.discount_percent <= 100 &&
      (sale.scope === 'sitewide' || (sale.scope === 'product' && nonemptyString(sale.product_id))) &&
      Number.isFinite(Date.parse(sale.starts_at)) && Number.isFinite(Date.parse(sale.ends_at)) &&
      Date.parse(sale.ends_at) > Date.parse(sale.starts_at))
    return sale
  })
}

export function buildMerchantFeed({ products, inventory, sales }, now = Date.now()) {
  requireValue(Number.isFinite(now) && Array.isArray(products) && Array.isArray(inventory))
  const visible = products.filter(product => product?.is_active === true && product?.is_storefront === true)
  requireValue(visible.length > 0)
  const ids = new Set()
  const skus = new Set()
  const stock = new Map()
  for (const row of inventory) {
    requireValue(nonemptyString(row?.product_id) && Number.isSafeInteger(row.stock_quantity) && !stock.has(row.product_id))
    stock.set(row.product_id, row.stock_quantity)
  }
  const promotions = checkedSales(sales)
  const items = visible.map(product => {
    requireValue(nonemptyString(product.id) && !ids.has(product.id) &&
      nonemptyString(product.sku) && product.sku.length <= 50 && !skus.has(product.sku) &&
      typeof product.slug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(product.slug) &&
      nonemptyString(product.name) && positiveInteger(product.min_order_quantity) &&
      positiveInteger(product.order_quantity_step) && stock.has(product.id))
    ids.add(product.id)
    skus.add(product.sku)
    const minimum = product.min_order_quantity
    const regularUnitPrice = minimumTierPrice(product)
    const regularPrice = regularUnitPrice * minimum
    const activeSales = activeSalesForProduct(product.id, promotions, now)
    const currentPrice = saleUnitPrice(regularUnitPrice, activeSales) * minimum
    requireValue(positiveInteger(regularPrice) && positiveInteger(currentPrice))
    const pack = product.slug === 'value-brake-caging-bolt'
    const quantity = pack ? `${minimum} ${minimum === 1 ? '10-pack' : '10-packs'}` : `${minimum} units`
    const baseTitle = pack && !/10[ -]?pack/i.test(product.name) ? `${product.name} - 10-Pack` : product.name
    const title = minimum > 1 ? `${baseTitle} - ${quantity} (minimum order)` : baseTitle
    const copy = product.short_description || product.description
    requireValue(nonemptyString(copy))
    const description = `${copy.trim()} Minimum order: ${quantity}.`
    const images = publicImages(product.images)
    const fields = [
      element('id', product.sku),
      element('title', Array.from(title).slice(0, 150).join('')),
      element('description', Array.from(description).slice(0, 5000).join('')),
      element('link', `${SITE_ORIGIN}/products/${product.slug}`),
      element('image_link', images[0]),
      ...images.slice(1).map(image => element('additional_image_link', image)),
      // Conservative: the feed's advertised minimum must be fully in stock.
      element('availability', stock.get(product.id) >= minimum ? 'in_stock' : 'out_of_stock'),
      element('condition', 'new'),
      element('price', money(regularPrice)),
    ]
    // The two own-brand cables are confirmed. Store branding alone is not
    // evidence of a cutter/bolt manufacturer's brand or identifiers.
    if (['driveshaft-cable', 'driveshaft-cable-xl'].includes(product.slug)) {
      fields.push(element('brand', 'Driveshaft Cable'))
    }
    if (currentPrice < regularPrice) {
      const starts = Math.max(...activeSales.map(sale => Date.parse(sale.starts_at)))
      const ends = Math.min(...activeSales.map(sale => Date.parse(sale.ends_at)))
      fields.push(element('sale_price', money(currentPrice)),
        element('sale_price_effective_date', `${new Date(starts).toISOString()}/${new Date(ends).toISOString()}`))
    }
    if (minimum > 1 || pack) {
      const count = minimum * (pack ? 10 : 1)
      requireValue(positiveInteger(count))
      fields.push(element('unit_pricing_measure', `${count}ct`), element('unit_pricing_base_measure', '1ct'))
    }
    return `    <item>\n${fields.join('\n')}\n    </item>`
  })

  // A cache may never keep an old price across the next known sale boundary.
  // No stale-while-revalidate/stale-if-error is allowed for inventory/prices.
  let maxAge = MAX_CACHE_SECONDS
  for (const sale of promotions) {
    if (sale.scope !== 'sitewide' && !ids.has(sale.product_id)) continue
    for (const boundary of [Date.parse(sale.starts_at), Date.parse(sale.ends_at)]) {
      if (boundary > now) maxAge = Math.min(maxAge, Math.max(0, Math.floor((boundary - now) / 1000)))
    }
  }
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">\n  <channel>\n    <title>Driveshaft Cable product catalog</title>\n    <link>${SITE_ORIGIN}/</link>\n    <description>Current public U.S. product offers in USD.</description>\n${items.join('\n')}\n  </channel>\n</rss>\n`
  return { xml, maxAge, itemCount: items.length }
}

export function createMerchantFeedHandler(loadData, { clock = Date.now } = {}) {
  return async request => {
    const headers = {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': '*',
      'Allow': 'GET, HEAD',
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: {
        ...headers, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store',
      } })
    }
    try {
      const data = await loadData()
      const { xml, maxAge } = buildMerchantFeed(data, clock())
      return new Response(request.method === 'HEAD' ? null : xml, { status: 200, headers: {
        ...headers, 'Cache-Control': `public, max-age=${maxAge}, must-revalidate`,
      } })
    } catch {
      // Do not leak query errors, environment values or caller data. A 503
      // also prevents a failed read masquerading as a successful empty feed.
      return new Response(request.method === 'HEAD' ? null : 'Product feed temporarily unavailable', {
        status: 503, headers: {
          ...headers, 'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store', 'Retry-After': '60',
        },
      })
    }
  }
}
