'use client'

import { useEffect, useRef, useState } from 'react'
import { signOutAction } from './auth-actions'

/** The account icon: clicking it opens a small menu with Profile and Sign out, and the app's version. */
export default function ProfileMenu({ name, email, onProfile, onCategoryRules, onMerchantGroups, version = null }: { name: string; email: string; onProfile: () => void; onCategoryRules: () => void; onMerchantGroups: () => void; version?: string | null }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const close = (event: Event) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
        return
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
      if (!items.length) return
      event.preventDefault()
      const index = items.indexOf(document.activeElement as HTMLElement)
      const next = event.key === 'ArrowDown' ? (index + 1) % items.length : (index - 1 + items.length) % items.length
      items[next].focus()
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const initial = ((name || email)[0] ?? 'W').toUpperCase()

  return (
    <div className="profile-menu" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="profile-avatar"
        aria-label="Account menu"
        title="Account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
      >{initial}</button>
      {open && (
        <div className="profile-menu-list" role="menu" aria-label="Account menu" ref={menuRef}>
          <div className="profile-menu-who">
            <strong>{name || 'Signed in'}</strong>
            {email && <span>{email}</span>}
          </div>
          <button type="button" role="menuitem" className="profile-menu-item" onClick={() => { setOpen(false); onProfile() }}>Profile</button>
          <button type="button" role="menuitem" className="profile-menu-item" onClick={() => { setOpen(false); onCategoryRules() }}>Category rules</button>
          <button type="button" role="menuitem" className="profile-menu-item" onClick={() => { setOpen(false); onMerchantGroups() }}>Merchant groups</button>
          <form action={signOutAction}>
            <button type="submit" role="menuitem" className="profile-menu-item">Sign out</button>
          </form>
          {version && <div className="profile-menu-version">Wallet {version}</div>}
        </div>
      )}
    </div>
  )
}
