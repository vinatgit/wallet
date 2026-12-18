import type { Metadata, Viewport } from 'next'
import './styles.css'

export const metadata: Metadata = {
  title: 'Wallet',
  description: 'Private personal finance and net worth tracking',
  manifest: '/manifest.webmanifest',
  icons: { apple: '/apple-touch-icon.png' },
  // "Add to Home Screen" on iPhone: open full screen with the name Wallet.
  appleWebApp: { capable: true, title: 'Wallet', statusBarStyle: 'default' },
}

export const viewport: Viewport = {
  themeColor: '#f3f1eb',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>
}
