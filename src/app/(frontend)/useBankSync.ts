'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { BankSyncResponse } from '@/app/api/bank-sync/route'
import type { BanksData } from '@/lib/bank-sync'

const SYNC_EVERY_MS = 4 * 60 * 60 * 1000
/** Checked often, as timers stand still while the laptop sleeps. */
const CHECK_EVERY_MS = 60_000
/** A bank connected just now: Plaid takes a while to collect its history, so ask again soon, then less often. */
const COLLECTING_RETRY_MS = 15_000
const COLLECTING_SLOW_MS = 5 * 60_000
const COLLECTING_FAST_TRIES = 20

type Notice = { type: 'ok' | 'error'; text: string }

/** Syncs your banks when Wallet opens, every few hours while it's open, and when you ask. Only says something when there's something new. */
export function useBankSync(banks: BanksData, notify: (notice: Notice) => void) {
  const router = useRouter()
  const [syncing, setSyncing] = useState(false)
  const last = useRef(0)
  const running = useRef<Promise<void> | null>(null)
  const tell = useRef(notify)
  useEffect(() => { tell.current = notify })

  const sync = useCallback((force: boolean): Promise<void> => {
    const work = async () => {
      last.current = Date.now()
      setSyncing(true)
      try {
        const response = await fetch('/api/bank-sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ force }) })
        const answer = await response.json() as BankSyncResponse
        if (answer.ok) {
          if (answer.result.changed) router.refresh()
          // Problems that fix themselves are only worth a message when you asked.
          if (force && answer.result.problem) tell.current({ type: 'error', text: answer.result.problem })
          else if (answer.message) tell.current({ type: 'ok', text: answer.message })
          else if (force) tell.current({ type: 'ok', text: 'Synced. Nothing new.' })
        } else if (force) tell.current({ type: 'error', text: answer.error })
      } catch {
        if (force) tell.current({ type: 'error', text: 'The sync didn’t finish. Try again.' })
      } finally {
        setSyncing(false)
      }
    }
    // One at a time. Asked for during another sync, yours runs after it.
    if (running.current && !force) return running.current
    const next = (running.current ?? Promise.resolve()).then(work).finally(() => {
      if (running.current === next) running.current = null
    })
    running.current = next
    return next
  }, [router])

  const active = banks.list.length > 0 || banks.signingIn
  useEffect(() => {
    if (!active) return
    const check = () => {
      if (Date.now() - last.current >= SYNC_EVERY_MS) void sync(false)
    }
    check()
    const timer = setInterval(check, CHECK_EVERY_MS)
    return () => clearInterval(timer)
  }, [active, sync])

  const collecting = banks.list.some(bank => bank.collecting)
  useEffect(() => {
    if (!collecting) return
    let tries = 0
    let timer: ReturnType<typeof setTimeout>
    const schedule = () => {
      timer = setTimeout(async () => {
        tries += 1
        await sync(false)
        schedule()
      }, tries < COLLECTING_FAST_TRIES ? COLLECTING_RETRY_MS : COLLECTING_SLOW_MS)
    }
    schedule()
    return () => clearTimeout(timer)
  }, [collecting, sync])

  return { syncing, syncNow: useCallback(() => void sync(true), [sync]) }
}
