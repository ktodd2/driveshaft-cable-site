import React, { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import SEOHead from '../components/common/SEOHead'
import { createNewsletterUnsubscribeAttempt, readNewsletterUnsubscribeToken } from '../lib/newsletterUnsubscribe'
export default function NewsletterUnsubscribePage() {
  const [token] = useState(() => typeof window === 'undefined' ? '' : readNewsletterUnsubscribeToken())
  const [status,setStatus] = useState('idle')
  const attempt = useRef(null)
  if (!attempt.current) attempt.current = createNewsletterUnsubscribeAttempt()
  useEffect(() => { delete window.__newsletterUnsubscribeToken }, [])
  async function unsubscribe() { setStatus('sending'); setStatus((await attempt.current(token)).status) }
  return <div className="max-w-2xl mx-auto px-4 pt-32 pb-16 text-gray-200 space-y-5">
    <SEOHead title="Unsubscribe from email updates" description="Manage Driveshaft Cable marketing emails." canonical="/newsletter/unsubscribe" noindex />
    <h1 className="font-industrial text-3xl text-white">EMAIL PREFERENCES</h1>
    {status === 'pending' && <p role="status">Your website marketing preference is saved. The email provider update is still pending. Retry below to finish it, or email admin@driveshaftcable.com for help.</p>}
    {status === 'unsubscribed' ? <p role="status">You are unsubscribed from Driveshaft Cable marketing emails. Order receipts and shipping updates will continue.</p> : <>
      <p>Stop Driveshaft Cable restock reminders and product updates for the address that received this link.</p>
      {token && !['invalid','error'].includes(status) ? <button type="button" onClick={unsubscribe} disabled={status === 'sending'} className="btn-primary disabled:opacity-50">{status === 'sending' ? 'Saving…' : status === 'pending' ? 'Retry provider update' : 'Unsubscribe from marketing emails'}</button> : <p role="status">{status === 'error' ? 'We could not finish that request here. Please email admin@driveshaftcable.com to stop marketing emails.' : 'This unsubscribe link is missing or invalid. Please email admin@driveshaftcable.com to stop marketing emails.'}</p>}
    </>}
    <p><Link to="/products" className="text-yellow-400 underline underline-offset-4">Continue shopping</Link></p>
  </div>
}
