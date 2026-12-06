import React,{useEffect,useState} from 'react'
import {supabase} from '../../lib/supabase'
const REASONS={
 marketing_permission_unverified:'Marketing permission not confirmed',unsubscribed:'Unsubscribed',provider_unsubscribed:'Unsubscribed at email provider',provider_suppressed:'Bounced or suppressed',paid_order_within_60_days:'Ordered within 60 days',paid_order_not_delivered:'Paid order not yet recorded delivered',destination_unknown_or_non_us:'U.S. delivery address needs review',alias_identity_review:'Customer identity needs review',manual_review_hold:'Order or service issue needs review',refund_or_dispute_review:'Refund or dispute needs review',recent_unpaid_checkout:'Recent checkout needs review',recent_email_attempt:'Recently contacted or email outcome needs review',recent_marketing_contact:'Recent marketing email',recent_customer_contact:'Recent customer email',recent_marketing_attempt:'Recent marketing send or uncertain outcome',order_cycle_attempt_exists:'Restock email already sent or held for this order',order_cycle_already_contacted:'Restock email already recorded for this order',invalid_email:'Email address needs review',order_history_review:'Order history needs review',contact_history_review:'Contact history needs review',
}
async function invoke(body){
 const {data,error}=await supabase.functions.invoke('customer-reorder',{body})
 if(error){let detail;try{detail=(await error.context?.json())?.error}catch{}throw Error(detail||'Reorder email is unavailable. Refresh or check the existing email history.')}
 if(data?.error)throw Error(data.error)
 return data
}
export default function ReorderCampaign({onSent}){
 const [subject,setSubject]=useState(''),[bodyText,setBodyText]=useState(''),[postal,setPostal]=useState('')
 const [audience,setAudience]=useState(null),[busy,setBusy]=useState(true),[error,setError]=useState(''),[result,setResult]=useState(null)
 useEffect(()=>{
  let active=true
  ;(async()=>{
   try{
    const settings=await invoke({action:'template'})
    if(!active)return
    setSubject(settings.template.subject);setBodyText(settings.template.body_text);setPostal(settings.template.postal_address)
    const preview=await invoke({action:'preview',subject:settings.template.subject,bodyText:settings.template.body_text})
    if(active)setAudience(preview)
   }catch(err){if(active)setError(err.message)}finally{if(active)setBusy(false)}
  })()
  return()=>{active=false}
 },[])
 const invalidate=()=>{setAudience(null);setResult(null);setError('')}
 async function preview(){
  setBusy(true);setError('');setResult(null)
  try{setAudience(await invoke({action:'preview',subject,bodyText}))}catch(err){setAudience(null);setError(err.message)}finally{setBusy(false)}
 }
 async function send(){
  if(!audience?.preview)return
  const frozen=audience.preview
  setBusy(true);setError('')
  try{
   const data=await invoke({action:'send',previewId:frozen.id,token:frozen.token})
   setResult(data);setAudience(null);onSent?.()
  }catch(err){setAudience(null);setError(`${err.message} Check the existing campaign history before starting another send.`)}finally{setBusy(false)}
 }
 return <section className="bg-gray-800/50 border border-yellow-600 p-4 sm:p-6 mb-6" aria-label="60-day customer restock">
  <h2 className="text-xl font-industrial text-yellow-500 mb-3">60-DAY CUSTOMER RESTOCK</h2>
  <p className="text-gray-300 mb-2">Automatically selects U.S. customers whose latest paid order is at least 60 days old and is recorded delivered. A new paid order resets the wait.</p>
  <p className="text-gray-400 text-sm mb-5">Marketing permission must be confirmed. Opt-outs, bounced addresses, recent contact, recorded order/service holds and previous restock sends for the same order are excluded. The server checks the selected customers again when you send. Review the selected customers for unresolved replies before sending. Up to 50 recipients per preview; refresh for another batch.</p>
  <label className="block text-gray-300 text-sm mb-2" htmlFor="reorder-subject">Subject</label>
  <input id="reorder-subject" value={subject} maxLength={200} disabled={busy} onChange={event=>{setSubject(event.target.value);invalidate()}} className="w-full bg-gray-900 border border-gray-700 text-white px-4 py-3 mb-4 disabled:opacity-60" />
  <label className="block text-gray-300 text-sm mb-2" htmlFor="reorder-message">Restock message</label>
  <textarea id="reorder-message" value={bodyText} maxLength={20000} rows={15} disabled={busy} onChange={event=>{setBodyText(event.target.value);invalidate()}} className="w-full bg-gray-900 border border-gray-700 text-white px-4 py-3 mb-2 disabled:opacity-60" />
  <p className="text-gray-400 text-sm mb-5">A working unsubscribe link and the saved mailing address are included in every message.{postal&&<span className="block mt-1">Driveshaft Cable · {postal}</span>}</p>
  <button type="button" onClick={preview} disabled={busy||!subject.trim()||!bodyText.trim()} className="text-sm text-gray-200 border border-gray-600 px-4 py-2 mb-4 disabled:opacity-50">{busy?'Checking…':'Refresh eligible customers'}</button>
  {error&&<p role="alert" className="text-red-300 mb-4">{error}</p>}
  {audience&&<>
   <p className="text-yellow-400 font-bold mb-2">{audience.totalEligible} eligible customer{audience.totalEligible===1?'':'s'} · {audience.counts.excluded} held for review</p>
   <p className="text-gray-400 text-xs mb-4">Checked {new Date(audience.checkedAt).toLocaleString()}. Exclusion reasons overlap.</p>
   {!!Object.keys(audience.counts.reasons||{}).length&&<details className="text-sm text-gray-300 mb-4"><summary className="cursor-pointer">Why customers are excluded</summary><ul className="mt-3 space-y-1">{Object.entries(audience.counts.reasons).map(([code,count])=><li key={code}>{REASONS[code]||'Additional review needed'}: {count}</li>)}</ul></details>}
   {audience.eligible.length?<>
    <div className="overflow-x-auto mb-4"><table className="w-full text-left text-sm"><thead className="text-gray-400"><tr><th className="p-2">Customer</th><th className="p-2">Email</th><th className="p-2">Last paid order</th></tr></thead><tbody>{audience.eligible.map(row=><tr key={row.orderId} className="border-t border-gray-700 text-gray-200"><td className="p-2">{row.company||row.name||'Customer'}</td><td className="p-2 break-all">{row.email}</td><td className="p-2 whitespace-nowrap">{new Date(row.orderCreatedAt).toLocaleDateString()}</td></tr>)}</tbody></table></div>
    <p className="text-gray-400 text-sm mb-3">This preview expires at {new Date(audience.preview.expiresAt).toLocaleTimeString()}. Sending uses this message and these customers; changed eligibility is skipped.</p>
    <button type="button" onClick={send} disabled={busy} className="bg-yellow-500 text-black font-bold px-5 py-3 disabled:opacity-50">{busy?'Sending…':`Send restock email to ${audience.eligible.length} eligible customer${audience.eligible.length===1?'':'s'}`}</button>
   </>:<p className="text-gray-300">No customers currently qualify. New orders and future confirmed email signups are checked when you refresh.</p>}
  </>}
  {result&&<p role="status" className={`mt-4 ${result.requiresReview?'text-amber-300':'text-green-300'}`}>{result.accepted} accepted by the email provider; {result.skipped} skipped after rechecking; {result.remaining||0} not processed; refresh to recheck; {result.failed+result.uncertain} need review. Acceptance does not confirm delivery.{result.requiresReview?' Inspect the existing campaign and email history before starting another send.':' Refresh eligible customers to review any remaining batch.'}</p>}
 </section>
}
