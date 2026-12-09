import { CONTIGUOUS_US_REGIONS, OTHER_US_REGIONS, normalizeUSRegion } from './checkoutShipping.js'

export { CONTIGUOUS_US_REGIONS, OTHER_US_REGIONS }

export const SHIPPING_FEE = 2000
export const SMALL_ORDER_SHIPPING_FEE = 1495
export const SMALL_ORDER_THRESHOLD = 20000
export const FREE_SHIPPING_THRESHOLD = 60000

// Merchandise is after volume/sale prices, before separate order discounts.
// With no destination yet, callers may show a clearly labelled contiguous-US
// estimate. An explicit unsupported destination never earns that lower rate;
// complete payment input still goes through the existing address validation.
export function computeShipping(subtotalCents, address = {}) {
  if (!Number.isSafeInteger(subtotalCents) || subtotalCents < 0) throw Error('Invalid merchandise subtotal')
  const country = address?.country == null || address.country === ''
    ? 'US' : typeof address.country === 'string' ? address.country.trim().toUpperCase() : ''
  if (country !== 'US') return SHIPPING_FEE
  const state = address?.state
  const missingState = state == null || typeof state === 'string' && !state.trim()
  const region = normalizeUSRegion(state)
  if (!missingState && !region) return SHIPPING_FEE
  if (subtotalCents >= FREE_SHIPPING_THRESHOLD) return 0
  const contiguousEstimateOrRegion = missingState || CONTIGUOUS_US_REGIONS.includes(region)
  return contiguousEstimateOrRegion && subtotalCents < SMALL_ORDER_THRESHOLD ? SMALL_ORDER_SHIPPING_FEE : SHIPPING_FEE
}
