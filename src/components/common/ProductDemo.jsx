import React from 'react'
import { Link } from 'react-router-dom'
import { DEMO_VIDEO } from '../../lib/demoVideo'

/**
 * The complete frame is preserved: object-contain avoids cropping the cable or
 * operator's hands. The excerpt is intentionally silent and is not a substitute
 * for the instructions. `compact` suits product/instructions-page placements.
 */
function ProductDemo({ compact = false, showProductLinks = true, showWatchLink = true, className = '' }) {
  return (
    <section className={`surface p-5 sm:p-7 ${className}`} aria-label="Driveshaft Cable product demonstration">
      <div className={`grid gap-6 ${compact ? 'md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]' : 'lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]'} items-center`}>
        <figure className="min-w-0">
          <video
            className={`w-full ${compact ? 'max-w-[15rem] max-h-[27rem]' : 'max-w-sm max-h-[70vh]'} mx-auto aspect-[9/16] rounded-xl bg-black object-contain`}
            src={DEMO_VIDEO.src}
            poster={DEMO_VIDEO.poster}
            width={DEMO_VIDEO.width}
            height={DEMO_VIDEO.height}
            controls
            playsInline
            preload="metadata"
            aria-label="Silent 20-second Driveshaft Cable tie-up product demonstration"
          >
            <track kind="captions" src={DEMO_VIDEO.captions} srcLang="en" label="English visual descriptions" />
            Your browser does not support this video. Read the visual description below or open the video directly.
          </video>
          <figcaption className="text-sm text-gray-400 text-center mt-3">
            20 seconds · silent field demonstration
          </figcaption>
        </figure>

        <div className="min-w-0">
          <p className="eyebrow mb-3">See the cable in use</p>
          <h2 className={`${compact ? 'text-2xl' : 'text-3xl sm:text-4xl'} font-industrial text-white mb-4`}>
            DRIVESHAFT <span className="text-yellow-500">TIE-UP DEMO</span>
          </h2>
          <p className="text-gray-300 mb-4">
            A brief excerpt showing an operator handling a cable and its yellow coupler beneath a truck,
            near a disconnected driveshaft.
          </p>
          <p className="text-gray-300 mb-5">
            Read the full instructions before use, and check routing, retention and clearance for your setup.
            Cables are single-use: cut off and discard after each job.
          </p>
          <div className="flex flex-col sm:flex-row flex-wrap gap-3 mb-5">
            <Link to="/instructions" className="btn-primary text-center">Read full instructions</Link>
            {showWatchLink && <Link to={DEMO_VIDEO.watchPath} className="btn-secondary text-center">Demo and cable lengths</Link>}
          </div>
          {showProductLinks && (
            <p className="text-gray-300 text-sm mb-5">
              Choose by measurement: <Link to="/products/driveshaft-cable" className="text-yellow-400 underline underline-offset-4">40-inch Standard</Link>
              {' or '}<Link to="/products/driveshaft-cable-xl" className="text-yellow-400 underline underline-offset-4">60-inch XL</Link>.
              {' '}Minimum 10 per length, in increments of 10.
            </p>
          )}

          <details className="border-t border-gray-700 pt-4 text-sm text-gray-300">
            <summary className="cursor-pointer text-yellow-400 font-semibold py-1">Visual description and on-screen text</summary>
            <div className="mt-3 space-y-3">
              <p>The video has no spoken narration or audio track.</p>
              <p><strong className="text-white">0:00–0:17.1:</strong> A gloved operator positions and handles a cable and yellow coupler beneath a truck, near a disconnected driveshaft. Only part of the tie-up process is shown.</p>
              <p>On-screen labels identify this as a field demonstration, state that cables are single-use, and direct viewers to the full instructions. The footage also displays the caption “No worries with driveshaft cables.”</p>
              <p><strong className="text-white">0:17.1–0:20:</strong> The closing card identifies Standard as 40 inches and XL as 60 inches, explains the 10-cable minimum per length, and states: single-use; cut off and discard after each job.</p>
              <a href={DEMO_VIDEO.src} className="inline-block text-yellow-400 underline underline-offset-4">Open the demonstration video</a>
            </div>
          </details>
        </div>
      </div>
    </section>
  )
}

export default ProductDemo
