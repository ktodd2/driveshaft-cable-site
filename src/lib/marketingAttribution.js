import { analyticsAllowed } from './purchaseAnalytics.js'
import { sanitizeMarketing, isPublicMarketingPath } from '../../supabase/functions/_shared/marketingAttribution.js'
const KEY='dsc-campaign-v1'
const token=value=>typeof value==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/.test(value)?value:null
function stored(browser,now){try{return sanitizeMarketing({allowed:true,...JSON.parse(browser.sessionStorage.getItem(KEY)||'null')},now)}catch{return null}}
function clear(browser){try{browser.sessionStorage.removeItem(KEY)}catch{/* Disabled storage does not affect shopping. */}}
export function captureMarketingContext(browser=window,now=Date.now()){
 try{
  if(!analyticsAllowed(browser)){clear(browser);return null}
  const prior=stored(browser,now)
  const path=browser.location.pathname
  if(!isPublicMarketingPath(path))return prior?{allowed:true,...prior}:null
  const params=new URLSearchParams(browser.location.search)
  const source=token(params.get('utm_source')),medium=token(params.get('utm_medium'))
  let campaign=null
  if(source&&medium){
   campaign={source,medium,method:'utm'}
   for(const key of ['campaign','content','term']){const value=token(params.get(`utm_${key}`));if(value)campaign[key]=value}
  }else if(params.has('gclid'))campaign={source:'google',medium:'cpc',method:'click_marker'}
  else if(!prior){
   let host=''
   try{const ref=new URL(browser.document?.referrer);if(ref.origin!==browser.location.origin)host=ref.hostname.toLowerCase()}catch{/* No external referrer. */}
   if(/(^|\.)facebook\.com$/.test(host)||host==='fb.com')campaign={source:'facebook',medium:'referral',method:'referrer'}
   else if(/(^|\.)instagram\.com$/.test(host))campaign={source:'instagram',medium:'referral',method:'referrer'}
   else if(/(^|\.)google\.[a-z.]+$/.test(host))campaign={source:'google',medium:'organic',method:'referrer'}
   else if(host==='bing.com'||host==='www.bing.com')campaign={source:'bing',medium:'organic',method:'referrer'}
   else if(host)campaign={source:'other',medium:'referral',method:'referrer'}
   else campaign={source:'direct',medium:'none',method:'direct'}
  }
  // Retain the first campaign through internal navigation. A later explicit campaign can replace it.
  const safe=campaign?sanitizeMarketing({allowed:true,...campaign,landing_path:path,captured_at:new Date(now).toISOString()},now):prior
  if(safe){try{browser.sessionStorage.setItem(KEY,JSON.stringify(safe))}catch{/* No durable capture without storage. */}}
  else clear(browser)
  return safe?{allowed:true,...safe}:null
 }catch{return null}
}
