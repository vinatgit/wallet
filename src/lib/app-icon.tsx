import { ImageResponse } from 'next/og'

// Wallet's home screen icon: the logo (src/app/icon.svg) on a full-bleed square, so iOS can
// round the corners and Android can crop it to a circle. The wallet is scaled to 82% around the
// centre to stay inside Android's safe zone. Rendered to PNG on request, so the repo holds no
// image files.
export function appIconResponse(size: number): ImageResponse {
  return new ImageResponse(
    (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width={size} height={size}>
        <rect width="1024" height="1024" fill="#f7c7a2" />
        <g transform="translate(92.16 92.16) scale(0.82)">
          <path d="M142 420V400Q142 300 220 287L745 188Q836 172 836 290V420Z" fill="#d87645" />
          <path d="M276 340L267 262Q263 222 292 216L655 152Q686 148 690 188L706 340Z" fill="#fff2da" />
          <path d="M197 340H760Q857 340 857 460V710Q857 836 760 836H245Q142 836 142 710V395Q142 340 197 340Z" fill="#a9452d" />
          <path d="M730 497H850Q878 497 878 530V650Q878 680 850 680H730A71 91.5 0 0 1 730 497Z" fill="#d87645" />
          <ellipse cx="735" cy="588" rx="25" ry="33" fill="#fff2da" />
        </g>
      </svg>
    ),
    { width: size, height: size },
  )
}
