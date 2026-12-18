import type { MetadataRoute } from 'next'

// Served at /manifest.webmanifest. Lets a phone add Wallet to its home screen as an app
// that opens full screen (see docs/phone-access.md).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Wallet',
    short_name: 'Wallet',
    description: 'Private personal finance and net worth tracking',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#f3f1eb',
    theme_color: '#f3f1eb',
    icons: [
      { src: '/app-icon/192', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/app-icon/512', sizes: '512x512', type: 'image/png', purpose: 'any' },
      // The mark sits inside the central safe zone, so the same image works when Android crops it.
      { src: '/app-icon/512', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
