import { ImageResponse } from 'next/og'

// Wallet's home screen icon: the sidebar's "W" mark, full bleed so iOS can round the corners
// and Android can crop it to a circle (the mark stays inside the central safe zone).
// Same drawing as src/app/icon.svg. Rendered to PNG on request, so the repo holds no image files.
export function appIconResponse(size: number): ImageResponse {
  return new ImageResponse(
    (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width={size} height={size}>
        <rect width="512" height="512" fill="#203944" />
        <rect x="96" y="96" width="320" height="320" rx="80" fill="#d69562" />
        <polyline
          points="166,206 211,316 256,226 301,316 346,206"
          fill="none"
          stroke="#203944"
          strokeWidth="36"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
    { width: size, height: size },
  )
}
