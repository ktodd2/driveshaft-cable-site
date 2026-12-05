// Campaign codes only: no contact details, click IDs, full URLs or arbitrary query strings.
const TOKEN=/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/
const PUBLIC_PATH=/^\/(?:$|(?:products|blog)(?:\/[a-z0-9][a-z0-9-]{0,119})?\/?$|(?:about|contact|faq|shipping-returns|instructions|quote|driveshaft-tie-up-demo)\/?$)/
export const MARKETING_TTL_MS=24*60*60*1000
export const isPublicMarketingPath=path=>typeof path==='string'&&path.length<=160&&PUBLIC_PATH.test(path)
export function sanitizeMarketing(value,now=Date.now()){
 try{
 if(!value||value.allowed!==true||typeof value.source!=='string'||typeof value.medium!=='string'||!TOKEN.test(value.source)||!TOKEN.test(value.medium)||!isPublicMarketingPath(value.landing_path)||!['utm','click_marker','referrer','direct'].includes(value.method))return null
 const time=Date.parse(value.captured_at)
 if(!Number.isFinite(time)||time>now+60000||now-time>MARKETING_TTL_MS)return null
 const result={source:value.source.toLowerCase(),medium:value.medium.toLowerCase(),landing_path:value.landing_path,captured_at:new Date(time).toISOString(),method:value.method}
 for(const key of ['campaign','content','term'])if(value[key]!=null&&value[key]!==''){if(typeof value[key]!=='string'||!TOKEN.test(value[key]))return null;result[key]=value[key]}
 return result
 }catch{return null}
}
export function marketingMetadata(value,now=Date.now()){
 const safe=sanitizeMarketing(value,now)
 return safe?Object.fromEntries(Object.entries(safe).map(([key,val])=>[`mk_${key}`,val])):{}
}
export function marketingFromMetadata(metadata,now=Date.now()){
 return sanitizeMarketing({allowed:true,...Object.fromEntries(Object.entries(metadata||{}).filter(([key])=>key.startsWith('mk_')).map(([key,value])=>[key.slice(3),value]))},now)
}
// Best effort only; never affect pricing, payment binding or retries. First capture is immutable.
export async function recordMarketingAttribution(db,orderId,value){
 if(!value||!orderId)return 'skipped'
 try{
  const query=db.from('order_marketing_attribution').upsert({order_id:orderId,...value},{onConflict:'order_id',ignoreDuplicates:true})
  const {error}=await query.abortSignal(AbortSignal.timeout(800))
  return error?'unavailable':'recorded'
 }catch{return 'unavailable'}
}
