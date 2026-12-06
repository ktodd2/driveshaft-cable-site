import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.118.0'
import {createApiClient} from '../_shared/supabaseTransport.js'
import {getSupabaseSecretKey} from '../_shared/supabaseKeys.js'
import {createReorderProvider} from '../_shared/reorderProvider.js'
import {createReorderUnsubscribeHandler} from '../_shared/reorderUnsubscribe.js'
// The unguessable, hash-verified unsubscribe-only capability authenticates POST.
// No caller email or user-supplied subscriber ID is accepted.
const db=createApiClient(createClient,Deno.env.get('SUPABASE_URL')!,getSupabaseSecretKey()!)
const provider=createReorderProvider(Deno.env.get('RESEND_API_KEY')!)
Deno.serve(createReorderUnsubscribeHandler({db,provider}))
