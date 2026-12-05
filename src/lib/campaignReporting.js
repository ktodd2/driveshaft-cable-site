export function campaignReport(orders,attribution){
 const byOrder=new Map(attribution.map(row=>[row.order_id,row])),groups=new Map(),seen=new Set()
 for(const order of orders){
  if(seen.has(order.id))continue
  seen.add(order.id)
  const row=byOrder.get(order.id),source=row?.source||'Unattributed',medium=row?.medium||'unknown',campaign=row?.campaign||''
  const key=JSON.stringify([source,medium,campaign])
  if(!groups.has(key))groups.set(key,{source,medium,campaign,orders:0,merchandiseCents:0,unknownAmounts:0})
  const group=groups.get(key);group.orders++
  if(Number.isSafeInteger(order.subtotal_cents)&&Number.isSafeInteger(order.discount_cents)&&order.subtotal_cents>=0&&order.discount_cents>=0&&order.subtotal_cents>=order.discount_cents)group.merchandiseCents+=order.subtotal_cents-order.discount_cents
  else group.unknownAmounts++
 }
 return [...groups.values()].sort((a,b)=>b.orders-a.orders||a.source.localeCompare(b.source))
}
