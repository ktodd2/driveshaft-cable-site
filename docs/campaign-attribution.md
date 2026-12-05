# Campaign-to-order reporting

New eligible visits retain allowlisted campaign codes in sessionStorage for at most 24 hours within the current tab. Explicit UTM source/medium override earlier context before checkout; internal navigation does not. Public landing paths only; no URL query, full referrer, contact fields, or advertising click ID is retained. GPC, explicit Analytics denial and the existing GA opt-out stop capture and clear the local record.

The first secure checkout freezes this context in its existing idempotent Stripe parameter snapshot. Later retries cannot overwrite it or change payment identity. A bounded, best-effort server insert copies the same context into `order_marketing_attribution`; failure never changes payment success. No historical purchase replay or attribution backfill occurs. Payment, tax, stock, mail and pricing behavior are unchanged.

The table permits service-role inserts only and active-admin reads through RLS. Public users and ordinary authenticated users cannot read it. Administrators see Campaign orders on `/admin/analytics`, scoped to the existing selected UTC dates and all products. Merchandise excludes shipping and tax and subtracts recorded discounts; refunds are not reconciled. Unknown amounts are incomplete. This report shows captured campaign associations, not incremental sales, ROAS or proof of causation. Existing GA4 purchases already carry genuine client/session IDs; this change does not claim to repair Google's historical `(not set)` revenue.

Use campaign codes without personal data, e.g.:

- Facebook organic demo: `https://driveshaftcable.com/driveshaft-tie-up-demo?utm_source=fb&utm_medium=organic_social&utm_campaign=operator_demo_dec2026&utm_content=portrait20`
- Instagram demo: `https://driveshaftcable.com/driveshaft-tie-up-demo?utm_source=instagram&utm_medium=organic_social&utm_campaign=operator_demo_dec2026&utm_content=portrait20`
- Facebook paid test (separate budget decision): `https://driveshaftcable.com/products/driveshaft-cable?utm_source=fb&utm_medium=paid&utm_campaign=operator_demo_dec2026&utm_content=portrait20`
- Existing customer restock draft: `https://driveshaftcable.com/products?utm_source=customer_email&utm_medium=email&utm_campaign=restock_dec2026`
- Dealer introduction draft: `https://driveshaftcable.com/quote?utm_source=dealer_outreach&utm_medium=email&utm_campaign=dealer_dec2026`

Deploy migration first, then `create-secure-checkout` with its existing verify_jwt=false (public checkout with private retry capability), then frontend. Rollback frontend/edge code if necessary; retain the additive private table and captured records. Feed and video can deploy independently. Validate with unit tests and browser mock checkout; never create a live payment simply to test attribution.
