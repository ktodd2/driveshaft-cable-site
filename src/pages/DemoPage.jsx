import React from 'react'
import { Link } from 'react-router-dom'
import SEOHead from '../components/common/SEOHead'
import ProductDemo from '../components/common/ProductDemo'
import { DEMO_VIDEO, demoVideoStructuredData } from '../lib/demoVideo'

const SITE_URL = 'https://driveshaftcable.com'

const breadcrumbs = {
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
    { '@type': 'ListItem', position: 2, name: 'Driveshaft tie-up demo', item: `${SITE_URL}${DEMO_VIDEO.watchPath}` },
  ],
}

function DemoPage() {
  return (
    <div className="pt-24 md:pt-32 bg-ktodd-dark">
      <SEOHead
        title="Driveshaft Tie-Up Demo"
        description="Watch a silent driveshaft tie-up product demonstration. Compare 40-inch Standard and 60-inch XL cables, and read the full tie-up instructions before use."
        canonical={DEMO_VIDEO.watchPath}
        ogImage={`${SITE_URL}${DEMO_VIDEO.poster}`}
        ogImageAlt="An operator handling a driveshaft tie-up cable beneath a truck, with the single-use instruction and full-instructions link."
        structuredData={[demoVideoStructuredData(), breadcrumbs]}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-14 space-y-10">
        <header>
          <nav aria-label="Breadcrumb" className="text-sm text-gray-400 mb-5">
            <Link to="/" className="text-yellow-400 hover:text-yellow-300">Home</Link>
            <span aria-hidden="true" className="mx-2">/</span>
            <span>Driveshaft tie-up demo</span>
          </nav>
          <p className="eyebrow mb-3">Product demonstration</p>
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-industrial text-white mb-4">
            DRIVESHAFT CABLE <span className="text-yellow-500">IN USE</span>
          </h1>
          <p className="text-lg text-gray-300 max-w-3xl">
            Watch the short field demonstration, compare the available cable lengths, and follow the full
            tie-up instructions for your setup.
          </p>
        </header>

        <ProductDemo showProductLinks={false} showWatchLink={false} />

        <section aria-labelledby="demo-length-heading">
          <h2 id="demo-length-heading" className="text-3xl font-industrial text-white mb-5">CHOOSE BY <span className="text-yellow-500">MEASUREMENT</span></h2>
          <p className="text-gray-300 max-w-3xl mb-6">
            Measure the distance your cable needs to span. Standard is 40 inches; XL is 60 inches.
            We do not list vehicle-specific fitment. Each length starts at 10 cables, in increments of 10,
            with volume pricing calculated separately per length.
          </p>
          <div className="grid sm:grid-cols-2 gap-5">
            <article className="surface p-6 flex flex-col items-start">
              <p className="text-gray-400 text-sm mb-2">40 inches · yellow aluminum couplers</p>
              <h3 className="font-industrial text-white text-2xl mb-3">STANDARD DRIVESHAFT CABLE</h3>
              <p className="text-gray-300 mb-5">See current pricing, stock and shipping before adding your selected quantity to the cart.</p>
              <Link to="/products/driveshaft-cable" className="btn-primary mt-auto text-center">Shop Standard</Link>
            </article>
            <article className="surface p-6 flex flex-col items-start">
              <p className="text-gray-400 text-sm mb-2">60 inches · green body</p>
              <h3 className="font-industrial text-white text-2xl mb-3">DRIVESHAFT CABLE XL</h3>
              <p className="text-gray-300 mb-5">Choose the longer listed length when it spans your measured setup. Confirm dimensions before ordering.</p>
              <Link to="/products/driveshaft-cable-xl" className="btn-primary mt-auto text-center">Shop XL</Link>
            </article>
          </div>
        </section>

        <section className="surface p-6 sm:p-8" aria-labelledby="demo-before-heading">
          <h2 id="demo-before-heading" className="font-industrial text-white text-2xl mb-3">BEFORE YOU USE A CABLE</h2>
          <p className="text-gray-300 max-w-4xl mb-5">
            This brief demonstration shows part of the tie-up process. Read the full instructions and
            check routing, retention and clearance before towing. Do not reuse a cable or use one that is damaged.
            Cut it off and discard it after each job.
          </p>
          <div className="flex flex-col sm:flex-row flex-wrap gap-3">
            <Link to="/instructions" className="btn-primary text-center">Full tie-up instructions</Link>
            <Link to="/quote" className="btn-secondary text-center">Dealer or fleet quote</Link>
            <Link to="/products" className="btn-secondary text-center">All towing supplies</Link>
          </div>
        </section>
      </div>
    </div>
  )
}

export default DemoPage
