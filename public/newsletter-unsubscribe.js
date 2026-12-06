// Keep unsubscribe capabilities out of analytics, referrers and persistent storage.
(function () {
  if (window.location.pathname !== '/newsletter/unsubscribe' && window.location.pathname !== '/newsletter/unsubscribe/') return
  try {
    var token = new URLSearchParams(window.location.search).get('token') || ''
    if (/^[a-f0-9]{64}$/.test(token)) window.__newsletterUnsubscribeToken = token
    window.history.replaceState(null, '', window.location.pathname)
    var meta = document.createElement('meta')
    meta.name = 'referrer'; meta.content = 'no-referrer'; document.head.appendChild(meta)
  } catch (_) { /* The page still rejects missing/invalid capabilities. */ }
})()
