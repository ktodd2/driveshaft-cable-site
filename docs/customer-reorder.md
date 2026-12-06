# 60-day customer reorder emails

The **60-Day Customer Restock** card in Admin → Email & health uses the dedicated
`customer-reorder` endpoint. It never calls the existing broad campaign sender.
Both preview and send require a current authenticated user whose database admin
record is active. There is no cron or service-key dispatch authorization on this
endpoint; any daily Codex workflow uses the signed-in admin interface.

## Audience

The server reads complete current order, subscriber, provider preference,
suppression, email-attempt, campaign-receipt and manual-hold sources. Any failed
or incomplete source blocks the preview/send rather than returning a partial list.
It selects recorded paid U.S. customers whose latest paid order was placed at
least 60 × 24 hours ago and whose paid orders are recorded delivered. A newer
paid order resets the wait. Delivery uses recorded status, not a new carrier or
Stripe verification; legacy delivered records need not have `delivered_at`.

Email permission must be active and confirmed with a genuine website signup
source: `footer`, `homepage`, `exit_intent`, `blog-inline` or `checkout_optin_v1`.
A purchase, an imported contact, a preselected checkbox or an old confirmation
backfill does not establish permission. Real opt-outs and provider suppressions
apply across known Gmail aliases. Pending/unconfirmed subscribers stay excluded.

Other holds include seven full previous America/Chicago calendar dates plus
today with marketing/customer contact, recent unfinished checkouts, paid orders
not recorded delivered, refund/dispute status, identity ambiguity, and private
owner-entered service/refund holds. Phone, person or company matches that link
different email identities are conservatively held for review. They are not
silently merged or mailed. External mailbox/refund history must be reflected in
manual holds or reviewed by the owner/authorized daily workflow before sending.
No payment, shipment or refund record is modified to make someone eligible.

## Preview and dispatch

A preview creates a private row with the selected subject, message, mailing
address and up to 50 eligible order cycles. Its random 256-bit capability is
stored only as a hash, is bound to the authenticated admin ID, and expires after
15 minutes. Editing the message invalidates the UI preview. The send request
accepts only the preview ID and capability, never a client-supplied audience.

The preview is atomically claimed once. Before each recipient claim, the server
reloads the current database eligibility sources and the mailbox's current
provider preferences. A different/latest order, opt-out or new hold skips that
recipient. The initial provider suppression snapshot is complete, and Resend also
enforces current suppressions at delivery. A 45-second budget leaves remaining
order cycles unclaimed for a new preview; it does not schedule or blindly retry.

Each recipient is claimed durably in `email_attempts` before provider submission:

```
idempotency key = dsc-reorder/v1/{latest-paid-order-id}/{sha256(normalized-email)}
dedupe key = sha256(idempotency key)
automation = customer-reorder
entity_id = latest-paid-order-id
```

A partial unique index on `email_attempts(entity_id)` for `customer-reorder` also
prevents the same order being sent twice if a subscribed Gmail alias changes
between concurrent previews. Accepted, pending, uncertain and rejected claims
remain held for that order cycle. A new paid order starts a new cycle after its
own 60-day wait. Pending or uncertain outcomes require provider/history review;
they are never automatically retried after an idempotency window expires.

Messages use `admin@driveshaftcable.com` for From and Reply-To. The private saved
mailing address and a working unsubscribe link are enforced even if the admin
edits the message. Text is escaped into email HTML. Provider acceptance is logged
separately from delivery; no acceptance response claims a delivered email.
Campaign receipt rows remain inactive and cannot be picked up by the broad
campaign dispatcher.

## Unsubscribe

Every new reorder message contains a visible `/newsletter/unsubscribe` link and
RFC8058 `List-Unsubscribe` / `List-Unsubscribe-Post` headers. Capabilities are
random, single-purpose, hash-only database records tied to a subscriber ID. No
email address appears in the URL. API-key rotation does not invalidate these
unsubscribe records. A link visit/GET never mutates preferences; the page requires
an explicit button, while mailbox providers can use the authenticated one-click
POST. Token query/hash data is scrubbed before analytics and referrers.

A valid unsubscribe stops all actual known canonical Gmail/Googlemail aliases in
subscriber, order and provider data. No phone/company expansion or invented
address is used. Existing source/confirmation evidence is preserved; any missing
known alias gets an unsubscribed tombstone. Database opt-outs are committed before
provider access. Failed provider sync retains a private pending-address list and
the customer sees a truthful pending state with a retry button. Receipts and
shipping updates are unaffected. Owner maintenance can inspect pending
`marketing_unsubscribe_links.provider_sync_status` records and finish provider
sync without undoing the database opt-out.

## Private storage and deployment

Migration `20261205234709_customer_reorder_campaigns.sql` adds:

- `customer_reorder_settings`: owner-approved subject/body and mailing address.
- `customer_reorder_previews`: short-lived frozen admin capabilities and results.
- `customer_reorder_holds`: hashed identities with service/refund/identity reasons.
- `marketing_unsubscribe_links`: hashed capabilities and durable provider-sync state.

All four have RLS enabled and anonymous/ordinary-auth privileges revoked. Only
active admins can read hashed holds directly; settings, preview content and
unsubscribe capabilities are available only to the service-side code.

Apply the migration, seed the approved private template/mailing address and
known external holds, then deploy both functions and the frontend. The admin
function performs its own user-JWT/active-admin authorization. The unsubscribe
function must be public at the gateway because mailbox providers cannot supply a
Supabase JWT; its capability verification supplies authorization. Invalid public
POST probes must not send or update preferences.

Check for and disable only an obsolete reorder scheduler during cutover. Do not
add a second server cron or change welcome, winback, tracking or other schedules.
No job is created by this migration or these functions.

Tests: `node --test tests/unit/reorderAudience.test.mjs tests/unit/customerReorder.test.mjs tests/unit/reorderUnsubscribe.test.mjs`.
Official references: [Resend consent rules](https://resend.com/legal/acceptable-use),
[unsubscribe behavior](https://resend.com/docs/knowledge-base/should-i-add-an-unsubscribe-link),
[Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).
