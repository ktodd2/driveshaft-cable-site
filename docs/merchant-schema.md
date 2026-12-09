# Product and merchant policy markup

Product pages publish one `Offer` per product, using the total price of the minimum purchasable order. For example, ten Standard cables at $3 each produce an offer price of $30. A bolt order quantity of one is one ten-bolt pack, so its offer price is the pack price. The minimum-order total is visible beside purchasing controls, including after a shopper selects another quantity.

The fetched catalog row and the existing cart pricing functions determine the minimum-order price. Active public sales are included in the prerender snapshot and seeded before rendering/hydration without a cart persistence write. Inventory controls availability: zero is OutOfStock; unknown inventory omits availability; a final partial order uses its reduced minimum. Live hooks still refresh the public data. Static initial HTML is refreshed on deployment; scheduled sale boundaries can still require a fresh deployment for initial HTML.

Quantity tiers remain visible on the page. They are not multiple sellers and are not emitted as AggregateOffer or competing active prices. SKU is retained; no manufacturer MPN, GTIN, review, or rating is fabricated. Product additional properties describe the standard ordering increment and bolt pack contents.

The Shipping & Returns page defines the merchant's ShippingService and MerchantReturnPolicy. Product offers reference these policies using the IDs and shapes documented by Google. Shipping amounts and the lower-48 region list come directly from the same `supabase/functions/_shared/shippingPolicy.js` constants used by checkout.

| Merchandise subtotal | Lower 48 states and DC | Other supported U.S. destinations |
| --- | ---: | ---: |
| Below $200 | $14.95 | $20 |
| $200–$599.99 | $20 | $20 |
| $600 or more | Free | Free |

Qualifying merchandise is after volume pricing and active public sales, before separate loyalty, discount-code or referral savings, excluding tax and shipping. Product/cart estimates assume the lower 48 or DC; checkout uses the destination. Existing payment snapshots are not repriced.

The markup has three `ShippingConditions`: a U.S. baseline of $20 for $0–$599.99, a $14.95 lower-48/DC condition for $0–$199.99, and U.S. free shipping from exactly $600. The first two intentionally overlap: Google documents that the lowest applicable shipping cost wins. At $200 the discounted condition ends; at $600 both paid conditions end. Every condition explicitly sets `addressCountry: "US"`, so none defaults to worldwide shipping. The discounted condition uses an `addressRegion` array of the 48 contiguous state codes plus `DC`; no country prefix, postal codes, or military routing codes are mixed into that array. The broad U.S. condition preserves the existing standard policy without incorrectly presenting `AA`, `AE`, or `AP` as ISO subdivisions.

Handling remains one business day. There is no invented carrier transit duration. Returns retain the owner's 90-day window, customer-paid return postage and existing 20% restocking fee; this shipping update does not change returns.

Current sources consulted November 1, 2026:

- https://support.google.com/merchants/answer/6386198 — bulk pricing uses the total minimum purchasable quantity.
- https://developers.google.com/search/docs/appearance/structured-data/merchant-listing — one Offer, availability, and cross-page policy references.
- https://developers.google.com/search/docs/appearance/structured-data/shipping-policy — ShippingService, orderValue boundaries and handling duration.
- https://developers.google.com/search/docs/appearance/structured-data/return-policy — finite return window and ReturnFeesCustomerResponsibility.

Shipping references rechecked December 9, 2026:

- https://developers.google.com/search/docs/appearance/structured-data/shipping-policy — multiple conditions use the lowest applicable cost, `orderValue` bounds, ISO region codes and configuration precedence.
- https://developers.google.com/search/docs/appearance/structured-data/merchant-listing — the free-shipping example uses an `addressRegion` array in `DefinedRegion`.
- https://schema.org/DefinedRegion — geographic regions represented by country and region values.
- https://pe.usps.com/text/dmm300/703.htm — `AA`, `AE`, and `AP` are military postal addressing designations.

Validation covers minimum cable orders, bolt packs, cutter units, active sale prices, unknown/out-of-stock and partial stock, shipping boundaries in every supported region, public image URLs, and prohibited fabricated identifiers. Schema tests resolve all applicable rates using Google's documented lowest-cost rule and compare them with checkout at $199.99, $200, $599.99, and $600. The production build verifies all generated JSON-LD, canonicals and sitemap coverage. Run Google's Rich Results Test after deployment. Merchant Center account/feed settings are not changed by this code; any submitted product prices must use the same minimum-order price and pack definition. Account-level settings in Merchant Center, the API or Search Console can override website markup and must be checked separately before claiming Google's displayed shipping rates have changed.
