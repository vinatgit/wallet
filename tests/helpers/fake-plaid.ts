import http from 'node:http'

// A stand-in for the parts of Plaid that src/lib/plaid.ts calls, with a stand-in for its hosted
// sign-in page. Tests change its banks directly. Everything in it is made up.

export type FakeTransaction = { transaction_id: string; account_id: string; amount: number; date: string; name: string; authorized_date?: string; original_description?: string; pending?: boolean; iso_currency_code?: string; personal_finance_category?: { primary: string; detailed: string; confidence_level?: string } }
export type FakeAccount = { account_id: string; name: string; mask: string; type: string; subtype: string; currency?: string }

export class FakeBank {
  /** Accounts you can share. Ones in `shared` were picked on the sign-in page. */
  shared: string[]
  error: string | null = null
  removed = false
  status = 'HISTORICAL_UPDATE_COMPLETE'
  updatedAt = new Date().toISOString()
  private log: Array<{ type: 'added' | 'modified' | 'removed'; row: FakeTransaction }> = []
  constructor(readonly name: string, readonly accounts: FakeAccount[]) {
    this.shared = accounts.map(account => account.account_id)
  }

  private current() {
    const rows = new Map<string, FakeTransaction>()
    for (const { type, row } of this.log) {
      if (type === 'removed') rows.delete(row.transaction_id)
      else rows.set(row.transaction_id, row)
    }
    return rows
  }

  add(...rows: FakeTransaction[]) { for (const row of rows) this.log.push({ type: 'added', row }) }
  modify(id: string, change: Partial<FakeTransaction>) { this.log.push({ type: 'modified', row: { ...this.current().get(id)!, ...change } }) }
  remove(id: string) { this.log.push({ type: 'removed', row: this.current().get(id)! }) }

  changes(cursor: string | undefined, pageSize: number) {
    // A cursor is "<where the reading started>:<position>", so pages continue one list.
    const [from, at] = cursor ? cursor.split(':').map(Number) : [-1, 0]
    const list = from === -1 ? [...this.current().values()].map(row => ({ type: 'added' as const, row })) : this.log
    const end = Math.min(list.length, at + pageSize)
    const page = list.slice(at, end)
    const more = end < list.length
    const clean = (row: FakeTransaction) => ({ pending: false, iso_currency_code: 'USD', ...row })
    return {
      added: page.filter(item => item.type === 'added').map(item => clean(item.row)),
      modified: page.filter(item => item.type === 'modified').map(item => clean(item.row)),
      removed: page.filter(item => item.type === 'removed').map(item => ({ transaction_id: item.row.transaction_id })),
      has_more: more,
      next_cursor: more ? `${from}:${end}` : `0:${this.log.length}`,
      transactions_update_status: this.status,
    }
  }
}

export class FakePlaid {
  clientId = 'fake-client-id'
  secret = 'fake-production-secret'
  /** The bank the sign-in page connects next. */
  next: FakeBank | null = null
  pageSize = 2
  /** Answers every call with a server error. */
  down = false
  calls: string[] = []
  private items = new Map<string, FakeBank>()
  private links = new Map<string, { accessToken?: string; bank?: FakeBank; finished: boolean }>()
  private server: http.Server | null = null
  url = ''

  async start(port = 0) {
    this.server = http.createServer((request, response) => {
      const chunks: Buffer[] = []
      request.on('data', chunk => chunks.push(chunk))
      request.on('end', () => this.answer(request, response, Buffer.concat(chunks).toString()))
    })
    await new Promise<void>(resolve => this.server!.listen(port, '127.0.0.1', resolve))
    this.url = `http://127.0.0.1:${(this.server.address() as { port: number }).port}`
    return this
  }

  async stop() {
    this.server?.closeAllConnections()
    await new Promise(resolve => this.server?.close(resolve))
  }

  /** What you do on the sign-in page: sign in, or close it. */
  finish(link: string, signedIn = true) {
    const session = this.links.get(link)!
    session.finished = true
    if (!signedIn) return
    if (session.accessToken) this.items.get(session.accessToken)!.error = null
    else session.bank = this.next!
  }

  private answer(request: http.IncomingMessage, response: http.ServerResponse, text: string) {
    const [, page, link] = new URL(request.url!, 'http://x').pathname.split('/')
    if (page === 'hosted') {
      response.setHeader('Content-Type', 'text/html')
      if (request.method === 'POST') this.finish(link, text !== 'result=close')
      return response.end(request.method === 'POST' ? '<h1>You can close this page</h1>' : `<title>Fake Plaid</title><h1>${this.next?.name ?? 'Your bank'}</h1><form method="post"><button name="result" value="done">Sign in and share</button><button name="result" value="close">Close</button></form>`)
    }
    const send = (status: number, body: object) => {
      response.statusCode = status
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify(body))
    }
    const fail = (type: string, code: string, message = code) => send(400, { error_type: type, error_code: code, error_message: message, display_message: null })
    const path = request.url!
    this.calls.push(path)
    if (this.down) return send(500, { error_type: 'API_ERROR', error_code: 'INTERNAL_SERVER_ERROR', error_message: 'Plaid is having trouble.' })
    if (request.headers['plaid-client-id'] !== this.clientId || request.headers['plaid-secret'] !== this.secret) return fail('INVALID_INPUT', 'INVALID_API_KEYS')
    const body = JSON.parse(text) as Record<string, string> & { count?: number; products?: string[] }
    const bank = body.access_token ? this.items.get(body.access_token) : undefined
    if (body.access_token && !bank) return fail('INVALID_INPUT', 'INVALID_ACCESS_TOKEN')
    if (bank?.removed) return fail('ITEM_ERROR', 'ITEM_NOT_FOUND')
    switch (path) {
      case '/link/token/create': {
        const token = `link-${this.links.size + 1}`
        this.links.set(token, { accessToken: body.access_token, finished: false })
        return send(200, { link_token: token, expiration: '', hosted_link_url: `${this.url}/hosted/${token}` })
      }
      case '/link/token/get': {
        const session = this.links.get(body.link_token)!
        const added = session.bank ? [{ public_token: `public-${body.link_token}`, institution: { name: session.bank.name, institution_id: 'ins_1' } }] : []
        return send(200, { link_sessions: session.finished ? [{ finished_at: '2027-01-02T00:00:00Z', results: { item_add_results: added } }] : [] })
      }
      case '/item/public_token/exchange': {
        const link = body.public_token.replace('public-', '')
        this.items.set(`access-${link}`, this.links.get(link)!.bank!)
        return send(200, { access_token: `access-${link}`, item_id: `item-${link}` })
      }
      case '/accounts/get':
        return send(200, { accounts: bank!.accounts.filter(account => bank!.shared.includes(account.account_id)).map(({ currency = 'USD', ...account }) => ({ ...account, balances: { iso_currency_code: currency } })) })
      case '/item/get':
        return send(200, { item: { error: bank!.error ? { error_type: 'ITEM_ERROR', error_code: bank!.error, error_message: 'Sign in again' } : null, consent_expiration_time: null }, status: { transactions: { last_successful_update: bank!.updatedAt } } })
      case '/transactions/sync':
        return send(200, bank!.changes(body.cursor, this.pageSize))
      case '/item/remove':
        bank!.removed = true
        return send(200, {})
    }
    return fail('INVALID_REQUEST', 'NOT_FOUND')
  }
}
