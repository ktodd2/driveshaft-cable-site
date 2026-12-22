import React, { useId, useState } from 'react'
import { requestNewsletterSignup } from '../../lib/newsletterConsent'

function NewsletterForm({ source = 'homepage', onSuccess, compact = false }) {
  const fieldId = useId()
  const errorId = `${fieldId}-error`
  const [email, setEmail] = useState('')
  const [website, setWebsite] = useState('') // honeypot, same as the quote form
  const [status, setStatus] = useState('idle') // idle | submitting | success | error
  const [errorMsg, setErrorMsg] = useState('')

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!email.trim()) return

    setStatus('submitting')
    setErrorMsg('')

    const result = await requestNewsletterSignup(email, source, { website })
    if (result.status !== 'requested') {
      setStatus('error')
      setErrorMsg('Could not request email updates. Please try again.')
      return
    }

    setStatus('success')
    setEmail('')
    onSuccess?.()
  }

  if (status === 'success') {
    return (
      <div role="status" className={`text-center ${compact ? 'py-2' : 'py-4'}`}>
        <p className="text-green-400 font-semibold">Check your inbox to confirm.</p>
        <p className="text-gray-400 text-sm mt-1">If you are already subscribed, no action is needed.</p>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit}>
      <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: '1px', height: '1px', overflow: 'hidden' }}>
        <label htmlFor={`${fieldId}-website`}>Leave this field empty</label>
        <input id={`${fieldId}-website`} name="website" type="text" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" />
      </div>
      <label htmlFor={fieldId} className="block text-gray-200 text-sm font-medium mb-2 text-left">Email address</label>
      <div className={`flex flex-col sm:flex-row ${compact ? 'gap-2' : 'gap-3'}`}>
        <input
          id={fieldId}
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          required
          aria-invalid={status === 'error' ? true : undefined}
          aria-describedby={status === 'error' ? errorId : undefined}
          className={`min-w-0 w-full min-h-[44px] bg-gray-800 border border-gray-700 text-white rounded px-4 py-3 focus:border-yellow-500 transition-colors ${compact ? 'flex-1 py-2 text-sm' : 'flex-1'}`}
        />
        <button
          type="submit"
          disabled={status === 'submitting'}
          className={`min-h-[44px] bg-yellow-500 hover:bg-yellow-400 text-black font-bold rounded transition-colors disabled:opacity-50 ${compact ? 'px-4 py-2 text-sm' : 'px-6 py-3'}`}
        >
          {status === 'submitting' ? 'Signing up...' : 'Subscribe'}
        </button>
      </div>
      {status === 'error' && (
        <p id={errorId} role="alert" className="text-red-400 text-sm mt-2">{errorMsg}</p>
      )}
    </form>
  )
}

export default NewsletterForm
