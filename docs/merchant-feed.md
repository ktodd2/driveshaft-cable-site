# Public Merchant Center feed

The `merchant-feed` Edge Function is a read-only RSS 2.0 / Google product feed, served as `application/rss+xml; charset=utf-8`.
It reads current public `products`, `product_inventory` and `sales` rows on each
GET or HEAD. It does not create a Merchant Center account, submit products,
establish Google approval, change catalog data or launch paid advertising.

## Deployment and data access

- Deploy the function publicly with gateway JWT verification disabled, for
  example `supabase functions deploy merchant-feed --no-verify-jwt`. This is an
  intentional public catalog endpoint, not an authenticated administrative API.
- Use `SUPABASE_URL` and the existing `STORE_SUPABASE_PUBLISHABLE_KEY` override,
  or `SUPABASE_PUBLISHABLE_KEYS.store_web`. Modern publishable keys are read by
  `supabaseKeys.js` and transported through `createApiClient`.
- It never uses a service/secret key or forwards caller Authorization/cookies.
  An anonymous client with session persistence and refresh disabled is subject
  to the storefront's existing SELECT RLS policies. No grants or writes are added.
- All three queries have explicit public projections. No customer, order,
  loyalty, coupon, referral or analytics table is read. Only active storefront
  products are listed. Inventory is restricted to those product IDs.
- The direct source URL is
  `https://twrihhyfvomqiqbxkitc.supabase.co/functions/v1/merchant-feed`. The website redirect `https://driveshaftcable.com/merchant-feed.xml` was also
  configured and publicly verified on December 5, 2026.
- Check the public URL without an API key: HTTP 200, XML content type, four
  expected current offer IDs, valid XML, correct prices/images/stock. HEAD must
  return the same status/cache headers with no body. The endpoint was deployed and publicly verified on December 5, 2026;
  it has not been submitted to Google.

## Price and stock rules

The database is the sole runtime source. There are no hardcoded fallback prices.
Each offer uses its product's configured minimum quantity and its own highest
applicable volume tier. The shared `salePricing.js` applies currently active
public sales after that tier, rounds the unit price once, then multiplies by
the minimum quantity. Standard and XL quantities never combine for a tier.

`price` contains the regular minimum-order total. A lower active public price
adds `sale_price` and the intersection of its actual sale windows as
`sale_price_effective_date`. Paused, future and expired sales do not apply;
expiry is exclusive, matching checkout. Personalized returning-customer prices,
codes and referral discounts are excluded. U.S. tax and shipping are excluded.

The following are December 5, 2026 review examples, not runtime constants:

| Stable feed ID (actual SKU) | Minimum offer | Regular offer total |
| --- | --- | ---: |
| KTDC-001 | 10 Standard cables at $3 | $30.00 |
| KTDC-XL-001 | 10 XL cables at $5 | $50.00 |
| KTDC-CUT-001 | One cutter | $25.00 |
| KTDC-VBC-18 | One manufacturer 10-pack | $21.99 |

Bolt ordering, pricing and inventory count **packs**. The feed never multiplies
a pack's price by ten again. Optional `ct` unit-pricing measures express the
contained individual count; they do not change the offer price or stock unit.
`multipack` is omitted because minimum quantities and manufacturer-created packs
do not establish retailer-created multipacks.

Only stock sufficient for the entire configured minimum is `in_stock`.
Otherwise that minimum-order offer is `out_of_stock`. This conservative feed
choice leaves checkout's existing ability to sell remaining stock below its
normal minimum unchanged. Unknown/missing stock fails the feed; it is not
guessed to be available. No unsupported preorder/backorder promises are added.

## Identifiers, copy and media

The existing SKU is `g:id`, not a fabricated GTIN or manufacturer MPN. Changing
an SKU changes Google's offer identity; coordinate such changes rather than
creating a duplicate source. GTIN, MPN and `identifier_exists` remain omitted
until verified. `Driveshaft Cable` is used as the confirmed own-brand cable
brand only; manufacturer brands for cutters and bolts remain unverified and
are omitted. Missing verified identifiers can limit Google visibility.

