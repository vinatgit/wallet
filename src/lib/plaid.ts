// The few Plaid API calls Wallet makes, straight from this computer with your own keys.
// https://plaid.com/docs/api/

export type PlaidKeys = { clientId: string; secret: string }

const TIMEOUT_MS = 60_000
/** As far back as Plaid goes. It can't be changed once a bank is connected. */
const HISTORY_DAYS = 730

/** Plaid's production API. WALLET_PLAID_URL points it at the sandbox, or at the tests' stand-in. */
const baseURL = () => process.env.WALLET_PLAID_URL || 'https://production.plaid.com'

export class PlaidError extends Error {
  constructor(readonly type: string, readonly code: string, message: string) {
    super(message)
  }
}

/** The connection to Plaid itself failed, e.g. you're offline. */
export const isOffline = (error: unknown) => error instanceof PlaidError && error.type === 'NETWORK'

async function call<T>(keys: PlaidKeys, path: string, body: object = {}): Promise<T> {
  let response: Response
  let data: unknown
  try {
    response = await fetch(`${baseURL()}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'PLAID-CLIENT-ID': keys.clientId, 'PLAID-SECRET': keys.secret },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    })
    data = await response.json()
  } catch {
    throw new PlaidError('NETWORK', 'NETWORK', 'Couldn’t reach Plaid. Check your internet connection and try again.')
  }
  if (!response.ok) {
    const error = data as { error_type?: string; error_code?: string; error_message?: string; display_message?: string | null }
    throw new PlaidError(error.error_type ?? 'API_ERROR', error.error_code ?? `HTTP_${response.status}`, error.display_message || error.error_message || `Plaid answered ${response.status}.`)
  }
  return data as T
}

/**
 * Starts a sign-in on a page Plaid hosts, which opens in your browser. With an access token, it's
 * for a bank that's already connected: signing in again, or changing which accounts are shared.
 */
export async function createSignIn(keys: PlaidKeys, accessToken?: string) {
  const result = await call<{ link_token: string; expiration: string; hosted_link_url?: string }>(keys, '/link/token/create', {
    client_name: 'Wallet',
    language: 'en',
    country_codes: ['US'],
    // Required by Plaid. There's one person per copy of Wallet, and it must not identify you.
    user: { client_user_id: 'wallet-user' },
    hosted_link: {},
    ...(accessToken
      ? { access_token: accessToken, update: { account_selection_enabled: true } }
      : { products: ['transactions'], transactions: { days_requested: HISTORY_DAYS } }),
  })
  if (!result.hosted_link_url || !/^https?:\/\//.test(result.hosted_link_url)) throw new PlaidError('API_ERROR', 'NO_HOSTED_LINK', 'Plaid didn’t return a sign-in page. Try again in a few minutes.')
  return { token: result.link_token, url: result.hosted_link_url }
}

export type SignInResult = {
  /** One for each bank login just connected (none when signing in again). */
  connected: Array<{ publicToken: string; institutionId: string | null; name: string }>
  /** You left Plaid's page, whether or not you finished. */
  finished: boolean
}

export async function signInResult(keys: PlaidKeys, token: string): Promise<SignInResult> {
  type Institution = { name?: string; institution_id?: string } | null
  const { link_sessions: sessions } = await call<{ link_sessions?: Array<{ finished_at?: string | null; results?: { item_add_results?: Array<{ public_token: string; institution?: Institution }> } | null }> }>(keys, '/link/token/get', { link_token: token })
  return {
    connected: (sessions ?? []).flatMap(session => session.results?.item_add_results ?? []).map(item => ({
      publicToken: item.public_token, institutionId: item.institution?.institution_id ?? null, name: item.institution?.name || 'Your bank',
    })),
    finished: (sessions ?? []).some(session => session.finished_at),
  }
}

export async function exchangeToken(keys: PlaidKeys, publicToken: string) {
  const result = await call<{ access_token: string; item_id: string }>(keys, '/item/public_token/exchange', { public_token: publicToken })
  return { accessToken: result.access_token, itemId: result.item_id }
}

export type PlaidAccount = { account_id: string; name: string; official_name?: string | null; mask?: string | null; type: string; subtype?: string | null; balances?: { iso_currency_code?: string | null } }

export const getAccounts = async (keys: PlaidKeys, accessToken: string) =>
  (await call<{ accounts: PlaidAccount[] }>(keys, '/accounts/get', { access_token: accessToken })).accounts

/** Whether Plaid can still reach the bank, when it last did, and when your permission runs out. */
export async function getItem(keys: PlaidKeys, accessToken: string) {
  const { item, status } = await call<{
    item: { error?: { error_type: string; error_code: string; error_message?: string } | null; consent_expiration_time?: string | null }
    status?: { transactions?: { last_successful_update?: string | null } | null } | null
  }>(keys, '/item/get', { access_token: accessToken })
  return {
    error: item.error ? new PlaidError(item.error.error_type, item.error.error_code, item.error.error_message ?? '') : null,
    consentExpiresAt: item.consent_expiration_time ?? null,
    updatedAt: status?.transactions?.last_successful_update ?? null,
  }
}

export const removeItem = (keys: PlaidKeys, accessToken: string) => call(keys, '/item/remove', { access_token: accessToken })

export type PlaidTransaction = {
  transaction_id: string
  account_id: string
  /** Positive when money leaves the account. */
  amount: number
  iso_currency_code?: string | null
  /** The day it posted. */
  date: string
  /** The day it was made, when the bank says. */
  authorized_date?: string | null
  name: string
  original_description?: string | null
  pending: boolean
  personal_finance_category?: { primary: string; detailed: string; confidence_level?: string | null } | null
}

export type PlaidChanges = {
  /** New and changed transactions; the same id can have been sent before. */
  transactions: PlaidTransaction[]
  removed: string[]
  cursor: string | null
  /** false while Plaid is still collecting older transactions. */
  historyReady: boolean
}

/** Everything that changed since `cursor`, or everything there is without one. */
export async function getChanges(keys: PlaidKeys, accessToken: string, cursor: string | null): Promise<PlaidChanges> {
  for (let attempt = 1; ; attempt++) {
    try {
      const transactions = new Map<string, PlaidTransaction>()
      const removed = new Set<string>()
      let next = cursor
      let status = ''
      for (let more = true; more;) {
        const page = await call<{ added: PlaidTransaction[]; modified: PlaidTransaction[]; removed: Array<{ transaction_id: string }>; next_cursor: string; has_more: boolean; transactions_update_status?: string }>(keys, '/transactions/sync', {
          access_token: accessToken, count: 500, options: { include_original_description: true }, ...(next ? { cursor: next } : {}),
        })
        for (const row of [...page.added, ...page.modified]) {
          transactions.set(row.transaction_id, row)
          removed.delete(row.transaction_id)
        }
        for (const row of page.removed) {
          transactions.delete(row.transaction_id)
          removed.add(row.transaction_id)
        }
        next = page.next_cursor || null
        status = page.transactions_update_status ?? ''
        more = page.has_more
      }
      return { transactions: [...transactions.values()], removed: [...removed], cursor: next, historyReady: status !== 'NOT_READY' && status !== 'INITIAL_UPDATE_COMPLETE' }
    } catch (error) {
      // The list changed while it was being read: Plaid asks to start over from the first page.
      if (error instanceof PlaidError && error.code === 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION' && attempt < 3) continue
      // A bank connected moments ago: Plaid hasn't read anything yet.
      if (error instanceof PlaidError && error.code === 'PRODUCT_NOT_READY') return { transactions: [], removed: [], cursor, historyReady: false }
      throw error
    }
  }
}
