export const CHECKOUT_EMAIL_OPT_IN_DEFAULT = false
export const CHECKOUT_EMAIL_OPT_IN_SOURCE = 'checkout_optin_v1'
export const CHECKOUT_EMAIL_OPT_IN_LABEL = 'Email me restock reminders and product updates from Driveshaft Cable.'
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function settings(config) {
  return config || {
    url: import.meta.env?.VITE_SUPABASE_URL,
    publishableKey: import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY,
  }
}

// The existing endpoint stores pending/confirmed=false. Its email confirmation,
// not checkout or payment, establishes the subscription.
// `website` is the form's hidden honeypot field. Real visitors never see or
// fill it; the endpoint answers a filled one with a fake success and sends no mail.
export async function requestNewsletterSignup(email, source, { transport = fetch, config, website = '' } = {}) {
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : ''
  if (normalized.length > 254 || !EMAIL.test(normalized)) return { status: 'invalid' }
  const { url, publishableKey } = settings(config)
  if (!url || !publishableKey) return { status: 'error' }
  try {
    const response = await transport(`${url.replace(/\/$/, '')}/functions/v1/newsletter-subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: publishableKey },
      body: JSON.stringify({ email: normalized, source, website: typeof website === 'string' ? website.slice(0, 240) : '' }),
      signal: AbortSignal.timeout(8000),
    })
    const result = await response.json()
    return response.ok && result?.success === true ? { status: 'requested' } : { status: 'error' }
  } catch { return { status: 'error' } }
}

// Memory only. Editing or retrying the payment never re-sends a confirmation for
// the same address during this checkout visit. No choice enters payment identity.
export function createCheckoutNewsletterRequest(request = requestNewsletterSignup) {
  const requests = new Map()
  return ({ optedIn, email }) => {
    if (optedIn !== true) return Promise.resolve({ status: 'skipped' })
    const normalized = typeof email === 'string' ? email.trim().toLowerCase() : ''
    if (!EMAIL.test(normalized) || normalized.length > 254) return Promise.resolve({ status: 'invalid' })
    if (!requests.has(normalized)) {
      requests.set(normalized, Promise.resolve().then(() => request(normalized, CHECKOUT_EMAIL_OPT_IN_SOURCE))
        .catch(() => ({ status: 'error' })))
    }
    return requests.get(normalized)
  }
}

export function readNewsletterConfirmationToken(browser = window) {
  let token = browser.__newsletterConfirmationToken
  if (typeof token !== 'string') token = new URLSearchParams(browser.location.search).get('token') || ''
  if (browser.location.search || browser.location.hash) browser.history.replaceState(null, '', browser.location.pathname)
  return TOKEN.test(token) ? token : ''
}

export async function confirmNewsletterToken(token, { transport = fetch, config } = {}) {
  if (!TOKEN.test(token || '')) return { status: 'invalid' }
  const { url, publishableKey } = settings(config)
  if (!url || !publishableKey) return { status: 'error' }
  try {
    const response = await transport(`${url.replace(/\/$/, '')}/functions/v1/newsletter-confirm`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: publishableKey },
      body: JSON.stringify({ token }), signal: AbortSignal.timeout(8000),
    })
    const result = await response.json()
    if (response.ok && result?.success === true) return { status: 'confirmed' }
    return { status: [400, 404].includes(response.status) ? 'invalid' : 'error' }
  } catch { return { status: 'error' } }
}

// Link scanners and page effects cannot call this. The page's explicit button
// starts one request; rapid duplicate clicks share its outcome.
export function createNewsletterConfirmationAttempt(confirm = confirmNewsletterToken) {
  let attempt
  return token => {
    if (!attempt) attempt = Promise.resolve().then(() => confirm(token)).catch(() => ({ status: 'error' }))
    return attempt
  }
}
