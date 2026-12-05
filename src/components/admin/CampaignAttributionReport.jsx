import React,{useEffect,useMemo,useState} from 'react'
import {supabase} from '../../lib/supabase'
import {campaignReport} from '../../lib/campaignReporting'
export default function CampaignAttributionReport({orders}){
 const [rows,setRows]=useState(null),[error,setError]=useState(false)
 useEffect(()=>{
  let active=true
  ;(async()=>{
   try{
    const all=[]
    for(let start=0;;start+=1000){
     const {data,error}=await supabase.from('order_marketing_attribution').select('order_id,source,medium,campaign').order('order_id').range(start,start+999)
     if(error||!data)throw Error('unavailable')
     all.push(...data);if(data.length<1000)break
    }
    if(active)setRows(all)
   }catch{if(active)setError(true)}
  })()
  return()=>{active=false}
 },[])
 const groups=useMemo(()=>rows?campaignReport(orders,rows):[],[orders,rows])
 return <section className="bg-gray-800/50 border border-gray-700 p-4 sm:p-6 mb-6" aria-label="Campaign orders">
  <h2 className="text-xl text-white font-bold mb-2">Campaign orders</h2>
  <p className="text-gray-400 text-sm mb-4">Selected UTC dates, all products. First campaign captured in the checkout’s current browser tab (up to 24 hours); later tagged visits can replace it before checkout starts. Tags and referrers are clues, not proof an ad caused a sale. Historical and uncaptured orders remain unattributed. Recorded paid orders only; merchandise after discounts, excluding shipping and tax. Refunds are not reconciled.</p>
  {error?<p role="alert" className="text-red-300">Campaign data unavailable. Reload to retry; no attribution is inferred.</p>:!rows?<p className="text-gray-400">Loading campaign data…</p>:groups.length?<div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr className="text-gray-400"><th className="p-2">Source / medium</th><th className="p-2">Campaign</th><th className="p-2">Paid orders</th><th className="p-2">Merchandise USD</th></tr></thead><tbody>{groups.map(group=><tr key={JSON.stringify([group.source,group.medium,group.campaign])} className="border-t border-gray-700 text-gray-200"><td className="p-2">{group.source} / {group.medium}</td><td className="p-2">{group.campaign||'—'}</td><td className="p-2">{group.orders}</td><td className="p-2">{group.unknownAmounts?'Incomplete':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(group.merchandiseCents/100)}</td></tr>)}</tbody></table></div>:<p className="text-gray-400">No recorded paid orders in this date range.</p>}
 </section>
}
