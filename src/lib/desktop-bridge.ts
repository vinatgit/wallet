// What the desktop app's preload script (desktop/preload.cjs) adds to Wallet's pages. In a
// browser, including on a phone, it isn't there and these features stay hidden.

export type SavedLogin = { email: string; password: string }

export type WalletDesktop = {
  touchId: {
    status: () => Promise<{ available: boolean; savedEmail: string | null }>
    unlock: () => Promise<SavedLogin | null>
    stage: (email: string, password: string) => Promise<void>
    commit: () => Promise<boolean>
    discard: () => Promise<void>
    forget: () => Promise<void>
  }
}

export function walletDesktop(): WalletDesktop | null {
  if (typeof window === 'undefined') return null
  return (window as unknown as { walletDesktop?: WalletDesktop }).walletDesktop ?? null
}
