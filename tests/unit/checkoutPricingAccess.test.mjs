import {test} from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {runInNewContext} from 'node:vm'
const compiled=await build({entryPoints:['supabase/functions/_shared/checkoutPricing.ts'],bundle:true,write:false,platform:'node',format:'cjs',plugins:[{name:'offline-supabase',setup(b){b.onResolve({filter:/^https:/},args=>({path:args.path,namespace:'offline'}));b.onLoad({filter:/.*/,namespace:'offline'},()=>({contents:'export const createClient=()=>{throw Error("No network")};export default class Stripe{}',loader:'js'}))}}]})
function loadPriceCheckout(Clock=Date){const module={exports:{}};runInNewContext(compiled.outputFiles[0].text,{module,exports:module.exports,console:{warn(){}},Date:Clock,Error,Map,Math,Number});return module.exports.priceCheckout}
const priceCheckout=loadPriceCheckout()
function priceCheckoutAt(iso){const now=Date.parse(iso);return loadPriceCheckout(class extends Date{constructor(...args){super(...(args.length?args:[now]))}static now(){return now}})}
function fixture({repeat=false,lookupError=false,product='cable',stock=10000,sale=false,sales=null,taxError=false}={}){
 const products={cable:{id:'cable',name:'Catalog Cable',is_active:true,is_storefront:true,base_price_cents:300,tiers:[{min:200,price:245},{min:100,price:270}],min_order_quantity:10,order_quantity_step:1},cutter:{id:'cutter',name:'Cutter',is_active:true,is_storefront:true,base_price_cents:2500,tiers:[],min_order_quantity:1,order_quantity_step:1}}
 const calls=[],taxes=[]
 const db={rpc:async(name,args)=>{calls.push([name,args]);assert.equal(name,'checkout_repeat_customer');return lookupError?{error:{message:'offline'}}:{data:repeat}},from(table){const filters=[];const q={select(){return q},eq(k,v){filters.push([k,v]);return q},lte(){return q},gt(){return q},single:async()=>({data:table==='products'?products[filters.find(x=>x[0]==='id')?.[1]||product]:{stock_quantity:stock}}),maybeSingle:async()=>({data:null}),then(resolve){assert.equal(table,'sales');return Promise.resolve({data:sales||(sale?[{id:'sale',scope:'sitewide',discount_percent:10,is_active:true,starts_at:'2000-01-01',ends_at:'2999-01-01'}]:[])}).then(resolve)}};return q}}
 const stripe={tax:{calculations:{create:async params=>{taxes.push(params);if(taxError)throw Error('offline');return {tax_amount_exclusive:200,id:'taxcalc_fixture'}}}}}
 const input={items:[{productId:product,quantity:product==='cutter'?1:200}],customer:{email:'fixture@invalid.test',address1:'123 Fixture',city:'Houston',state:'TX',zip:'77001',country:'US'},discountCode:'WELCOME5'}
 return {db,stripe,input,calls,taxes,products}
}
test('actual server price preserves volume tiers, sales, loyalty/code stacking and pre-loyalty shipping threshold',async()=>{
 const f=fixture({repeat:true,sale:true});const p=await priceCheckout(f.db,f.stripe,f.input)
 assert.equal(p.lines[0].unitPrice,221);assert.equal(p.subtotalCents,44200);assert.equal(p.discountCents,6630);assert.equal(p.discountSource,'combined');assert.equal(p.shippingCents,2000);assert.equal(p.totalCents,39770)
 f.input.items[0].quantity=300;const large=await priceCheckout(f.db,f.stripe,f.input);assert.equal(large.subtotalCents,66300);assert.equal(large.shippingCents,0);assert.equal(large.totalCents,56555)
 assert.ok(f.calls.every(([name])=>name==='checkout_repeat_customer'),'pricing API requests only minimal membership boolean')
})
test('new customer code remains five percent and shipping/tax are separate from discounted merchandise',async()=>{
 const f=fixture({product:'cutter'});const p=await priceCheckout(f.db,f.stripe,f.input)
 assert.equal(p.subtotalCents,2500);assert.equal(p.discountCents,125);assert.equal(p.discountSource,'code');assert.equal(p.shippingCents,1495);assert.equal(p.taxCents,200);assert.equal(p.totalCents,4070)
 assert.equal(f.taxes[0].line_items[0].amount,2375)
 assert.equal(f.taxes[0].shipping_cost.amount,1495,'Stripe Tax receives the destination-priced shipping amount')
})

test('actual server quote uses exact shipping boundaries before separate loyalty and coupon discounts',async()=>{
 for(const [subtotal,shipping] of [[19999,1495],[20000,2000],[59999,2000],[60000,0]]){
  const f=fixture({repeat:true,product:'cutter'})
  f.products.cutter.base_price_cents=subtotal
  const p=await priceCheckout(f.db,f.stripe,f.input)
  assert.equal(p.subtotalCents,subtotal)
  assert.equal(p.discountCents,Math.round(subtotal*.10)+Math.round(subtotal*.05))
  assert.equal(p.shippingCents,shipping,`subtotal ${subtotal} stays in its tier despite discounts`)
  assert.equal(p.totalCents,subtotal-p.discountCents+shipping+200)
  assert.equal(f.taxes[0].shipping_cost?.amount||0,shipping)
 }
})

