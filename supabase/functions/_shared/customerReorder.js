import {digest} from './emailHealth.js'
import {buildReorderAudience} from './reorderAudience.js'
const PAGE=1000, MAX_PAGES=100, PREVIEW_TTL=15*60*1000
export const REORDER_FROM='Driveshaft Cable <admin@driveshaftcable.com>'
export const REORDER_REPLY_TO='admin@driveshaftcable.com'
export const REORDER_TABLE_FIELDS={
 orders:'id,email,name,company,phone,shipping_address,status,payment_status,created_at,reorder_reminder_sent_at,winback_email_sent_at,testimonial_request_sent_at',
 subscribers:'id,email,status,source,confirmed,confirmed_at,subscribed_at,unsubscribed_at',
 attempts:'id,automation,entity_id,dedupe_key,status,provider_id,started_at',
 receipts:'id,email,campaign_id,cycle,sent_at',
 holds:'email_hash,reason,is_active',
}
const tables={orders:'orders',subscribers:'newsletter_subscribers',attempts:'email_attempts',receipts:'email_campaign_recipients',holds:'customer_reorder_holds'}
async function rows(db,table,fields){
 const all=[]
 for(let page=0;page<MAX_PAGES;page++){
  const order=table==='customer_reorder_holds'?'email_hash':'id'
  const {data,error}=await db.from(table).select(fields).order(order).range(page*PAGE,page*PAGE+PAGE-1)
  if(error||!Array.isArray(data))throw Error('Reorder data unavailable')
  all.push(...data);if(data.length<PAGE)return all
 }
 throw Error('Reorder pagination incomplete')
}
export async function loadReorderDatabase(db){
 const pairs=await Promise.all(Object.entries(tables).map(async([key,table])=>[key,await rows(db,table,REORDER_TABLE_FIELDS[key])]))
 return Object.fromEntries(pairs)
}
export async function loadReorderData(db,provider){return {...await loadReorderDatabase(db),...await provider.state()}}
export function newCapability(){return Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('')}
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
export const validCapability=token=>typeof token==='string'&&/^[a-f0-9]{64}$/.test(token)
const htmlEscape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export function reorderMessage(subject,bodyText,token,{siteOrigin='https://driveshaftcable.com',functionOrigin,postalAddress}={}){
 if(!validCapability(token)||!functionOrigin||typeof postalAddress!=='string'||postalAddress.length<10)throw Error('Unsubscribe capability unavailable')
 const visible=`${siteOrigin}/newsletter/unsubscribe?token=${token}`
 const oneClick=`${functionOrigin}/customer-reorder-unsubscribe?token=${token}`
 let text=bodyText.replaceAll('{{{RESEND_UNSUBSCRIBE_URL}}}',visible).replaceAll('{{UNSUBSCRIBE_URL}}',visible)
 if(!text.includes(postalAddress))text+=`\n\nDriveshaft Cable\n${postalAddress}`
 if(!text.includes(visible))text+=`\n\nUnsubscribe from marketing emails: ${visible}`
 const paragraphs=text.split(/\n\n+/).map(part=>`<p style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#111111;margin:0 0 16px">${htmlEscape(part).replace(/https:\/\/[^\s<]+/g,url=>`<a href="${url}" style="color:#856000;text-decoration:underline">${url}</a>`).replaceAll('\n','<br>')}</p>`).join('')
 const html=`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${htmlEscape(subject)}</title></head><body style="margin:0;background-color:#ffffff"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding-top:24px;padding-right:16px;padding-bottom:24px;padding-left:16px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%"><tr><td>${paragraphs}</td></tr></table></td></tr></table></body></html>`
 return {from:REORDER_FROM,reply_to:REORDER_REPLY_TO,subject,text,html,headers:{'List-Unsubscribe':`<${oneClick}>`,'List-Unsubscribe-Post':'List-Unsubscribe=One-Click'}}
}
function validContent(subject,text){return typeof subject==='string'&&subject.trim().length>0&&subject.length<=200&&!/[\r\n]/.test(subject)&&typeof text==='string'&&text.trim().length>0&&text.length<=20000}
async function template(db){const {data,error}=await db.from('customer_reorder_settings').select('subject,body_text,postal_address').eq('id',true).maybeSingle();if(error||!data||(!validContent(data.subject,data.body_text)||typeof data.postal_address!=='string'||data.postal_address.length<10))throw Error('Approved reorder template unavailable');return data}
const safeResult=(result={})=>Object.fromEntries(['accepted','failed','uncertain','skipped','remaining','considered'].map(key=>[key,Number.isSafeInteger(result[key])?result[key]:0]))
export function createCustomerReorderHandler({db,authorize,provider,loadData=null,loadMemberData=null,clock=Date.now,capability=newCapability,functionOrigin}){
 const load=loadData||(()=>loadReorderData(db,provider))
 const reloadMember=loadMemberData||(loadData?(()=>loadData()):(async(member,initial)=>({...await loadReorderDatabase(db),...await provider.memberState(member,initial)})))
 const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Content-Type':'application/json','Cache-Control':'no-store'}
 const json=(body,status=200)=>Response.json(body,{status,headers})
 return async req=>{
  if(req.method==='OPTIONS')return new Response('ok',{headers})
  if(req.method!=='POST')return json({error:'Method not allowed'},405)
  const userId=await authorize(req)
  if(!userId)return json({error:'Active administrator access is required.'},401)
  try{
   const raw=await req.text();if(raw.length>50000)return json({error:'Request is too large.'},400)
   const input=JSON.parse(raw)
   if(!input||Array.isArray(input)||!['template','preview','send'].includes(input.action)||['recipients','emails','audience','scheduledAt'].some(key=>key in input))return json({error:'Use the server-reviewed reorder audience.'},400)
   if(input.action==='template')return json({template:await template(db)})
   if(input.action==='preview'){
    const current=await template(db),subject=input.subject??current.subject,bodyText=input.bodyText??current.body_text
    if(!validContent(subject,bodyText))return json({error:'Enter a subject and message within the displayed limits.'},400)
    const data=await load(),audience=await buildReorderAudience(data,clock())
    const members=audience.eligible.slice(0,50)
    if(!members.length)return json({preview:null,eligible:[],counts:audience.counts,checkedAt:audience.checkedAt,totalEligible:audience.eligible.length})
    const token=capability(),now=clock(),expires=new Date(now+PREVIEW_TTL).toISOString()
    const {data:preview,error}=await db.from('customer_reorder_previews').insert({created_by:userId,capability_hash:await digest(token),subject:subject.trim(),body_text:bodyText,postal_address:current.postal_address,recipients:members,created_at:new Date(now).toISOString(),expires_at:expires}).select('id').single()
    if(error||!preview?.id)throw Error('Preview storage unavailable')
    return json({preview:{id:preview.id,token,expiresAt:expires},eligible:members.map(({email,name,company,orderId,orderCreatedAt})=>({email,name,company,orderId,orderCreatedAt})),counts:audience.counts,checkedAt:audience.checkedAt,totalEligible:audience.eligible.length})
   }
   if(!UUID.test(input.previewId||'')||!validCapability(input.token))return json({error:'Refresh the recipient preview before sending.'},400)
   if(Object.keys(input).some(key=>!['action','previewId','token'].includes(key)))return json({error:'The message and recipients are frozen in the preview.'},400)
   const {data:preview,error}=await db.from('customer_reorder_previews').select('*').eq('id',input.previewId).eq('created_by',userId).eq('capability_hash',await digest(input.token)).maybeSingle()
   if(error||!preview)return json({error:'This preview is unavailable. Refresh the preview.'},400)
   if(preview.status==='complete'||preview.status==='review')return json({duplicate:true,previewId:preview.id,...safeResult(preview.result),requiresReview:preview.status==='review'})
   if(preview.status!=='draft')return json({error:'This preview is already processing. Check its existing send history before retrying.'},409)
   if(Date.parse(preview.expires_at)<=clock())return json({error:'This preview expired. Refresh it before sending.'},409)
   const {data:claimed,error:claimError}=await db.from('customer_reorder_previews').update({status:'sending',claimed_at:new Date(clock()).toISOString()}).eq('id',preview.id).eq('status','draft').eq('created_by',userId).gt('expires_at',new Date(clock()).toISOString()).select('id').maybeSingle()
   if(claimError)throw Error('Preview claim unavailable')
   if(!claimed)return json({error:'This preview is already processing. Check its send history.'},409)
   const started=clock()
   const result={accepted:0,failed:0,uncertain:0,skipped:0,remaining:0,considered:preview.recipients.length}
   let campaignId
   try{
    const initial=await load()
    const {data:campaign,error:campaignError}=await db.from('email_campaigns').insert({subject:preview.subject,html_content:`<!-- customer-reorder-preview:${preview.id} -->\n<pre>${htmlEscape(preview.body_text)}</pre>`,send_type:'immediate',status:'draft',is_active:false,next_send_at:null}).select('id').single()
    if(campaignError||!campaign?.id)throw Error('Campaign receipt unavailable')
    campaignId=campaign.id
    const attach=await db.from('customer_reorder_previews').update({campaign_id:campaignId}).eq('id',preview.id);if(attach.error)throw Error('Preview receipt unavailable')
    for(let index=0;index<preview.recipients.length;index++){
     if(clock()-started>=45000){result.remaining=preview.recipients.length-index;break}
     const frozen=preview.recipients[index]
     const fresh=await buildReorderAudience(await reloadMember(frozen,initial),clock()),eligible=new Map(fresh.eligible.map(row=>[row.email,row]))
     if(clock()-started>=45000){result.remaining=preview.recipients.length-index;break}
     const current=eligible.get(frozen.email)
     if(!current||current.orderId!==frozen.orderId||current.subscriberId!==frozen.subscriberId||current.dedupeKey!==frozen.dedupeKey){result.skipped++;continue}
     const sendClaim=await db.from('email_attempts').insert({automation:'customer-reorder',entity_id:current.orderId,dedupe_key:current.dedupeKey}).select('id').single()
     if(sendClaim.error){if(sendClaim.error.code==='23505'){result.skipped++;continue}throw Error('Recipient claim unavailable')}
     const attemptId=sendClaim.data.id,token=capability()
     const saved=await db.from('marketing_unsubscribe_links').insert({token_hash:await digest(token),subscriber_id:current.subscriberId})
     if(saved.error){await db.from('email_attempts').update({status:'rejected',reason:'unsubscribe_link_unavailable',finished_at:new Date(clock()).toISOString()}).eq('id',attemptId);result.failed++;continue}
     let outcome
     try{outcome=await provider.send({...reorderMessage(preview.subject,preview.body_text,token,{functionOrigin,postalAddress:preview.postal_address}),to:[current.email]},current.idempotencyKey)}catch{outcome={status:'uncertain'}}
     const status=outcome?.status==='accepted'&&typeof outcome.id==='string'&&outcome.id.trim()?'accepted':outcome?.status==='rejected'?'rejected':'uncertain'
     const recorded=await db.from('email_attempts').update({status,provider_id:status==='accepted'?outcome.id:null,reason:status==='accepted'?null:status==='rejected'?'provider_rejected':'provider_outcome_unknown',finished_at:new Date(clock()).toISOString()}).eq('id',attemptId)
     if(recorded.error)throw Error('Provider outcome requires review')
     if(status==='accepted'){
      result.accepted++
      const receipt=await db.from('email_campaign_recipients').upsert({campaign_id:campaignId,email:current.email,cycle:1},{onConflict:'campaign_id,cycle,email',ignoreDuplicates:true})
      if(receipt.error)throw Error('Recipient receipt unavailable')
     }else if(status==='rejected')result.failed++
     else result.uncertain++
    }
    const history=await db.from('email_campaign_sends').insert({campaign_id:campaignId,sent_count:result.accepted,failed_count:result.failed+result.uncertain,total_recipients:result.considered});if(history.error)throw Error('History unavailable')
    const state=result.failed||result.uncertain?'review':'complete'
    const saved=await db.from('customer_reorder_previews').update({status:state,result}).eq('id',preview.id);if(saved.error)throw Error('Result receipt unavailable')
    await db.from('email_campaigns').update({status:state==='complete'?'sent':'review',last_sent_at:new Date(clock()).toISOString(),is_active:false,next_send_at:null}).eq('id',campaignId)
    return json({previewId:preview.id,campaignId,...result,requiresReview:state==='review'})
   }catch{
    await db.from('customer_reorder_previews').update({status:'review',result:{...result,uncertain:Math.max(1,result.uncertain)}}).eq('id',preview.id)
    return json({error:'This send needs review. Check the existing campaign and email history before starting another send.',previewId:preview.id,campaignId,...result,requiresReview:true},503)
   }
  }catch{return json({error:'Reorder email data is unavailable. No additional send was started; refresh or inspect the existing email history.'},503)}
 }
}
