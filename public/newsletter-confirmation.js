// Before third-party scripts: confirmation tokens stay in memory, not URLs,
// browser storage, analytics or referrers. Opening the link confirms nothing.
(function () {
  if (!/^\/newsletter\/confirm\/?$/.test(window.location.pathname)) return;
  var token = new URLSearchParams(window.location.search).get('token') || '';
  window.__newsletterConfirmationToken = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token) ? token : '';
  window.history.replaceState(null, '', window.location.pathname);
  var meta = document.createElement('meta');
  meta.name = 'referrer'; meta.content = 'no-referrer'; document.head.appendChild(meta);
})();