test('actual server quote recalculates destination rates and keeps incomplete-address probes free of tax side effects',async()=>{
 const f=fixture({product:'cutter'});f.input.customer.email='';f.input.customer.zip='';f.input.discountCode=''
 for(const [state,fee] of [['TX',1495],['Alaska',2000],[' hAwAiI ',2000],['PR',2000],['Armed Forces Pacific',2000],['District of Columbia',1495],['',1495],['TXX',2000],['Texas',1495]]){
  f.input.customer.state=state
  const p=await priceCheckout(f.db,f.stripe,f.input)
  assert.equal(p.shippingCents,fee,state)
  assert.equal(p.taxCalculationId,null)
  assert.equal(p.taxCents,0)
 }
 assert.equal(f.taxes.length,0,'missing ZIP must not create a Stripe Tax calculation')
 assert.equal(f.calls.length,0,'missing email must not look up customers')
})

test('mixed-product volume prices and active sales determine shipping before order discounts',async()=>{
 const f=fixture({repeat:true,sale:true,product:'cutter'})
 f.input.items=[{productId:'cable',quantity:50},{productId:'cutter',quantity:2}]
 const p=await priceCheckout(f.db,f.stripe,f.input)
 assert.equal(p.subtotalCents,18000,'the active sale moves the $200 merchandise basket below the small-order threshold')
 assert.equal(p.shippingCents,1495)
 assert.equal(p.discountCents,2700,'loyalty and coupon apply after the qualifying subtotal')
 assert.equal(p.totalCents,16995)
 const noSale=fixture({repeat:true,product:'cutter'});noSale.input.items=f.input.items
 const regular=await priceCheckout(noSale.db,noSale.stripe,noSale.input)
 assert.equal(regular.subtotalCents,20000)
 assert.equal(regular.discountCents,3000)
 assert.equal(regular.shippingCents,2000,'a separate discount cannot turn a $200 basket into a small-order rate')
 assert.equal(regular.totalCents,19200)
})
test('stock, hidden products, invalid quantities and unavailable loyalty lookup fail before payment',async()=>{
 const f=fixture({lookupError:true});await assert.rejects(()=>priceCheckout(f.db,f.stripe,f.input),/verify pricing/)
 const empty=fixture({stock:0});await assert.rejects(()=>priceCheckout(empty.db,empty.stripe,empty.input),/quantities/)
 const hidden=fixture();hidden.products.cable.is_storefront=false;await assert.rejects(()=>priceCheckout(hidden.db,hidden.stripe,hidden.input),/unavailable/)
 const partial=fixture({stock:3});partial.input.items[0].quantity=3;assert.equal((await priceCheckout(partial.db,partial.stripe,partial.input)).lines[0].quantity,3,'existing below-minimum remaining stock purchase remains possible')
})
test('quote tax failures surface while payment preparation retains the existing explicit fail-open policy',async()=>{
 const f=fixture({taxError:true});await assert.rejects(()=>priceCheckout(f.db,f.stripe,f.input),/calculate tax/)
 const p=await priceCheckout(f.db,f.stripe,f.input,{failTaxOpen:true});assert.equal(p.taxCents,0);assert.equal(p.taxCalculationId,null)
})

test('sale, loyalty, coupon and referral all stack, retaining tax/shipping and a zero floor',async()=>{
 const f=fixture({repeat:true,sale:true})
 f.input.referralCode='FIXTURE'
 const original=f.db.rpc
 f.db.rpc=async(name,args)=>name==='referral_quote_code'?{data:{buyer_discount_bps:500}}:original(name,args)
 const p=await priceCheckout(f.db,f.stripe,f.input,{referralEnabled:true})
 assert.equal(p.subtotalCents,44200)
 assert.equal(p.baseDiscountCents,6630)
 assert.equal(p.referralDiscountCents,2210)
 assert.equal(p.discountCents,8840)
 assert.equal(p.totalCents,37560)
 f.db.rpc=async(name,args)=>name==='referral_quote_code'?{data:{buyer_discount_bps:10000}}:original(name,args)
 const capped=await priceCheckout(f.db,f.stripe,f.input,{referralEnabled:true})
 assert.equal(capped.discountCents,capped.subtotalCents)
 assert.equal(capped.totalCents,capped.shippingCents+capped.taxCents)
 assert.equal(f.taxes.at(-1).line_items.reduce((sum,l)=>sum+l.amount,0),0)
})

