import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  computeShipping, SHIPPING_FEE, SMALL_ORDER_SHIPPING_FEE,
  SMALL_ORDER_THRESHOLD, FREE_SHIPPING_THRESHOLD,
  CONTIGUOUS_US_REGIONS, OTHER_US_REGIONS,
} from '../../supabase/functions/_shared/shippingPolicy.js'
import { normalizeUSRegion, getShippingAddressProblem } from '../../supabase/functions/_shared/checkoutShipping.js'

test('contiguous-US shipping changes at the exact merchandise-cent boundaries', () => {
  assert.equal(SMALL_ORDER_SHIPPING_FEE, 1495)
  assert.equal(SMALL_ORDER_THRESHOLD, 20000)
  assert.equal(SHIPPING_FEE, 2000)
  assert.equal(FREE_SHIPPING_THRESHOLD, 60000)
  for (const [subtotal, fee] of [[0,1495],[1,1495],[19999,1495],[20000,2000],[59999,2000],[60000,0],[60001,0]]) {
    assert.equal(computeShipping(subtotal, { state: 'TX', country: 'US' }), fee, `subtotal ${subtotal}`)
    assert.equal(computeShipping(subtotal), fee, 'a destination-free cart uses a labelled contiguous-US estimate')
  }
})

test('all currently supported regions are disjoint and use their intended small-order rate', () => {
  assert.equal(CONTIGUOUS_US_REGIONS.length, 49, '48 contiguous states plus DC')
  assert.equal(OTHER_US_REGIONS.length, 10, 'AK/HI and existing territory/military destinations')
  assert.equal(new Set([...CONTIGUOUS_US_REGIONS, ...OTHER_US_REGIONS]).size, 59)
  for (const state of CONTIGUOUS_US_REGIONS) assert.equal(computeShipping(19999, { state, country: 'US' }), 1495, state)
  for (const state of OTHER_US_REGIONS) {
    assert.equal(computeShipping(19999, { state, country: 'US' }), 2000, state)
    assert.equal(computeShipping(20000, { state, country: 'US' }), 2000, state)
    assert.equal(computeShipping(60000, { state, country: 'US' }), 0, state)
  }
})

test('existing address normalization supports full names, punctuation and case consistently', () => {
  for (const state of ['tx', ' TeXaS ', 'State of Texas', 'N.Y.', 'D.C.', 'District of Columbia']) {
    assert.ok(normalizeUSRegion(state), state)
    assert.equal(computeShipping(3000, { state, country: ' us ' }), 1495, state)
  }
  for (const state of ['Alaska', ' hAwAiI ', 'Puerto Rico', 'Armed Forces Pacific', 'AP', 'Guam']) {
    assert.ok(normalizeUSRegion(state), state)
    assert.equal(computeShipping(3000, { state, country: 'US' }), 2000, state)
  }
  assert.equal(computeShipping(3000, { state: 'TX' }), 1495)
  assert.equal(computeShipping(3000, { state: 'AK' }), 2000)
  assert.equal(computeShipping(3000, { state: 'TX' }), 1495, 'changing destination does not retain the prior fee')
})

test('only a missing destination gets an estimate; invalid or foreign inputs do not earn a lower rate', () => {
  for (const address of [undefined, {}, {state:''}, {state:'  ',country:'US'}]) assert.equal(computeShipping(3000, address), 1495)
  for (const address of [{state:'TXX'}, {state:'Ontario'}, {state:'TX',country:'CA'}, {country:'CA'}, {state:123}, {state:'TX',country:false}]) {
    assert.equal(computeShipping(3000, address), 2000)
    assert.equal(computeShipping(60000, address), 2000, 'unsupported input is not promised free shipping')
  }
  assert.equal(getShippingAddressProblem({state:'Ontario',zip:'M5V 1A1'}), 'canada')
  assert.equal(getShippingAddressProblem({state:'TX',zip:'V4W 0E1'}), 'canada')
  assert.equal(getShippingAddressProblem({state:'TXX',zip:'77001'}), 'state')
})

test('shipping arithmetic rejects invalid money rather than emitting a plausible fee', () => {
  for (const subtotal of [NaN, Infinity, -1, 19999.5, '20000', Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => computeShipping(subtotal, {state:'TX'}), /Invalid merchandise subtotal/)
  }
})
