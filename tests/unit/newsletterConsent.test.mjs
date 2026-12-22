import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import { buildSync } from 'esbuild'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'
import helmetPackage from 'react-helmet-async'
const { HelmetProvider } = helmetPackage
import {
  CHECKOUT_EMAIL_OPT_IN_DEFAULT, CHECKOUT_EMAIL_OPT_IN_SOURCE,
  requestNewsletterSignup, createCheckoutNewsletterRequest,
  readNewsletterConfirmationToken, confirmNewsletterToken, createNewsletterConfirmationAttempt,
} from '../../src/lib/newsletterConsent.js'
import { isUtilityPath } from '../../src/lib/indexingPolicy.js'
const config = { url: 'https://project.invalid', publishableKey: 'public-fixture' }
const token = '10000000-0000-4000-8000-000000000001'
function component(path) {
  const result = buildSync({ entryPoints: [path], bundle: true, platform: 'node', format: 'cjs', write: false,
    external: ['react', 'react/*', 'react-dom', 'react-router-dom', 'react-helmet-async'], jsx: 'automatic', logLevel: 'silent' })
  const module = { exports: {} }
  new Function('require', 'module', 'exports', result.outputFiles[0].text)(createRequire(import.meta.url), module, module.exports)
  return module.exports.default
}

test('checkout consent is initially unchecked and optional; no request occurs without explicit true', async () => {
  assert.equal(CHECKOUT_EMAIL_OPT_IN_DEFAULT, false)
  const Component = component('src/components/checkout/CheckoutEmailOptIn.jsx')
  const html = renderToStaticMarkup(React.createElement(Component, { checked: CHECKOUT_EMAIL_OPT_IN_DEFAULT, onChange() {} }))
  assert.match(html, /type="checkbox"/)
  assert.doesNotMatch(html, /\schecked(?:=|\s|>)/)
  assert.doesNotMatch(html, /\srequired(?:=|\s|>)/)
  assert.match(html, /Optional/)
  assert.match(html, /restock reminders and product updates/)
  let calls = 0
  const signup = createCheckoutNewsletterRequest(async () => { calls++; return { status: 'requested' } })
  for (const optedIn of [undefined, false, null, 'true', 1]) assert.equal((await signup({ optedIn, email: 'buyer@invalid.test' })).status, 'skipped')
  assert.equal(calls, 0)
})

test('explicit choice requests the existing confirmation endpoint once per address and does not carry order data', async () => {
  let calls = 0, body
  const request = createCheckoutNewsletterRequest((email, source) => requestNewsletterSignup(email, source, { config,
    transport: async (url, options) => {
      calls++; assert.equal(url, config.url + '/functions/v1/newsletter-subscribe')
      assert.equal(options.headers.apikey, 'public-fixture'); assert.equal(options.headers.Authorization, undefined)
      body = JSON.parse(options.body)
      return Response.json({ success: true })
    },
  }))
  const results = await Promise.all([
    request({ optedIn: true, email: ' Buyer@invalid.test ', orderId: 'private-order', customer: { name: 'private' } }),
    request({ optedIn: true, email: 'buyer@invalid.test' }),
  ])
  assert.equal(calls, 1)
  assert.deepEqual(body, { email: 'buyer@invalid.test', source: CHECKOUT_EMAIL_OPT_IN_SOURCE, website: '' })
  assert.ok(results.every(result => result.status === 'requested'))
  assert.equal((await request({ optedIn: true, email: 'invalid' })).status, 'invalid')
  assert.equal(calls, 1)
})

