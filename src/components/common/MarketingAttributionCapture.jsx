import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { captureMarketingContext } from '../../lib/marketingAttribution'
export default function MarketingAttributionCapture(){
 const {pathname,search}=useLocation()
 useEffect(()=>{captureMarketingContext()},[pathname,search])
 return null
}
