import CustomerFeedback from '../components/landing/CustomerFeedback'
import React from 'react'
import { Link } from 'react-router-dom'
import Hero from '../components/landing/Hero'
import Problem from '../components/landing/Problem'
import StorefrontProducts from '../components/landing/StorefrontProducts'
import Specs from '../components/landing/Specs'
import HowItWorks from '../components/landing/HowItWorks'
import Customers from '../components/landing/Customers'
import NewsletterInline from '../components/newsletter/NewsletterInline'
import { merchantOrganization } from '../lib/merchantSchema'
import SEOHead from '../components/common/SEOHead'
import { formatPrice, SHIPPING_FEE, SMALL_ORDER_SHIPPING_FEE, SMALL_ORDER_THRESHOLD, FREE_SHIPPING_THRESHOLD } from '../stores/cartStore'

const homeStructuredData = [
  {
    ...merchantOrganization(),
    description: 'Driveshaft Cable manufactures heavy-duty driveshaft safety cables (driveshaftcable) for professional towing and recovery operations. Made by a heavy duty operator for the heavy duty operator.',
    contactPoint: {
      '@type': 'ContactPoint',
      email: 'admin@driveshaftcable.com',
      contactType: 'customer service'
    }
  },
  {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'Driveshaft Cable',
    url: 'https://driveshaftcable.com',
    description: 'Heavy-duty driveshaft cable for towing and recovery operations',
    publisher: {
      '@type': 'Organization',
      name: 'Driveshaft Cable'
    }
  }
]

function HomePage() {
  return (
    <>
      <SEOHead
        title="Driveshaft Cables & Heavy-Duty Towing Supplies"
        appendSiteName={false}
        description="Shop Standard and XL driveshaft cables for heavy-duty towing and recovery. Compare lengths, view current volume pricing, and order online."
        keywords="driveshaft cable, driveshaftcable, driveshaft safety cable, towing safety cable, heavy duty towing cable, driveshaft guard cable"
        canonical="/"
        structuredData={homeStructuredData}
      />
      {/* Products grid renders first — customers see the catalogue the
          moment they land on the homepage. Hero and the rest of the
          marketing content sit below. */}
      {/* pt clears the fixed header (same offset every page uses), so the
          storefront heading is never tucked under the nav. */}
      <div className="pt-24 md:pt-32">
        <StorefrontProducts compactIntro />
        <CustomerFeedback />
        {/* Current order-level shipping policy */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mb-6">
          <div role="note" className="rounded-2xl bg-yellow-500/[0.07] ring-1 ring-inset ring-yellow-500/40 p-5 sm:p-6">
            <h2 className="text-yellow-400 font-industrial text-lg tracking-[0.06em] mb-2">Shipping for Every Order Size</h2>
            <p className="text-gray-300 text-sm sm:text-base leading-relaxed">
              In the lower 48 states and DC, shipping is <span className="text-white font-semibold">{formatPrice(SMALL_ORDER_SHIPPING_FEE)} below {formatPrice(SMALL_ORDER_THRESHOLD)}</span> and {formatPrice(SHIPPING_FEE)} from {formatPrice(SMALL_ORDER_THRESHOLD)} to {formatPrice(FREE_SHIPPING_THRESHOLD - 1)}.
              {' '}U.S. orders of <span className="text-white font-semibold">{formatPrice(FREE_SHIPPING_THRESHOLD)} or more</span> ship <span className="text-yellow-400 font-semibold">FREE</span>.
              {' '}Other supported U.S. destinations ship for {formatPrice(SHIPPING_FEE)} below {formatPrice(FREE_SHIPPING_THRESHOLD)}.
            </p>
            <p className="text-gray-400 text-sm leading-relaxed mt-3">
              Rates use your merchandise subtotal after volume pricing and sales, before loyalty, discount-code or referral savings. <Link to="/shipping-returns#shipping" className="text-yellow-400 underline underline-offset-2">View shipping details</Link>.
            </p>
          </div>
        </div>
      </div>
      <Hero />
      <Problem />
      <Specs />
      <HowItWorks />
      <Customers />
      <NewsletterInline source="homepage" />
      <section id="quote" aria-labelledby="home-order-heading" className="py-12 md:py-16 bg-ktodd-charcoal border-t border-gray-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 id="home-order-heading" className="text-3xl sm:text-4xl font-industrial text-white mb-4">READY TO <span className="text-yellow-500">ORDER?</span></h2>
          <p className="text-gray-300 max-w-2xl mb-6">Order online with automatic volume pricing. For dealer, fleet or special-order requests, visit our quote page.</p>
          <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
            <Link to="/products" className="btn-primary">Shop Cables</Link>
            <Link to="/quote" className="btn-secondary">Bulk / Dealer Quote</Link>
          </div>
        </div>
      </section>
    </>
  )
}

export default HomePage