test('signup failure is contained and retries share the outcome without throwing into checkout', async () => {
  let calls = 0
  const request = createCheckoutNewsletterRequest(() => { calls++; throw Error('network failure') })
  assert.deepEqual(await request({ optedIn: true, email: 'buyer@invalid.test' }), { status: 'error' })
  assert.deepEqual(await request({ optedIn: true, email: 'buyer@invalid.test' }), { status: 'error' })
  assert.equal(calls, 1)
  for (const transport of [async () => { throw Error('offline') }, async () => Response.json({ error: 'private provider message' }, { status: 500 }), async () => new Response('invalid JSON')]) {
    assert.deepEqual(await requestNewsletterSignup('buyer@invalid.test', 'footer', { config, transport }), { status: 'error' })
  }
  const checkout = readFileSync('src/pages/CheckoutPage.jsx', 'utf8')
  const signature = checkout.match(/const signature = ([^\n]+)/)[1]
  assert.doesNotMatch(signature, /emailUpdates|newsletter/)
  assert.match(checkout, /void newsletterRequest\.current\(/)
  assert.doesNotMatch(checkout, /await newsletterRequest\.current/)
  assert.ok(checkout.indexOf('if (intentError) throw') < checkout.indexOf('void newsletterRequest.current'))
})

test('confirmation requires an explicit request; duplicate clicks share one token POST', async () => {
  let calls = 0
  const confirm = createNewsletterConfirmationAttempt(value => confirmNewsletterToken(value, { config,
    transport: async (url, options) => {
      calls++; assert.equal(url, config.url + '/functions/v1/newsletter-confirm')
      assert.equal(options.method, 'POST'); assert.deepEqual(JSON.parse(options.body), { token })
      return Response.json({ success: true })
    },
  }))
  assert.equal(calls, 0)
  const [first, duplicate] = await Promise.all([confirm(token), confirm(token)])
  assert.equal(calls, 1); assert.equal(first.status, 'confirmed'); assert.deepEqual(duplicate, first)
  assert.equal((await confirmNewsletterToken('invalid', { config, transport() { assert.fail('invalid token cannot request') } })).status, 'invalid')
  assert.equal((await confirmNewsletterToken(token, { config, transport: async () => Response.json({ error: 'used' }, { status: 404 }) })).status, 'invalid')
  assert.equal((await confirmNewsletterToken(token, { config, transport: async () => { throw Error('offline') } })).status, 'error')
  const Page = component('src/pages/NewsletterConfirmationPage.jsx')
  const html = renderToStaticMarkup(React.createElement(HelmetProvider, {}, React.createElement(StaticRouter, { location: '/newsletter/confirm' }, React.createElement(Page))))
  assert.match(html, /confirmation link is missing, invalid or already used/)
  assert.doesNotMatch(html, /<button/)
})

test('private confirmation token is scrubbed before third-party code; GA stays off if scrubber is unavailable', () => {
  const source = readFileSync('public/newsletter-confirmation.js', 'utf8')
  const appended = [], window = { location: { pathname: '/newsletter/confirm', search: `?token=${token}&email=private`, hash: '#private' }, history: { replaceState(...args) { this.args = args } } }
  runInNewContext(source, { window, URLSearchParams, document: { createElement: () => ({}), head: { appendChild: value => appended.push(value) } } })
  assert.equal(window.__newsletterConfirmationToken, token)
  assert.equal(window.history.args[2], '/newsletter/confirm')
  assert.deepEqual(JSON.parse(JSON.stringify(appended)), [{ name: 'referrer', content: 'no-referrer' }])
  assert.equal(readNewsletterConfirmationToken(window), token)
  const other = { location: { pathname: '/products', search: '?utm_source=fb', hash: '#details' }, history: { replaceState() { assert.fail('ordinary route must not change') } } }
  runInNewContext(source, { window: other })
  const index = readFileSync('index.html', 'utf8')
  assert.ok(index.indexOf('/newsletter-confirmation.js') < index.indexOf('googletagmanager'))
  const analytics = index.match(/<!-- Google Analytics -->\s*<script>([\s\S]*?)<\/script>/)[1]
  for (const pathname of ['/newsletter/confirm', '/newsletter/unsubscribe']) {
    const browser = { location: { pathname, search: `?token=${token}` } }
    runInNewContext(analytics, { window: browser, document: { createElement() { assert.fail('private newsletter links must not load analytics') } } })
    assert.equal(browser.gtag, undefined)
    assert.equal(isUtilityPath(pathname), true)
  }
  assert.equal(isUtilityPath('/newsletters'), false)
})

test('shared signup form uses confirmation API and never writes subscription flags directly', () => {
  const source = readFileSync('src/components/newsletter/NewsletterForm.jsx', 'utf8')
  assert.match(source, /requestNewsletterSignup\(email, source\)/)
  assert.doesNotMatch(source, /newsletter_subscribers|\.insert\(|confirmed:\s*true/)
  assert.match(source, /Check your inbox to confirm/)
  const initialUtility = readFileSync('scripts/prerender.mjs', 'utf8')
  assert.match(initialUtility, /'\/newsletter\/confirm'/)
})

test('signup forwards the hidden honeypot field so the endpoint can drop form-filling bots', async () => {
  const bodies = []
  const transport = async (url, options) => { bodies.push(JSON.parse(options.body)); return Response.json({ success: true }) }
  await requestNewsletterSignup('person@invalid.test', 'homepage', { config, transport })
  await requestNewsletterSignup('person@invalid.test', 'homepage', { config, transport, website: 'https://spam.invalid' })
  assert.equal(bodies[0].website, '')
  assert.equal(bodies[1].website, 'https://spam.invalid')
  const html = renderToStaticMarkup(React.createElement(component('src/components/newsletter/NewsletterForm.jsx'), { source: 'homepage' }))
  assert.match(html, /name="website"/)
  assert.match(html, /tabindex="-1"/i)
  assert.match(html, /aria-hidden="true"/)
})
