'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'

// Pull down at the top of the page to reload the dashboard data, like a native app.
// Only in the Home Screen app on a phone: that has no pull-to-refresh of its own, while a
// browser tab and the Mac app already have a way to reload.

/** How far (in px, after resistance) you pull before letting go refreshes. */
const THRESHOLD = 70
const MAX_PULL = 110

function isHomeScreenApp() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

/** A pull that starts here belongs to something else: an open dialog, a field, or a list that is scrolled down. */
function startsOnSomethingElse(target: EventTarget | null) {
  if (document.querySelector('.modal-backdrop')) return true
  for (let el = target instanceof Element ? target : null; el && el !== document.body; el = el.parentElement) {
    if (el.matches('input, textarea, select, [role="dialog"], [role="listbox"]')) return true
    if (el.scrollTop > 0) return true
  }
  return false
}

export default function PullToRefresh() {
  const router = useRouter()
  const [enabled, setEnabled] = useState(false)
  const [pull, setPull] = useState(0)
  const [refreshing, startRefresh] = useTransition()

  useEffect(() => setEnabled(isHomeScreenApp()), [])

  useEffect(() => {
    if (!enabled) return
    let startX = 0
    let startY = 0
    let tracking = false
    let pulling = false
    let distance = 0

    const onStart = (event: TouchEvent) => {
      tracking = pulling = false
      if (event.touches.length !== 1 || window.scrollY > 0 || startsOnSomethingElse(event.target)) return
      tracking = true
      startX = event.touches[0].clientX
      startY = event.touches[0].clientY
    }
    const onMove = (event: TouchEvent) => {
      if (!tracking) return
      const dx = event.touches[0].clientX - startX
      const dy = event.touches[0].clientY - startY
      if (!pulling) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
        // Scrolling up, or sideways (the Net worth table): not a pull.
        if (dy <= 0 || Math.abs(dx) > dy || window.scrollY > 0) {
          tracking = false
          return
        }
        pulling = true
      }
      // Stop the page's own rubber-band bounce while pulling.
      if (event.cancelable) event.preventDefault()
      distance = Math.min(MAX_PULL, Math.max(0, dy) * 0.5)
      setPull(distance)
    }
    const onEnd = () => {
      if (pulling && distance >= THRESHOLD) startRefresh(() => router.refresh())
      tracking = pulling = false
      distance = 0
      setPull(0)
    }

    window.addEventListener('touchstart', onStart, { passive: true })
    window.addEventListener('touchmove', onMove, { passive: false })
    window.addEventListener('touchend', onEnd)
    window.addEventListener('touchcancel', onEnd)
    return () => {
      window.removeEventListener('touchstart', onStart)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend', onEnd)
      window.removeEventListener('touchcancel', onEnd)
    }
  }, [enabled, router])

  if (!enabled || (pull === 0 && !refreshing)) return null
  const offset = refreshing ? THRESHOLD : pull
  const ready = pull >= THRESHOLD
  return (
    <div
      className={`pull-refresh ${refreshing ? 'refreshing' : ''} ${ready ? 'ready' : ''}`}
      style={{ transform: `translate(-50%, ${offset - 44}px)`, opacity: refreshing ? 1 : Math.min(1, pull / THRESHOLD) }}
      role="status"
      aria-label={refreshing ? 'Refreshing' : ready ? 'Release to refresh' : 'Pull to refresh'}
    >
      <span className="pull-refresh-spinner" style={refreshing ? undefined : { transform: `rotate(${pull * 4}deg)` }}/>
    </div>
  )
}
