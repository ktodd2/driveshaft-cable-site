import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.118.0'
import {createApiClient} from '../_shared/supabaseTransport.js'
import {getSupabaseSecretKey,getSupabasePublishableKey} from '../_shared/supabaseKeys.js'
import {isActiveAdmin} from '../_shared/storeAuthorization.js'
import {createCustomerReorderHandler} from '../_shared/customerReorder.js'
import {createReorderProvider} from '../_shared/reorderProvider.js'
const url=Deno.env.get('SUPABASE_URL')!
const db=createApiClient(createClient,url,getSupabaseSecretKey()!,{global:{fetch:(input:RequestInfo|URL,init?:RequestInit)=>fetch(input,{...init,signal:init?.signal||AbortSignal.timeout(8000)})}})
const provider=createReorderProvider(Deno.env.get('RESEND_API_KEY')!)
const authorize=async(req:Request)=>{
 const token=(req.headers.get('Authorization')||'').replace(/^Bearer\s+/i,'')
 if(!token)return null
 try{
  const client=createApiClient(createClient,url,getSupabasePublishableKey()!,{global:{headers:{Authorization:`Bearer ${token}`}}})
  const {data,error}=await client.auth.getUser(token)
  return !error&&data?.user&&await isActiveAdmin(client,data.user.id)?data.user.id:null
 }catch{return null}
}
Deno.serve(createCustomerReorderHandler({db,authorize,provider,functionOrigin:`${url}/functions/v1`}))
