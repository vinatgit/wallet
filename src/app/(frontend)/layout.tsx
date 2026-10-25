import type { Metadata } from 'next'
import './styles.css'

export const metadata: Metadata = {
  title: 'Wallet',
  description: 'Private personal finance and net worth tracking',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>
}