test('used or invalid coupons do not add savings to loyalty',async()=>{
 for(const used of [true,false]){
  const f=fixture({repeat:true,sale:true})
  if(used){const from=f.db.from;f.db.from=table=>{const q=from(table);if(table==='discount_redemptions')q.maybeSingle=async()=>({data:{id:'used'}});return q}}
  else f.input.discountCode='INVALID'
  const p=await priceCheckout(f.db,f.stripe,f.input)
  assert.equal(p.discountCents,4420)
  assert.equal(p.discountSource,'loyalty')
  assert.equal(p.discountCode,null)
 }
})

const blackFriday={id:'f12adf43-0ec1-419f-b69b-796b82c2f426',scope:'sitewide',discount_percent:20,is_active:true,starts_at:'2026-11-27T06:00:00Z',ends_at:'2026-11-28T06:00:00Z'}
test('New Year sale excludes loyalty through Jan 2 Central and restores it at midnight or on pause', async () => {
  const sale = {
    id: '393e1fd9-8f96-4041-b944-d535eef5f1be', scope: 'sitewide', discount_percent: 20,
    is_active: true, starts_at: '2026-12-29T04:36:00Z', ends_at: '2027-01-03T06:00:00Z',
  }
  const lastSecond = '2027-01-03T05:59:59.999Z'
  for (const [time, row, repeat, subtotal, loyalty] of [
    [sale.starts_at, sale, true, 41200, 0],
    [lastSecond, sale, false, 41200, 0],
    [lastSecond, sale, true, 41200, 0],
    [lastSecond, {...sale, id: 'other-20-percent-sale'}, true, 41200, 4120],
    [lastSecond, {...sale, is_active: false}, true, 51500, 5150],
    [sale.ends_at, sale, true, 51500, 5150],
  ]) {
    const f = fixture({repeat, sales: [row]})
    f.input.discountCode = ''
    f.input.items.push({productId: 'cutter', quantity: 1})
    const quote = await priceCheckoutAt(time)(f.db, f.stripe, f.input)
    assert.equal(quote.repeat, repeat)
    assert.equal(quote.subtotalCents, subtotal)
    assert.equal(quote.discountCents, loyalty)
    assert.equal(quote.discountSource, loyalty ? 'loyalty' : null)
  }
})

test('Black Friday gives new and returning buyers the same 20% sale price without loyalty stacking',async()=>{
 const price=priceCheckoutAt('2026-11-27T12:00:00Z')
 for(const repeat of [false,true]){
  const f=fixture({repeat,sales:[blackFriday]});f.input.discountCode=''
  const p=await price(f.db,f.stripe,f.input)
  assert.equal(p.lines[0].unitPrice,196,'20% applies after the independent 200-unit volume tier')
  assert.equal(p.subtotalCents,39200)
  assert.equal(p.discountCents,0)
  assert.equal(p.discountSource,null)
  assert.equal(p.repeat,repeat,'customer identity stays accurate when loyalty is excluded')
  assert.equal(p.shippingCents,2000)
  assert.equal(p.taxCents,200)
  assert.equal(p.totalCents,41400)
  assert.equal(f.taxes[0].line_items[0].amount,39200)
 }
 const mixed=fixture({repeat:true,sales:[blackFriday]});mixed.input.discountCode=''
 mixed.input.items.push({productId:'cutter',quantity:1})
 const p=await price(mixed.db,mixed.stripe,mixed.input)
 assert.equal(p.lines[1].unitPrice,2000,'the sitewide sale includes accessories')
 assert.equal(p.subtotalCents,41200)
 assert.equal(p.discountCents,0)
 assert.equal(p.totalCents,43400)
})

test('Black Friday loyalty exclusion preserves the existing independent coupon policy',async()=>{
 const f=fixture({repeat:true,sales:[blackFriday]})
 const p=await priceCheckoutAt('2026-11-27T12:00:00Z')(f.db,f.stripe,f.input)
 assert.equal(p.subtotalCents,39200)
 assert.equal(p.discountCents,1960)
 assert.equal(p.discountSource,'code')
 assert.equal(p.baseDiscountSource,'code')
 assert.equal(p.totalCents,39440)
 assert.equal(f.taxes[0].line_items[0].amount,37240)
})

test('loyalty returns before or after Black Friday and when the campaign is paused',async()=>{
 for(const [time,row] of [['2026-11-27T05:59:59.999Z',blackFriday],['2026-11-28T06:00:00Z',blackFriday],['2026-11-27T12:00:00Z',{...blackFriday,is_active:false}]]){
  const f=fixture({repeat:true,sales:[row]});f.input.discountCode=''
  const p=await priceCheckoutAt(time)(f.db,f.stripe,f.input)
  assert.equal(p.lines[0].unitPrice,245)
  assert.equal(p.subtotalCents,49000)
  assert.equal(p.discountCents,4900)
  assert.equal(p.discountSource,'loyalty')
  assert.equal(p.totalCents,46300)
 }
})
