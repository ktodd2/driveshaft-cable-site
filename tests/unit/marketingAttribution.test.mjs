import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sanitizeMarketing,marketingMetadata,marketingFromMetadata,recordMarketingAttribution,isPublicMarketingPath} from '../../supabase/functions/_shared/marketingAttribution.js'
import {captureMarketingContext} from '../../src/lib/marketingAttribution.js'
import {campaignReport} from '../../src/lib/campaignReporting.js'
const now=Date.parse('2026-12-05T20:00:00Z')
const valid={allowed:true,source:'facebook',medium:'organic_social',campaign:'demo_dec2026',landing_path:'/driveshaft-tie-up-demo',captured_at:new Date(now).toISOString(),method:'utm'}
function browser(search='',referrer=''){
 const storage=new Map()
 return {location:{origin:'https://driveshaftcable.com',pathname:'/',search},document:{referrer},navigator:{},dataLayer:[],sessionStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)}}
}
test('campaign sanitizer strips unknown fields and rejects unsafe values or expired records',()=>{
 assert.deepEqual(sanitizeMarketing({...valid,email:'private@example.test',gclid:'secret'},now),{source:'facebook',medium:'organic_social',campaign:'demo_dec2026',landing_path:'/driveshaft-tie-up-demo',captured_at:valid.captured_at,method:'utm'})
 for(const patch of [{allowed:false},{source:'buyer@example.test'},{landing_path:'/cart/recover/secret'},{campaign:'email@example.test'},{landing_path:'https://example.test'},{captured_at:new Date(now-86400001).toISOString()},{captured_at:new Date(now+60001).toISOString()}])assert.equal(sanitizeMarketing({...valid,...patch},now),null)
 for(const path of ['/admin','/checkout/success','/products/demo?email=x','//evil.test','/blog/x/trailing'])assert.equal(isPublicMarketingPath(path),false)
 assert.deepEqual(marketingFromMetadata(marketingMetadata(valid,now),now),sanitizeMarketing(valid,now))
})
test('tab campaign survives internal navigation, newer explicit tags replace it, and expiry clears it',()=>{
 const b=browser('?utm_source=facebook&utm_medium=organic_social&utm_campaign=demo_dec2026&email=private')
 const first=captureMarketingContext(b,now);assert.equal(first.campaign,'demo_dec2026');assert.ok(!JSON.stringify(first).includes('private'))
 b.location={...b.location,pathname:'/products/driveshaft-cable',search:''};assert.deepEqual(captureMarketingContext(b,now+100),first)
 b.location.pathname='/checkout';assert.deepEqual(captureMarketingContext(b,now+200),first)
 b.location={...b.location,pathname:'/',search:'?utm_source=google&utm_medium=cpc&utm_campaign=search_dec2026'};assert.equal(captureMarketingContext(b,now+300).source,'google')
 b.location.pathname='/checkout';assert.equal(captureMarketingContext(b,now+86401000),null)
})
test('consent denial, opt-out and GPC clear existing campaign without altering consent',()=>{
 for(const block of [b=>b.navigator.globalPrivacyControl=true,b=>b['ga-disable-G-SDQTZK079P']=true,b=>b.dataLayer.push(['consent','update',{analytics_storage:'denied'}])]){
  const b=browser('?utm_source=facebook&utm_medium=paid');captureMarketingContext(b,now);block(b)
  assert.equal(captureMarketingContext(b,now+1),null);assert.equal(b.sessionStorage.getItem('dsc-campaign-v1'),null)
 }
})
test('referrer basis distinguishes untagged Facebook from known paid search and never stores click IDs',()=>{
 assert.equal(captureMarketingContext(browser('','https://l.facebook.com/redirect?email=private'),now).medium,'referral')
 const row=captureMarketingContext(browser('?gclid=private-click-id'),now);assert.equal(row.medium,'cpc');assert.ok(!JSON.stringify(row).includes('private-click-id'))
})
test('attribution storage failures are nonblocking and retries ignore duplicates',async()=>{
 let options,row
 const db={from:table=>{assert.equal(table,'order_marketing_attribution');return {upsert:(value,opts)=>{row=value;options=opts;return {abortSignal:async()=>({error:null})}}}}}
 assert.equal(await recordMarketingAttribution(db,'order-fixture',sanitizeMarketing(valid,now)),'recorded');assert.equal(row.order_id,'order-fixture');assert.equal(options.ignoreDuplicates,true)
 assert.equal(await recordMarketingAttribution({from(){throw Error('offline')}},'order-fixture',valid),'unavailable')
})
test('reports count unique orders, preserve unattributed history, and exclude shipping and tax',()=>{
 const orders=[{id:'a',subtotal_cents:3000,discount_cents:300,total_cents:5000},{id:'b',subtotal_cents:5000,discount_cents:0},{id:'a',subtotal_cents:3000,discount_cents:300},{id:'c'}]
 const report=campaignReport(orders,[{order_id:'a',source:'facebook',medium:'paid',campaign:'demo'}])
 assert.equal(report.find(row=>row.source==='facebook').merchandiseCents,2700)
 assert.equal(report.find(row=>row.source==='Unattributed').orders,2)
 assert.equal(report.find(row=>row.source==='Unattributed').unknownAmounts,1)
})
