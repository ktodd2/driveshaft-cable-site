import {canonicalReorderEmail} from './reorderAudience.js'
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
export function createReorderProvider(apiKey,{transport=fetch,pause=wait}={}){
 if(!apiKey)throw Error('Email provider is not configured')
 async function request(path,init={}){
  await pause(600)
  const response=await transport(`https://api.resend.com${path}`,{...init,headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json',...(init.headers||{})},signal:AbortSignal.timeout(12000)})
  let body;try{body=await response.json()}catch{body=null}
  return {response,body}
 }
 async function list(resource){
  const all=[],seen=new Set();let after=''
  for(let page=0;page<1000;page++){
   const {response,body}=await request(`/${resource}?limit=100${after?`&after=${encodeURIComponent(after)}`:''}`)
   if(!response.ok||!Array.isArray(body?.data)||typeof body.has_more!=='boolean')throw Error('Provider preference check unavailable')
   for(const row of body.data){
    if(typeof row.id!=='string'||!row.id||typeof row.email!=='string'||!row.email.includes('@')||(resource==='contacts'&&typeof row.unsubscribed!=='boolean'))throw Error('Provider preference data incomplete')
   }
   all.push(...body.data)
   if(!body.has_more)return all
   const next=body.data.at(-1)?.id;if(!next||seen.has(next))throw Error('Provider pagination incomplete')
   seen.add(next);after=next
  }
  throw Error('Provider pagination incomplete')
 }
 return {
  async state(){return {providerContacts:await list('contacts'),suppressions:await list('suppressions')}},
  async memberState(member,initial){
   // Re-read current opt-outs for every known alias of this mailbox immediately
   // before the per-order claim. Provider suppression is also enforced by Resend.
   const canonical=canonicalReorderEmail(member.email)
   const existing=initial.providerContacts.filter(row=>canonicalReorderEmail(row.email)===canonical)
   const lookups=existing.length?existing:[{email:member.email,id:null}]
   const updated=[]
   for(const prior of lookups){
    const {response,body}=await request(`/contacts/${encodeURIComponent(prior.id||prior.email)}`)
    if(response.status===404&&!prior.id)continue
    const row=body?.data?.email?body.data:body
    if(!response.ok||typeof row?.id!=='string'||typeof row.email!=='string'||typeof row.unsubscribed!=='boolean'||canonicalReorderEmail(row.email)!==canonical)throw Error('Current provider preference unavailable')
    updated.push(row)
   }
   return {providerContacts:initial.providerContacts.filter(row=>canonicalReorderEmail(row.email)!==canonical).concat(updated),suppressions:initial.suppressions}
  },
  async send(message,idempotencyKey){
   try{
    const {response,body}=await request('/emails',{method:'POST',headers:{'Idempotency-Key':idempotencyKey},body:JSON.stringify(message)})
    if(response.ok&&typeof body?.id==='string'&&body.id.trim())return {status:'accepted',id:body.id}
    return {status:response.status>=400&&response.status<500&&response.status!==429?'rejected':'uncertain'}
   }catch{return {status:'uncertain'}}
  },
  async unsubscribe(email){
   try{const {response}=await request(`/contacts/${encodeURIComponent(email)}`,{method:'PATCH',body:JSON.stringify({unsubscribed:true})});return response.ok||response.status===404}catch{return false}
  },
 }
}
