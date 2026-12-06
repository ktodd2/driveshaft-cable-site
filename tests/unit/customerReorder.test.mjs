import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCustomerReorderHandler,reorderMessage} from '../../supabase/functions/_shared/customerReorder.js'
import {createReorderProvider} from '../../supabase/functions/_shared/reorderProvider.js'
import {digest} from '../../supabase/functions/_shared/emailHealth.js'
const now=Date.parse('2026-12-05T23:00:00Z'),user='10000000-0000-4000-8000-000000000001'
const clone=value=>structuredClone(value)
class MemoryDB{
 constructor(){this.tables={customer_reorder_settings:[{id:true,subject:'Cable restock',body_text:'Review current cables.\n\nUnsubscribe: {{UNSUBSCRIBE_URL}}',postal_address:'Fixture Mailing Address, TX 77000'}],customer_reorder_previews:[],email_campaigns:[],email_attempts:[],marketing_unsubscribe_links:[],email_campaign_recipients:[],email_campaign_sends:[]};this.serial=0;this.fail=null}
 from(table){const db=this;return new class{
  mode='select';filters=[];values=null;start=0;end=Infinity
  select(){return this} order(){return this} range(a,b){this.start=a;this.end=b;return this}
  eq(key,value){this.filters.push(row=>row[key]===value);return this}
  gt(key,value){this.filters.push(row=>Date.parse(row[key])>Date.parse(value));return this}
  insert(value){this.mode='insert';this.values=Array.isArray(value)?value:[value];return this}
  upsert(value){this.mode='upsert';this.values=Array.isArray(value)?value:[value];return this}
  update(value){this.mode='update';this.values=value;return this}
  async run(){
   if(db.fail===`${table}:${this.mode}`)return {error:{code:'unavailable'}}
   const rows=db.tables[table]||(db.tables[table]=[])
   let result=[]
   if(this.mode==='select')result=rows.filter(row=>this.filters.every(f=>f(row))).slice(this.start,this.end+1)
   else if(this.mode==='update'){for(const row of rows)if(this.filters.every(f=>f(row))){Object.assign(row,clone(this.values));result.push(row)}}
   else for(const value of this.values){
    if(table==='email_attempts'&&rows.some(row=>row.dedupe_key===value.dedupe_key||(row.automation==='customer-reorder'&&value.automation==='customer-reorder'&&row.entity_id===value.entity_id)))return {error:{code:'23505'}}
    if(this.mode==='upsert'&&table==='email_campaign_recipients'&&rows.some(row=>row.email===value.email&&row.campaign_id===value.campaign_id))continue
    const row={...clone(value),id:value.id||(table==='customer_reorder_previews'?`20000000-0000-4000-8000-${String(++db.serial).padStart(12,'0')}`:++db.serial)}
    if(table==='customer_reorder_previews')row.status||='draft'
    if(table==='email_attempts'){row.status||='pending';row.started_at||=new Date(now).toISOString()}
    if(table==='email_campaign_recipients')row.sent_at||=new Date(now).toISOString()
    rows.push(row);result.push(row)
   }
   return {data:clone(result),error:null}
  }
  async single(){const r=await this.run();return r.error?r:{data:r.data[0]||null,error:null}}
  maybeSingle(){return this.single()}
  then(resolve,reject){return this.run().then(resolve,reject)}
 }}
}
function fixture(count=1){
 const db=new MemoryDB(),state={orders:[],subscribers:[],providerContacts:[],suppressions:[],holds:[]},sent=[]
 for(let i=0;i<count;i++){
  const email=`buyer${i}@example.test`,orderId=`30000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`
  state.orders.push({id:orderId,email,name:`Buyer Number${i}`,company:`Fleet Number${i}`,phone:`713555${String(i).padStart(4,'0')}`,payment_status:'paid',status:'delivered',shipping_address:{country:'US'},created_at:'2026-03-01T00:00:00Z'})
  state.subscribers.push({id:`subscriber${i}`,email,source:'footer',status:'active',confirmed:true,unsubscribed_at:null})
  state.providerContacts.push({id:`contact${i}`,email,unsubscribed:false})
 }
 const load=async()=>({...clone(state),attempts:clone(db.tables.email_attempts),receipts:clone(db.tables.email_campaign_recipients)})
 const provider={send:async(message,key)=>{sent.push({message,key});return {status:'accepted',id:`email${sent.length}`}}}
 let actor=user,clockValue=now
 const handler=createCustomerReorderHandler({db,authorize:async()=>actor,provider,loadData:load,clock:()=>clockValue,capability:()=>String(db.serial+1).padStart(64,'a'),functionOrigin:'https://project.supabase.co/functions/v1'})
 const request=async body=>{const response=await handler(new Request('https://fixture/customer-reorder',{method:'POST',body:JSON.stringify(body)}));return {status:response.status,...await response.json()}}
 return {db,state,sent,provider,request,handler,setActor:value=>actor=value,setClock:value=>clockValue=value}
}
async function preview(f){return f.request({action:'preview'})}
const send=(f,p)=>f.request({action:'send',previewId:p.preview.id,token:p.preview.token})
test('only an active admin can read a template, and a frozen preview stores a hash rather than its raw capability',async()=>{
 const f=fixture();f.setActor(null);assert.equal((await f.request({action:'template'})).status,401);assert.equal(f.db.tables.customer_reorder_previews.length,0)
 f.setActor(user);const p=await preview(f);assert.equal(p.eligible.length,1);assert.equal(f.db.tables.customer_reorder_previews[0].capability_hash,await digest(p.preview.token));assert.ok(!JSON.stringify(f.db.tables).includes(`\"token\":\"${p.preview.token}`))
 assert.equal((await f.request({action:'preview',recipients:['other@example.test']})).status,400)
})
test('forged/expired/another-admin capabilities cannot send or replace frozen content',async()=>{
 const f=fixture(),p=await preview(f)
 f.setActor('another-admin');assert.equal((await send(f,p)).status,400);f.setActor(user)
 assert.equal((await f.request({action:'send',previewId:p.preview.id,token:'b'.repeat(64)})).status,400)
 assert.equal((await f.request({action:'send',previewId:p.preview.id,token:p.preview.token,subject:'changed'})).status,400)
 f.setClock(now+15*60000);assert.equal((await send(f,p)).status,409);assert.equal(f.sent.length,0)
})
test('send uses frozen message, claims exactly one order cycle, and repeated/concurrent requests do not resend',async()=>{
 const f=fixture(),p=await preview(f)
 const results=await Promise.all([send(f,p),send(f,p)])
 assert.equal(f.sent.length,1);assert.equal(results.filter(r=>r.accepted===1).length,1)
 assert.equal(f.sent[0].message.from,'Driveshaft Cable <admin@driveshaftcable.com>');assert.equal(f.sent[0].message.reply_to,'admin@driveshaftcable.com')
 assert.equal(f.db.tables.email_attempts[0].status,'accepted');assert.equal(f.db.tables.email_campaign_recipients.length,1)
 assert.equal((await send(f,p)).duplicate,true);assert.equal(f.sent.length,1)
 assert.equal((await preview(f)).eligible.length,0)
 assert.equal(f.db.tables.email_campaigns[0].is_active,false)
})
test('a purchase or opt-out arriving after preview prevents that frozen recipient from being sent',async()=>{
 for(const change of [f=>f.state.subscribers[0].unsubscribed_at=new Date(now).toISOString(),f=>f.state.orders.push({...f.state.orders[0],id:'new-order',created_at:new Date(now).toISOString()})]){
  const f=fixture(),p=await preview(f);change(f)
  const result=await send(f,p);assert.equal(result.skipped,1);assert.equal(f.sent.length,0);assert.equal(f.db.tables.email_attempts.length,0)
 }
})
test('a second customer opting out during a batch is rechecked before its claim',async()=>{
 const f=fixture(2),p=await preview(f)
 f.provider.send=async(message,key)=>{f.sent.push({message,key});f.state.subscribers[1].unsubscribed_at=new Date(now).toISOString();return {status:'accepted',id:'first'}}
 const r=await send(f,p);assert.equal(r.accepted,1);assert.equal(r.skipped,1);assert.equal(f.sent.length,1);assert.equal(f.db.tables.email_attempts.length,1)
})
test('the short total budget leaves unprocessed recipients unclaimed for a fresh preview',async()=>{
 const f=fixture(2),p=await preview(f)
 f.provider.send=async(message,key)=>{f.sent.push({message,key});f.setClock(now+45001);return {status:'accepted',id:'first'}}
 const r=await send(f,p);assert.equal(r.accepted,1);assert.equal(r.remaining,1);assert.equal(f.db.tables.email_attempts.length,1)
 const next=await preview(f);assert.equal(next.eligible.length,1)
})
test('uncertain provider outcomes and receipt failures are held instead of retried',async()=>{
 const f=fixture(),p=await preview(f);f.provider.send=async()=>{throw Error('timeout')}
 const r=await send(f,p);assert.equal(r.uncertain,1);assert.equal(r.requiresReview,true);assert.equal(f.db.tables.email_attempts[0].status,'uncertain');assert.equal((await preview(f)).eligible.length,0)
 const g=fixture(),pg=await preview(g);g.db.fail='email_campaign_recipients:upsert';const outcome=await send(g,pg)
 assert.equal(outcome.status,503);assert.equal(g.db.tables.email_attempts[0].status,'accepted');assert.equal((await preview(g)).eligible.length,0)
})
test('message contains a real visible unsubscribe URL, one-click headers and mandatory postal footer',()=>{
 const message=reorderMessage('Subject','Shop https://driveshaftcable.com/products?a=1&b=2\n\n<script>bad</script>','a'.repeat(64),{functionOrigin:'https://project.supabase.co/functions/v1',postalAddress:'Fixture Address, TX 77000'})
 assert.match(message.text,/Fixture Address/);assert.match(message.text,/newsletter\/unsubscribe\?token=/);assert.match(message.headers['List-Unsubscribe'],/customer-reorder-unsubscribe\?token=/);assert.equal(message.headers['List-Unsubscribe-Post'],'List-Unsubscribe=One-Click')
 assert.ok(!message.html.includes('<script>'));assert.match(message.html,/&lt;script&gt;/);assert.match(message.html,/a=1&amp;b=2/)
})
test('provider treats malformed success IDs as uncertain and checks current contact opt-outs',async()=>{
 const calls=[];const provider=createReorderProvider('fixture',{pause:async()=>{},transport:async(url,init)=>{calls.push({url,init});return url.includes('/contacts/')?Response.json({id:'c',email:'buyer@example.test',unsubscribed:true}):Response.json({id:'   '})}})
 assert.equal((await provider.send({to:['buyer@example.test']},'stable-key')).status,'uncertain')
 const state=await provider.memberState({email:'buyer@example.test',contactId:'c'},{providerContacts:[{id:'c',email:'buyer@example.test',unsubscribed:false}],suppressions:[]});assert.equal(state.providerContacts[0].unsubscribed,true);assert.equal(calls[0].init.headers['Idempotency-Key'],'stable-key')
})
