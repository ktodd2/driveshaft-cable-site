import React from 'react'
import { CHECKOUT_EMAIL_OPT_IN_LABEL } from '../../lib/newsletterConsent'

export default function CheckoutEmailOptIn({ checked, onChange, disabled = false }) {
  return <div className="border-t border-gray-700 pt-4">
    <label htmlFor="checkout-email-updates" className="min-h-[44px] flex items-start gap-3 text-gray-200 text-sm cursor-pointer">
      <input id="checkout-email-updates" name="emailUpdates" type="checkbox" checked={checked} disabled={disabled}
        onChange={event => onChange(event.target.checked)}
        aria-describedby="checkout-email-updates-help"
        className="mt-1 h-5 w-5 shrink-0 accent-yellow-500" />
      <span>{CHECKOUT_EMAIL_OPT_IN_LABEL} <span className="text-gray-400">(Optional)</span></span>
    </label>
    <p id="checkout-email-updates-help" className="text-gray-400 text-xs mt-1">Confirm by email to start updates. Unsubscribe anytime. Order receipts and shipping updates are sent separately.</p>
  </div>
}