Titles/descriptions come from public catalog fields and disclose minimum-order
units or 10-pack semantics. XML markup and illegal XML characters are escaped
or removed. Images are actual catalog values, resolved against the storefront
origin. Only HTTPS storefront media and Supabase public `product-images`
storage paths without credentials/query tokens are emitted. Signed/private
storage URLs are rejected, and a product with no usable image fails the feed.

## Failure and freshness behavior

GET/HEAD return HTTP 503 and `Cache-Control: no-store` if any source query fails,
the catalog is empty, required prices/quantities/images/stock are invalid, IDs
duplicate, or a zero-price promotion cannot represent a valid retail offer.
Error bodies are generic and do not expose database errors, keys or caller data.
Unsupported methods return 405 without reading data. No write path exists.

Successful responses use `public, max-age=60, must-revalidate`, shortened to
before the next relevant sale start/end. There is no stale-while-revalidate or
stale-if-error. Public reads are paginated rather than capped at the first
1,000 rows. A dynamic endpoint is current when fetched; it does not make Google
fetch continuously. Configure a daily scheduled fetch and manually refresh
after material price/stock changes when Merchant Center access is available.

## Merchant Center setup still required

As of the live account audit on December 5, all three signed-in Google accounts
reported no Merchant Center account access. Publishing XML does not resolve
business account creation, verification/claiming or Google review.

Once authorized account access exists, use the feed for English, USD, United
States free listings, avoiding duplicate sources. Configure current published
account-level policies from [shipping and returns](https://driveshaftcable.com/shipping-returns):

- Lower 48 states and DC: shipping is $14.95 below a $200 merchandise subtotal,
  $20 from $200 through $599.99, and free at $600 or more.
  Other supported U.S. destinations (Alaska, Hawaii, territories and military
  addresses) retain $20 below $600 and free shipping at $600 or more.
  Thresholds use merchandise after volume/public sales and before separate loyalty,
  code or referral savings, excluding tax and shipping. Orders dispatch by UPS Ground the next business day, Monday–Friday.
  Use carrier-calculated UPS Ground transit estimates in Merchant Center.
- Returns are by mail for new, unused items within 90 days after delivery,
  with a 20% restocking fee; customer pays return shipping. Contact admin@driveshaftcable.com. Approved refunds are issued
  within five business days. New/unused condition and the 20% restocking fee were confirmed by the owner on December 5. Returns are for refunds only; exchanges are not offered.

The feed intentionally has no per-product flat shipping override that would
erase the regional rates or $600 order-level threshold, nor invented policy labels.
Website code and shipping structured data do not update account-level Merchant
Center or Search Console shipping settings; those settings can override the markup.
Configure and
read back account policies, fetch processing and each free-listing approval
state before representing products as approved.

## Validation and official references

Run `node --test tests/unit/merchantFeed.test.mjs`. Tests cover actual endpoint
wiring, public/RLS reads, pagination, minimum/tier/pack arithmetic, sale
boundaries and rounding, conservative inventory, XML/media handling, absence of
private data, GET/HEAD semantics and noncacheable failures.

- [Google price and minimum quantities](https://support.google.com/merchants/answer/6324371?hl=en)
- [Google product data specification](https://support.google.com/merchants/answer/7052112?hl=en)
- [Retailer-created multipacks](https://support.google.com/merchants/answer/6324488?hl=en)
- [Identifiers](https://support.google.com/merchants/answer/160161?hl=en)
- [Identifier exists](https://support.google.com/merchants/answer/6324478?hl=en)
- [Scheduled source fetches](https://support.google.com/merchants/answer/14991445?hl=en)
- [Free listings](https://support.google.com/merchants/answer/13889434?hl=en)
- [Shipping policy configuration precedence](https://developers.google.com/search/docs/appearance/structured-data/shipping-policy#combining-multiple-shipping-configurations)
