import { getLiveSales, useCartStore } from '../stores/cartStore'
import { blocksReturningCustomerDiscount } from '../../supabase/functions/_shared/salePricing.js'

export const LOYALTY_SALE_NOTICE = 'The 20% sitewide sale does not combine with the returning-customer discount.'

export function useLoyaltySaleNotice() {
  // The app refreshes this revision at sale start and expiry as well as on fetch.
  useCartStore(state => state.salesLoadedAt)
  return blocksReturningCustomerDiscount(getLiveSales()) ? LOYALTY_SALE_NOTICE : null
}
