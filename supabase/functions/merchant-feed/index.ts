import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.118.0'
import { createApiClient } from '../_shared/supabaseTransport.js'
import { getSupabasePublishableKey } from '../_shared/supabaseKeys.js'
import { createMerchantFeedHandler, loadMerchantFeedData } from '../_shared/merchantFeed.js'

// Public and read-only. Never forward caller Authorization/cookies or use a
// service/secret key: the same anon RLS policies as the storefront must apply.
Deno.serve(createMerchantFeedHandler(async () => {
  const url = Deno.env.get('SUPABASE_URL')
  const key = getSupabasePublishableKey()
  if (!url || !key) throw new Error('Public catalog is not configured')
  const db = createApiClient(createClient, url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  return await loadMerchantFeedData(db)
}))
