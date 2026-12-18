import { cookies } from 'next/headers'
import { getDb } from '@/db'
import { accountForToken, SESSION_COOKIE, SESSION_DAYS, sessionToken, type Account } from './auth'

// Reading and writing the session cookie in a Next.js request.

/** The signed-in account, or null. */
export async function currentAccount(): Promise<Account | null> {
  return accountForToken(getDb(), (await cookies()).get(SESSION_COOKIE)?.value)
}

export async function startSession(accountId: number) {
  ;(await cookies()).set(SESSION_COOKIE, await sessionToken(getDb(), accountId), {
    httpOnly: true,
    sameSite: 'lax',
    // Served over plain http on this computer and, optionally, on your home Wi-Fi.
    secure: false,
    path: '/',
    maxAge: SESSION_DAYS * 86_400,
  })
}

export async function endSession() {
  ;(await cookies()).delete(SESSION_COOKIE)
}
