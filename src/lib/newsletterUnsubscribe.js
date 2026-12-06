export function readNewsletterUnsubscribeToken(browser = window) {
  const token = browser.__newsletterUnsubscribeToken || ''
  return /^[a-f0-9]{64}$/.test(token) ? token : ''
}
export function createNewsletterUnsubscribeAttempt({ request = fetch, endpoint = `${import.meta.env?.VITE_SUPABASE_URL}/functions/v1/customer-reorder-unsubscribe`, apiKey = import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY } = {}) {
  let pending
  return token => {
    if (!/^[a-f0-9]{64}$/.test(token || '')) return Promise.resolve({status:'invalid'})
    if (pending) return pending
    pending = (async () => {
      try {
        const response = await request(endpoint, { method: 'POST', headers: {'Content-Type':'application/json',apikey:apiKey}, body: JSON.stringify({token}), signal: AbortSignal.timeout(8000) })
        const body = await response.json()
        return response.ok && body.success === true ? {status:body.providerSync === 'pending' ? 'pending' : 'unsubscribed'} : {status:response.status === 400 ? 'invalid' : 'error'}
      } catch { return {status:'error'} }
    })()
    const current=pending
    current.then(result=>{if(result.status!=='unsubscribed')pending=null})
    return current
  }
}
