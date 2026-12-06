# Optional checkout email updates

Checkout starts with an unchecked, optional checkbox for Driveshaft Cable restock reminders and product updates. The choice is independent of shipping/customer fields, totals and the private payment-retry identity. It is not required to buy, does not change prices, and does not control order receipts or shipping notifications.

After checkout preparation succeeds, an explicit checked choice requests the existing public `newsletter-subscribe` endpoint. It runs independently of payment navigation; any subscription failure is contained. Duplicate preparation attempts for the same email during the mounted checkout share one request. The browser never writes subscriber flags or treats payment as consent.

New checkout requests use source `checkout_optin_v1`. The existing endpoint stores a pending, unconfirmed subscription and a timestamped confirmation request. It preserves an existing opt-out until the recipient explicitly confirms the emailed token. An already confirmed active subscriber is unchanged. The recipient's confirmation sets `confirmed_at` and clears the token; only then can marketing treat the subscription as confirmed. Do not treat a past order, a legacy `customer-import` row or a bulk confirmation timestamp as affirmative consent.

The shared footer/blog/modal signup form now uses this same confirmation API instead of attempting an anonymous database insert. Success wording asks the recipient to check their inbox, rather than claiming the subscription is already active.

The formerly missing `/newsletter/confirm` page requires an explicit button press and POST; simply opening or scanning a link does not subscribe. Its token stays in memory, is scrubbed from the URL before third-party scripts, and is never stored in browser storage or Analytics. Both the utility shell and rendered page are noindex. Analytics has an independent path guard if the scrubber is unavailable.

No newsletter backend code was changed: downloaded deployed `newsletter-subscribe` v17 and `newsletter-confirm` v16 exactly matched the repository. No live test subscription/email was created. Backend mail, payment, tax, stock and existing opt-out data remain untouched.

Deployment must include the Render rewrite `/newsletter/confirm` → `/newsletter/confirm/index.html`; updating render.yaml alone does not update the existing Dashboard rules. Verify the canonical path serves a noindex initial shell and the checkbox renders unchecked before release is called complete.

The related customer-reorder feature owns the dedicated unsubscribe page/API. Its /newsletter/unsubscribe path has matching token scrubber, GA exclusion, noindex utility shell and Render rewrite. Do not label that feature released until its separate endpoint/migration tests and public URL readback pass.
