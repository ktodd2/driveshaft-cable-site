import React, { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import SEOHead from '../components/common/SEOHead'
import { createNewsletterConfirmationAttempt, readNewsletterConfirmationToken } from '../lib/newsletterConsent'

export default function NewsletterConfirmationPage() {
  const [token] = useState(() => typeof window === 'undefined' ? '' : readNewsletterConfirmationToken())
  const [status, setStatus] = useState('idle')
  const confirm = useRef(null)
  if (!confirm.current) confirm.current = createNewsletterConfirmationAttempt()
  useEffect(() => { delete window.__newsletterConfirmationToken }, [])
  async function handleConfirm() {
    setStatus('confirming')
    const result = await confirm.current(token)
    setStatus(result.status)
  }
  return <div className="max-w-2xl mx-auto px-4 pt-32 pb-16 text-gray-200 space-y-5">
    <SEOHead title="Confirm email updates" description="Confirm your Driveshaft Cable email updates." canonical="/newsletter/confirm" noindex />
    <h1 className="font-industrial text-3xl text-white">CONFIRM EMAIL UPDATES</h1>
    {status === 'confirmed' ? <p role="status">Your email updates are confirmed. You can unsubscribe using the link in any marketing email.</p> : <>
      <p>Confirm that you want Driveshaft Cable restock reminders and product updates sent to the address that received this link.</p>
      <p className="text-sm text-gray-400">Subscribing is optional. It does not place an order or change your receipts or shipping updates.</p>
      {token && !['invalid', 'error'].includes(status) ? <button type="button" onClick={handleConfirm}
        disabled={status === 'confirming'} className="btn-primary disabled:opacity-50">{status === 'confirming' ? 'Confirming…' : 'Confirm email updates'}</button> : <p role="status">{status === 'error' ? 'We could not confirm your subscription here. If you already confirmed, no further action is needed. Otherwise, request a fresh link using the Subscribe form below.' : 'This confirmation link is missing, invalid or already used. If you already confirmed, no further action is needed. Otherwise, request a fresh link using the Subscribe form below.'}</p>}
    </>}
    <p><Link to="/products" className="text-yellow-400 underline underline-offset-4">Continue shopping</Link></p>
  </div>
}
