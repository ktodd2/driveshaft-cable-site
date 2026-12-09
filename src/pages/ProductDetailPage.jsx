import { useLoyaltySaleNotice } from '../hooks/useLoyaltySaleNotice'
import { useCommerceView } from '../hooks/useCommerceView'
import OptimizedImage from '../components/common/OptimizedImage'
import PolicyLinks from '../components/common/PolicyLinks'
import ProductDemo from '../components/common/ProductDemo'
import React, { useState, useEffect } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import { useCartStore, formatPrice, getPriceForQuantity, getTierPriceForQuantity, getActiveSaleForProduct, MIN_ORDER_QUANTITY, ORDER_QUANTITY_STEP, SHIPPING_FEE, SMALL_ORDER_SHIPPING_FEE, SMALL_ORDER_THRESHOLD, FREE_SHIPPING_THRESHOLD } from '../stores/cartStore'
import SaleCountdown from '../components/common/SaleCountdown'
import { useInventory } from '../hooks/useInventory'
import { useStorefrontProduct } from '../hooks/useStorefrontProduct'
import StockAvailability from '../components/common/StockAvailability'
import SEOHead from '../components/common/SEOHead'
import { volumePricingRows, productMetadata, productImageClasses, productImageAlt, productShareImage, isBoltPack, priceUnit, quantityUnit, packQuantity } from '../lib/productPresentation'
import { productStructuredData } from '../lib/merchantSchema'
import { isCableSlug, cableSelectionPricing } from '../lib/cablePurchase'
import { CablePositioning, CableOrderSummary, CableReturningNote, CableComparisonSection } from '../components/product/CablePurchase'

