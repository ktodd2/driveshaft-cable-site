const SITE_URL = 'https://driveshaftcable.com'

// These fields describe the actual silent, 20-second derivative published for
// this page, not the longer installation reel already on the homepage.
export const DEMO_VIDEO = Object.freeze({
  watchPath: '/driveshaft-tie-up-demo',
  src: '/videos/demo-portrait-20s.mp4',
  squareSrc: '/videos/demo-square-20s.mp4',
  poster: '/videos/demo-portrait-poster.jpg',
  captions: '/videos/demo-en.vtt',
  name: 'Driveshaft Cable field tie-up demonstration',
  description: 'A silent, 20-second product demonstration showing a gloved operator handling a driveshaft tie-up cable beneath a truck. This brief excerpt does not replace the full tie-up instructions.',
  duration: 'PT20S',
  durationSeconds: 20,
  uploadDate: '2026-12-05T22:42:50Z',
  width: 720,
  height: 1280,
})

export function demoVideoStructuredData({ pagePath = DEMO_VIDEO.watchPath } = {}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    '@id': `${SITE_URL}${DEMO_VIDEO.watchPath}#video`,
    name: DEMO_VIDEO.name,
    description: DEMO_VIDEO.description,
    thumbnailUrl: [`${SITE_URL}${DEMO_VIDEO.poster}`],
    uploadDate: DEMO_VIDEO.uploadDate,
    duration: DEMO_VIDEO.duration,
    contentUrl: `${SITE_URL}${DEMO_VIDEO.src}`,
    inLanguage: 'en-US',
    publisher: {
      '@type': 'Organization',
      name: 'Driveshaft Cable',
      url: SITE_URL,
    },
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': `${SITE_URL}${pagePath}`,
    },
  }
}
