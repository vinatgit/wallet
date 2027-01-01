'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export type RowMenuItem = { label: string; onSelect: () => void }

const ITEM_HEIGHT = 36

/** The ••• button on a row, and the small menu it opens. */
export default function RowMenu({ label, items, active }: { label: string; items: RowMenuItem[]; active: boolean }) {
  const [position, setPosition] = useState<{ right: number; top?: number; bottom?: number } | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const open = position !== null

  function toggle() {
    const rect = triggerRef.current?.getBoundingClientRect()
    if (open || !rect) return setPosition(null)
    // Fixed to the screen so the scrolling table doesn't clip it; it opens upwards near the bottom.
    const right = document.documentElement.clientWidth - rect.right
    const fits = window.innerHeight - rect.bottom > items.length * ITEM_HEIGHT + 20
    setPosition(fits ? { right, top: rect.bottom + 4 } : { right, bottom: window.innerHeight - rect.top + 4 })
  }

  useEffect(() => {
    if (!open) return
    const options = () => [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    options()[0]?.focus({ preventScroll: true })
    const close = () => setPosition(null)
    // Closes once the row moves away from under the menu, not for a scroll that had already ended.
    const openedAt = triggerRef.current?.getBoundingClientRect().top ?? 0
    const onScroll = () => {
      if (Math.abs((triggerRef.current?.getBoundingClientRect().top ?? 0) - openedAt) > 2) close()
    }
    const onPointer = (event: Event) => {
      if (!menuRef.current?.contains(event.target as Node) && !triggerRef.current?.contains(event.target as Node)) close()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        close()
        triggerRef.current?.focus()
      } else if (event.key === 'Tab') close()
      else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const all = options()
        const index = all.indexOf(document.activeElement as HTMLElement)
        all[(index + (event.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus()
      }
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  return <>
    <button ref={triggerRef} type="button" className={`row-more ${active || open ? 'on' : ''}`} aria-label={label} title="More" aria-haspopup="menu" aria-expanded={open} onClick={toggle}>•••</button>
    {open && createPortal(<div ref={menuRef} className="wallet-dropdown-menu row-menu" role="menu" aria-label={label} style={position}>
      {items.map(item => <button type="button" role="menuitem" key={item.label} className="wallet-dropdown-option" onClick={() => { setPosition(null); item.onSelect() }}>{item.label}</button>)}
    </div>, document.body)}
  </>
}