function ProductDetailPage() {
  const loyaltySaleNotice = useLoyaltySaleNotice()
  const { slug } = useParams()
  const navigate = useNavigate()
  const { product, loading, notFound } = useStorefrontProduct(slug)
  const [quantity, setQuantity] = useState(product?.min_order_quantity ?? MIN_ORDER_QUANTITY)
  // String state for the input so the user can clear and type freely.
  const [quantityDraft, setQuantityDraft] = useState(String(product?.min_order_quantity ?? MIN_ORDER_QUANTITY))
  const [selectedImage, setSelectedImage] = useState(0)
  const addItem = useCartStore((state) => state.addItem)

  const productImages = (product?.images && product.images.length > 0) ? product.images : []
  const { stock, loading: stockLoading } = useInventory(product?.id)

  const productMin = product?.min_order_quantity ?? MIN_ORDER_QUANTITY
  const productStep = product?.order_quantity_step ?? ORDER_QUANTITY_STEP

  const isLowStock = !stockLoading && stock !== null && stock > 0 && stock < productMin
  const effectiveMin = isLowStock ? stock : productMin
  const maxQty = stock !== null && stock > 0 ? stock : Infinity

  // When the product loads (or changes), reset the quantity input to the
  // product's own minimum so the cage bolt (min=1) doesn't start at 10.
  useEffect(() => {
    if (!product) return
    setQuantity(product.min_order_quantity ?? MIN_ORDER_QUANTITY)
  }, [product?.id])

  useEffect(() => {
    if (isLowStock) setQuantity(stock)
  }, [stock, stockLoading])

  useEffect(() => { setQuantityDraft(String(quantity)) }, [quantity])

  // Re-render when sales reload / countdown expires.
  useCartStore(s => s.salesLoadedAt)
  useCartStore(s => s.productsLoadedAt)
  const [, forceTick] = useState(0)

  useCommerceView('view_item', product?.id, product ? [{ productId: product.id,
    quantity: effectiveMin, unitCents: getPriceForQuantity(product.id, effectiveMin, product) }] : [],
    !loading && !stockLoading && !!product)

  if (loading) {
    return (
      <div className="pt-24 md:pt-32 min-h-screen flex items-center justify-center bg-ktodd-dark">
        <div className="text-yellow-500">Loading product…</div>
      </div>
    )
  }

  if (notFound || !product) {
    return (
      <div className="pt-24 md:pt-32 min-h-screen flex items-center justify-center bg-ktodd-dark">
        <SEOHead title="Product Not Found" noindex />
        <div className="text-center">
          <h1 className="text-3xl font-industrial text-white mb-4">Product Not Found</h1>
          <Link to="/products" className="text-yellow-500 hover:text-yellow-400">
            ← Back to Products
          </Link>
        </div>
      </div>
    )
  }

  const pricingRows = volumePricingRows({
    basePrice: product.base_price_cents,
    minOrderQuantity: productMin,
    tiers: product.tiers,
  })
  const metadata = productMetadata(product)
  const shareImage = productShareImage(product)
  // The fetched catalog row supplies the same prices to the UI and schema.
  const isCable      = isCableSlug(product.slug)
  const pricingRow   = product
  const currentPrice = getPriceForQuantity(product.id, quantity, pricingRow)
  const tierPrice    = getTierPriceForQuantity(product.id, quantity, pricingRow)
  const appliedSale  = getActiveSaleForProduct(product.id)
  const outOfStock   = !stockLoading && stock === 0
  const minimumUnitCents = getPriceForQuantity(product.id, effectiveMin, product)
  const structuredData = productStructuredData(product, { stock, stockLoading, minimumQuantity: effectiveMin, minimumUnitCents, sale: appliedSale })
  const specsEntries = Object.entries(product.specs || {})
  const features     = Array.isArray(product.features) ? product.features : []
  const applications = Array.isArray(product.applications) ? product.applications : []

  const handleQuantityChange = (delta) => {
    const newQty = Math.min(Math.max(effectiveMin, quantity + delta), maxQty)
    setQuantity(newQty)
  }

  const cartProduct = {
    id: product.id,
    name: product.name,
    slug: product.slug,
    price_cents: product.base_price_cents,
    sku: product.sku,
    images: product.images || [],
  }

  const handleAddToCart = () => {
    addItem(cartProduct, quantity, isLowStock ? { reducedMinimum: true } : {})
  }

  const handleBuyNow = () => {
    addItem(cartProduct, quantity, isLowStock ? { reducedMinimum: true } : {})
    navigate('/cart')
  }

  return (
    <div className="pt-24 md:pt-32">
      <SEOHead
        title={metadata.title}
        appendSiteName={!isCable}
        description={metadata.description}
        keywords={metadata.keywords}
        ogImage={shareImage}
        ogImageAlt={shareImage ? productImageAlt(product, shareImage) : undefined}
        canonical={`/products/${slug}`}
        structuredData={structuredData}
      />
      {/* Breadcrumb */}
      <div className="bg-ktodd-dark border-b border-gray-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <nav className="flex items-center gap-2 text-sm">
            <Link to="/" className="text-gray-400 hover:text-yellow-500">Home</Link>
            <span className="text-gray-500" aria-hidden="true">/</span>
            <Link to="/products" className="text-gray-400 hover:text-yellow-500">Products</Link>
            <span className="text-gray-500" aria-hidden="true">/</span>
            <span className="text-yellow-500">{product.name}</span>
          </nav>
        </div>
      </div>

      {/* Product Section */}
      <section className="py-6 md:py-12 bg-ktodd-dark">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-2 gap-6 lg:gap-12">
            {/* Product Image Gallery */}
            <div className="flex flex-col gap-3 min-w-0">
              {/* Main Image */}
              <div className={`relative bg-gray-900 rounded-lg overflow-hidden aspect-[4/3] ${outOfStock ? 'grayscale opacity-70' : ''}`}>
                {productImages.length > 0 ? (
                  <OptimizedImage
                    id="product-main-image"
                    loading="eager"
                    fetchpriority="high"
                    src={productImages[Math.min(selectedImage, productImages.length - 1)]}
                    alt={productImageAlt(product, productImages[Math.min(selectedImage, productImages.length - 1)])}
                    className={`w-full h-full ${productImageClasses(product)}`}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-gray-400">No image</div>
                )}

              </div>
              {/* Thumbnails */}
              {productImages.length > 1 && (
                <div role="group" aria-label="Product photos" className="flex gap-2 overflow-x-auto pb-1">
                  {productImages.map((img, idx) => (
                    <button
                      key={idx}
                      aria-label={`Show ${productImageAlt(product, img)}`}
                      aria-pressed={selectedImage === idx}
                      aria-controls="product-main-image"
                      onClick={() => setSelectedImage(idx)}
                      className={`flex-none w-16 h-16 overflow-hidden rounded border-2 transition-colors ${
                        selectedImage === idx ? 'border-yellow-500' : 'border-gray-700 hover:border-gray-500'
                      }`}
                    >
                      <OptimizedImage
                        src={img}
                        alt=""
                        className={`w-full h-full ${productImageClasses(product)}`}
                        loading="lazy"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Product Info */}
            <div>
              <div className="mb-2">
                <span className="text-gray-400 text-sm">SKU: {product.sku}</span>
              </div>
              <h1 className={`text-3xl sm:text-4xl font-industrial mb-4 ${outOfStock ? 'text-gray-400 line-through' : 'text-white'}`}>{product.name}</h1>

              {isCable && <CablePositioning currentSlug={product.slug} />}

              <div className="flex items-center gap-4 mb-4 flex-wrap">
                {appliedSale ? (
                  <>
                    <span className="text-gray-500 line-through text-2xl">{formatPrice(tierPrice)}</span>
                    <span className={`text-4xl font-industrial ${outOfStock ? 'text-gray-500 line-through' : 'text-red-400'}`}>{formatPrice(currentPrice)}</span>
                    <span className="text-red-400 text-xs font-bold bg-red-500/20 px-2 py-0.5 rounded">−{appliedSale.discount_percent}%</span>
                  </>
                ) : (
                  <span className={`text-4xl font-industrial ${outOfStock ? 'text-gray-500 line-through' : 'text-yellow-500'}`}>{formatPrice(currentPrice)}</span>
                )}
                <span className="text-gray-400 text-sm">per {priceUnit(product)}</span>
                <StockAvailability stock={stock} loading={stockLoading} unitLabel={quantityUnit(product)} />
              </div>

              {appliedSale && (
                <div className="bg-red-500/10 border border-red-500/40 text-red-400 px-3 py-2 mb-4 text-sm flex items-center gap-2 flex-wrap">
                  <span className="font-bold uppercase tracking-wider">{appliedSale.name}</span>
                  <span className="text-gray-500">·</span>
                  <span>Ends in </span>
                  <SaleCountdown
                    endsAt={appliedSale.ends_at}
                    className="font-mono font-bold"
                    onExpire={() => forceTick(t => t + 1)}
                  />
                </div>
              )}

              <p className="text-gray-400 text-sm mb-4">Minimum order: {effectiveMin} {isBoltPack(product) ? (effectiveMin === 1 ? '10-pack' : '10-packs') : (effectiveMin === 1 ? 'unit' : 'units')} · {formatPrice(minimumUnitCents * effectiveMin)} merchandise total.</p>

              {/* Quantity Selector */}
              <div className="mb-6">
                <label htmlFor="product-quantity" className="block text-gray-400 text-sm mb-2">
                  {isBoltPack(product) ? 'Number of 10-packs' : 'Quantity'} (min. {effectiveMin}{productStep > 1 ? `, in increments of ${productStep}` : ''})
                </label>
                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex items-center border border-gray-700">
                    <button
                      aria-label={`Decrease quantity by ${productStep}`}
                      onClick={() => handleQuantityChange(-productStep)}
                      className="min-w-[44px] min-h-[44px] px-3 py-2 text-white hover:bg-gray-700 transition-colors text-sm font-bold"
                    >
                      -{productStep}
                    </button>
                    <input
                      id="product-quantity"
                      type="number"
                      value={quantityDraft}
                      min={effectiveMin}
                      max={stock ?? undefined}
                      step={productStep}
                      onChange={(e) => setQuantityDraft(e.target.value)}
                      onBlur={() => {
                        const raw = parseInt(quantityDraft, 10)
                        const rounded = isLowStock
                          ? (isNaN(raw) ? effectiveMin : raw)
                          : Math.round((isNaN(raw) ? effectiveMin : raw) / productStep) * productStep
                        const clamped = Math.min(maxQty, Math.max(effectiveMin, rounded))
                        setQuantity(clamped)
                        setQuantityDraft(String(clamped))
                      }}
                      className="w-20 min-h-[44px] text-center bg-transparent text-white border-x border-gray-700 py-2"
                    />
                    <button
                      aria-label={`Increase quantity by ${productStep}`}
                      onClick={() => handleQuantityChange(productStep)}
                      className="min-w-[44px] min-h-[44px] px-3 py-2 text-white hover:bg-gray-700 transition-colors text-sm font-bold"
                    >
                      +{productStep}
                    </button>
                  </div>
                  {!isCable && (
                    <span className="text-gray-400">
                      Total: <span className="text-yellow-500 font-bold">{formatPrice(currentPrice * quantity)}</span>
                    </span>
                  )}
                </div>
                {isBoltPack(product) && <p className="text-gray-300 text-sm mb-3">{packQuantity(product, quantity)} selected. Each pack contains 10 bolts.</p>}
                {isLowStock && (
                  <p className="text-yellow-500 text-sm mt-2">Only {stock} available — min order reduced from {productMin}</p>
                )}
                {!isLowStock && stock !== null && quantity >= stock && stock > 0 && (
                  <p className="text-yellow-500 text-sm mt-2">Maximum available: {stock} {quantityUnit(product)}</p>
                )}
              </div>

              {/* Cable pages: selected-quantity merchandise total, shipping and tax */}
              {isCable && stock !== 0 && (
                <CableOrderSummary
                  selection={cableSelectionPricing(product, quantity)}
                  minQuantity={effectiveMin}
                  step={productStep}
                />
              )}

              {/* Keep the single-use rule beside purchasing on both cable lengths. */}
              {(isCable || features.some(f => (f?.title || '').toLowerCase().includes('single-use'))) && (
                <div className="bg-yellow-500/10 border border-yellow-500/40 px-4 py-3 mb-4 flex items-start gap-3">
                  <svg className="w-5 h-5 text-yellow-500 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <div>
                    <span className="text-yellow-500 font-bold text-sm uppercase tracking-wider">Single-Use Product</span>
                    <p className="text-gray-300 text-sm mt-1">Cut off and discard this cable after each job. Do not reuse.</p>
                  </div>
                </div>
              )}

              {!isCable && <p className="text-gray-400 text-sm mb-4">Lower 48 + DC shipping: {formatPrice(SMALL_ORDER_SHIPPING_FEE)} below {formatPrice(SMALL_ORDER_THRESHOLD)}; {formatPrice(SHIPPING_FEE)} from {formatPrice(SMALL_ORDER_THRESHOLD)} to {formatPrice(FREE_SHIPPING_THRESHOLD - 1)}. Other U.S. destinations: {formatPrice(SHIPPING_FEE)} below {formatPrice(FREE_SHIPPING_THRESHOLD)}. Free U.S. shipping at {formatPrice(FREE_SHIPPING_THRESHOLD)} or more in merchandise. Tax calculated at checkout. <Link to="/shipping-returns#shipping" className="text-yellow-400 underline">Shipping details</Link></p>}

              {/* Action Buttons */}
              <div className="flex flex-col sm:flex-row gap-4 mb-8">
                {stock === 0 ? (
                  <div className="flex-1 text-center border-2 border-gray-600 text-gray-500 font-bold py-3 px-8 uppercase tracking-wider font-industrial cursor-not-allowed">
                    Out of Stock
                  </div>
                ) : (
                  <>
                    <button onClick={handleAddToCart} className="flex-1 border-2 border-yellow-500 text-yellow-500 hover:bg-yellow-500 hover:text-black font-bold py-3 px-8 uppercase tracking-wider transition-all duration-300 font-industrial">
                      Add to Cart
                    </button>
                    <button onClick={handleBuyNow} className="btn-primary flex-1">
                      Buy Now
                    </button>
                  </>
                )}
              </div>

              <PolicyLinks className="mb-6" />

              {/* Volume Pricing Tiers */}
              {pricingRows.length > 0 && (
                <div aria-label="Volume pricing" className="flex flex-wrap gap-3 mb-6 mt-6">
                  {pricingRows.map((row, i) => (
                    <span key={row.min} className={`text-xs px-3 py-1 border ${tierPrice === row.price ? (i === 0 ? 'border-yellow-500 text-yellow-500' : 'border-green-500 text-green-400') : 'border-gray-700 text-gray-500'}`}>
                      {row.label}{isBoltPack(product) ? ' packs' : ''}: {formatPrice(row.price)}/{isBoltPack(product) ? '10-pack' : 'ea'}
                    </span>
                  ))}
                </div>
              )}

              {/* Loyalty Discount Note */}
              {isCable && !loyaltySaleNotice ? <CableReturningNote /> : (
                <div className="bg-green-500/10 border border-green-500/30 px-4 py-2 mb-6 text-sm text-green-400">
                  {loyaltySaleNotice ?? <>Returning customers save an extra <span className="font-bold">10%</span> — applied automatically at checkout!</>}
                </div>
              )}

              {product.description && (
                <section aria-labelledby="product-description-heading" className="border-t border-gray-700 pt-6 mt-6">
                  <h2 id="product-description-heading" className="text-xl font-industrial text-white mb-4">PRODUCT DETAILS</h2>
                  <p className="text-gray-300 whitespace-pre-line">{product.description}</p>
                </section>
              )}
            </div>
          </div>
        </div>
      </section>

      {isCable && (
        <div className="bg-ktodd-dark pb-8">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <ProductDemo compact showProductLinks={false} />
          </div>
        </div>
      )}

      {isCable && <CableComparisonSection currentSlug={product.slug} />}

      {/* Full Specs Section */}
      {specsEntries.length > 0 && (
        <section className="py-16 bg-ktodd-charcoal">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="text-2xl font-industrial text-white mb-8">
              TECHNICAL <span className="text-yellow-500">SPECIFICATIONS</span>
            </h2>
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
              {specsEntries.map(([key, value]) => (
                <div key={key} className="bg-gray-800/50 border border-gray-700 p-4">
                  <div className="text-gray-400 text-sm uppercase tracking-wider mb-1">{key}</div>
                  <div className="text-yellow-500 text-xl font-industrial">{value}</div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Features Section */}
      {features.length > 0 && (
        <section className="py-16 bg-ktodd-dark">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="text-2xl font-industrial text-white mb-8">
              WHY <span className="text-yellow-500">{product.name.toUpperCase()}?</span>
            </h2>
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
              {features.map((feature, index) => (
                <div key={index} className="flex items-start gap-4 p-4 bg-gray-800/30 border-l-4 border-yellow-500">
                  <div className="flex-shrink-0 w-10 h-10 bg-yellow-500 rounded flex items-center justify-center">
                    <svg className="w-6 h-6 text-black" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                  </div>
                  <div>
                    <h4 className="text-lg font-bold text-white">{feature.title}</h4>
                    <p className="text-gray-400">{feature.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Applications Section */}
      {applications.length > 0 && (
        <section className="py-16 bg-ktodd-charcoal">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="text-2xl font-industrial text-white mb-8">
              DESIGNED FOR <span className="text-yellow-500">HEAVY-DUTY APPLICATIONS</span>
            </h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {applications.map((app, index) => (
                <div key={index} className="flex items-center gap-3 bg-gray-800/30 px-4 py-3 border-l-2 border-yellow-500">
                  <svg className="w-5 h-5 text-yellow-500 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                  </svg>
                  <span className="text-gray-300">{app}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  )
}

export default ProductDetailPage
