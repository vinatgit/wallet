import { stripMoney } from './money'
import { isReversedStatus, pairReversed } from './reversed'

export type TransactionKind = 'expense' | 'transfer' | 'income' | 'refund' | 'fee'

export type ParsedTransaction = {
  /** YYYY-MM-DD */
  date: string
  description: string
  /** Always positive; see `direction` for money in/out. */
  amount: number
  direction: 'debit' | 'credit'
  kind: TransactionKind
  /** Category name from the bank's export, if it has one. */
  category: string
  /** The bank's status for the row, when it's one Wallet doesn't know (e.g. "Other"), so you can check it. */
  unknownStatus?: string
  /** The bank says it was reversed: the date of the row in the file that cancels it out, or null if there's none (see reversed.ts). */
  reversed?: { cancelledOn: string | null }
}

export type SkippedRow = {
  /** 1-based line number in the CSV file. */
  line: number
  values: string[]
  reason: string
  /** The transaction on this row, when it could be read (e.g. a declined charge). */
  row?: Pick<ParsedTransaction, 'date' | 'description' | 'amount' | 'direction'>
  /** How many transactions come before it in the file, to show it in its place. */
  position?: number
}

/** Identifies a transaction within an account, to find ones already imported. Identical rows share a key. */
export const rowKey = (row: Pick<ParsedTransaction, 'date' | 'description' | 'amount' | 'direction'>) =>
  `${row.date}|${row.direction}|${Math.round(row.amount * 100)}|${row.description.toLowerCase().replace(/\s+/g, ' ')}`

export type StatementPreview = {
  fileName: string
  format: string
  /** The bank that made the file, when its columns say so; otherwise ''. */
  institution: string
  accountType: 'Bank account' | 'Credit card'
  totalRows: number
  validRows: number
  skippedRows: number
  expenses: number
  transfers: number
  income: number
  refunds: number
  fees: number
  totalExpenses: number
  dateStart: string
  dateEnd: string
  /** YYYY-MM-DD */
  periodStart: string
  /** YYYY-MM-DD */
  periodEnd: string
  categories: Array<{ name: string; count: number }>
}

type CsvRow = { cells: string[]; line: number }

/** Splits CSV text into rows, keeping the file line each row starts on. Blank rows are dropped. */
function parseRows(source: string) {
  const rows: CsvRow[] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  let line = 1
  let rowStart = 1
  const finishRow = () => {
    row.push(field)
    if (row.some(value => value.trim())) rows.push({ cells: row, line: rowStart })
    row = []
    field = ''
  }
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]
    if (character === '"') {
      if (quoted && source[index + 1] === '"') {
        field += '"'
        index += 1
      } else quoted = !quoted
    } else if (character === ',' && !quoted) {
      row.push(field)
      field = ''
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && source[index + 1] === '\n') index += 1
      line += 1
      if (quoted) field += '\n'
      else {
        finishRow()
        rowStart = line
      }
    } else field += character
  }
  if (field || row.length) finishRow()
  return rows
}

function parseDate(value: string) {
  let match = value.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (match) return new Date(Date.UTC(Number(match[3]), Number(match[1]) - 1, Number(match[2])))
  match = value.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (match) return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  return null
}

function parseAmount(value: string) {
  const normalized = stripMoney(value.trim()).replace(/^\((.*)\)$/, '-$1')
  return normalized ? Number(normalized) : Number.NaN
}

/**
 * Some exports (Citi) write amounts over $999 unquoted, so "$ 1,476.84" splits into "$ 1" and
 * "476.84". When a row has more cells than headers, glue such pairs back together.
 */
function repairSplitAmounts(cells: string[], expected: number) {
  const result = [...cells]
  let index = 0
  while (result.length > expected && index < result.length - 1) {
    if (/^\s*[-(]?\$?\s*\d{1,3}(,\d{3})*\s*$/.test(result[index]) && /^\d{3}(\.\d{1,2})?\)?\s*$/.test(result[index + 1])) {
      result.splice(index, 2, `${result[index]},${result[index + 1]}`)
    } else index += 1
  }
  return result
}

/** Date column names across banks, in order of preference (the transaction date beats the posting date). */
const DATE_COLUMNS = ['transaction date', 'date', 'posting date', 'posted date', 'post date']

const STATUS_COLUMNS = ['status', 'transaction status']
/** Money that never moved. */
const NEVER_CHARGED = /\b(declined?|denied|rejected|failed|cancell?ed)\b/i
/**
 * Statuses of ordinary, finished transactions. Any other one is imported but pointed out, never
 * skipped: Robinhood marks its real annual fee "Other". "Reversed" has rules of its own.
 */
const SETTLED = /^(posted|cleared|settled|completed?|processed|approved)$/i

/** Why a row with this status isn't imported, or '' if it is. */
function statusSkipReason(status: string) {
  if (NEVER_CHARGED.test(status)) return `${status[0].toUpperCase()}${status.slice(1).toLowerCase()}, never charged`
  return /pending/i.test(status) ? 'Pending, not posted yet' : ''
}

const isoDay = (date: Date) => date.toISOString().slice(0, 10)

export type ParseOptions = {
  /**
   * The account holder's name(s), e.g. "Vinayak Aggarwal", used to recognize Zelle transfers to
   * yourself when the file itself doesn't say who owns the account.
   */
  holderNames?: string[]
}

/** Account-holder names found in ACH details such as "INDN:AGGARWAL,VINAYAK". */
export function holderNamesFromText(texts: Iterable<string>): string[] {
  const names = new Set<string>()
  for (const text of texts) {
    for (const match of text.matchAll(/INDN:\s*([A-Za-z][A-Za-z ,.'-]*?)\s+CO ID/gi)) names.add(match[1].trim())
  }
  return [...names]
}

/** Lower-case name words, ignoring reference codes like "BACwjtr22qh3" or "JPM99c19x0tw". */
const nameWords = (text: string) => text.toLowerCase().split(/[\s,]+/).filter(word => word.length > 1 && /^[a-z.'-]+$/.test(word))

type Style = 'card' | 'bank'
type Layout = { format: string; institution?: string; style: Style; outflowSign: 1 | -1 }

// Phrases that identify a row's direction, used to work out the sign convention of plain
// Date/Description/Amount exports (Amex makes charges positive; Robinhood makes them negative).
const CARD_PAYMENT_RECEIVED = /\b(payment[ -]+thank you|thank you for your payment|mobile payment|online payment|autopay payment|payment received)\b/
const BANK_MONEY_IN = /\b(payroll|direct dep(osit)?|salary|interest payment|interest paid|dividend)\b/

function inferLayout(rows: Array<{ text: string; amount: number }>, fallback: Style): Layout {
  let card = 0
  let bank = 0
  let inflowPositive = 0
  let inflowNegative = 0
  for (const { text, amount } of rows) {
    if (!amount) continue
    const isCard = CARD_PAYMENT_RECEIVED.test(text)
    const isBank = !isCard && BANK_MONEY_IN.test(text)
    if (!isCard && !isBank) continue
    if (isCard) card += 1
    else bank += 1
    if (amount > 0) inflowPositive += 1
    else inflowNegative += 1
  }
  const style: Style = bank > card ? 'bank' : card > bank ? 'card' : fallback
  const outflowSign: 1 | -1 = inflowPositive + inflowNegative === 0
    ? (style === 'card' ? 1 : -1)
    : inflowPositive >= inflowNegative ? -1 : 1
  return { format: style === 'card' ? 'Card export (Date, Description, Amount)' : 'Bank export (Date, Description, Amount)', style, outflowSign }
}

// Card payments as they appear on the paying (bank) side.
const CARD_PAYMENT_SENT = /\b(bilt card|applecard|ccpymt|cc ?pymt|credit crd|crd (autopay|epay|pmt)|card online payment|card ending in|amex epayment|american ?express ach pmt|robinhood (card|ccb)|credit card payment|card payment|autopay|epayment|ach pmt)\b/
// Money moving between your own accounts.
const OWN_TRANSFER = /\b(transfer|xfer|loan pmt|loan payment|(ach )?(withdrawal|deposit) (to|from)|moneyline|moneylink)\b|\bvenmo\b.*\bcashout\b/
const INVESTING = /\b(robinhood|fidelity|fid bkg|vanguard|schwab|e\*?trade|wealthfront|betterment|coinbase|acorns|stash)\b/
const FEE = /\b(fee|interest charge)\b/
// Tax payments are tracked separately from spending, so they're treated as transfers.
const TAX_PAYMENT = /\b(irs|usataxpymt|tax ?pymt|tax ?payment|dept (of )?revenue|franchise tax)\b/
// Pet-insurance payouts reimburse vet bills, so they're credits that offset Pet spending.
const PET_INSURANCE = /\b(fetch ins|trupanion|healthy ?paws|pumpkin (pet|ins)|embrace (pet|ins)|nationwide pet|petplan|figo pet|spot pet)\b/

/** Recognizes "Zelle payment to/from <you>", money moving between your own accounts, given your name(s). */
export function zelleToSelf(holderNames: string[]): (description: string) => boolean {
  const holderNameSets: Array<Set<string>> = []
  for (const name of holderNames) {
    const words = nameWords(name)
    if (words.length && !holderNameSets.some(set => set.size === words.length && words.every(word => set.has(word)))) holderNameSets.push(new Set(words))
  }
  return description => {
    const zelle = description.match(/\bzelle (?:payment|transfer) (?:to|from) (.+?)(?:\s+conf#|\s+on\s|$)/i)
    if (!zelle) return false
    const words = nameWords(zelle[1])
    return holderNameSets.some(holder =>
      // Your full name appears ("VINAYAK AGGARWAL BACwjtr22qh3"), or every name word is yours ("VINAYAK").
      (holder.size >= 2 && [...holder].every(word => words.includes(word))) || (words.length > 0 && words.every(word => holder.has(word))))
  }
}

/** What a transaction is (spending, a transfer, income…), from how the bank describes it. Used by imports and bank sync. */
export function classify({ style, type = '', description, searchable = description.toLowerCase(), category = '', direction, toSelf }: {
  /** 'card' for a credit card, 'bank' for any other account. */
  style: Style
  /** The file's Type column, in capitals. */
  type?: string
  description: string
  /** Everything the bank says about it, in lower case. */
  searchable?: string
  category?: string
  direction: ParsedTransaction['direction']
  /** A Zelle payment between your own accounts. */
  toSelf: boolean
}): { kind: TransactionKind; category: string } {
  const is = (kind: TransactionKind) => ({ kind, category })
  if (toSelf) return is('transfer')
  if (style === 'card') {
    // A card's own statement: payments to it are transfers; credits are money back.
    // Citi labels automatic payments "AUTOPAY ... AUTO-PMT".
    if (type === 'PAYMENT' || CARD_PAYMENT_RECEIVED.test(searchable) || /^payment\b/.test(searchable) || /\bbalance transfer\b/.test(searchable) || (direction === 'credit' && /\b(autopay|auto-pmt)\b/.test(searchable))) return is('transfer')
    if (type === 'RETURN' || type === 'REFUND') return is('refund')
    if (type === 'FEE' || (direction === 'debit' && (FEE.test(searchable) || category.toLowerCase().includes('fees & adjustments')))) return is('fee')
    return is(direction === 'credit' ? 'refund' : 'expense')
  }
  // A bank account: card payments, moves between your accounts and investing are transfers.
  if (type === 'LOAN_PMT' || type === 'ACCT_XFER' || CARD_PAYMENT_SENT.test(searchable) || CARD_PAYMENT_RECEIVED.test(searchable) || OWN_TRANSFER.test(searchable) || INVESTING.test(searchable) || TAX_PAYMENT.test(searchable)) return is('transfer')
  if (direction === 'credit' && PET_INSURANCE.test(searchable)) return { kind: 'refund', category: 'Pet' }
  if (type === 'FEE_TRANSACTION' || (direction === 'debit' && FEE.test(searchable))) return is('fee')
  if (direction === 'credit') return is(/\brefund\b/.test(searchable) ? 'refund' : 'income')
  return is('expense')
}

/**
 * Parses a bank or card CSV export into normalized transactions.
 * Runs in both the browser (for the preview) and the server (for the actual import).
 */
export function parseStatementCSV(source: string, fileName: string, options: ParseOptions = {}) {
  const rows = parseRows(source.replace(/^﻿/, ''))
  if (!rows.length) throw new Error('The CSV does not contain any transaction rows.')

  const firstRow = rows[0].cells.map(value => value.trim())
  const headerless = /^\d{4}-\d{2}-\d{2}$/.test(firstRow[0] ?? '') && firstRow.length === 3
  // The header is the first row naming a date column and an amount (or debit + credit) column;
  // anything above it (e.g. Bank of America's balance summary) is ignored.
  const headerIndex = headerless
    ? -1
    : rows.slice(0, 30).findIndex(({ cells }) => {
      const keys = cells.map(cell => cell.trim().toLowerCase())
      const hasAmount = keys.includes('amount') || (keys.includes('debit') && keys.includes('credit'))
      return hasAmount && DATE_COLUMNS.some(name => keys.includes(name))
    })
  if (!headerless && headerIndex === -1) throw new Error('This CSV format is not recognized yet. Map its date, description, and amount columns first.')
  const headers = headerless ? ['Date', 'Description', 'Amount'] : rows[headerIndex].cells.map(value => value.trim())
  const dataRows = rows.slice(headerIndex + 1).map(row => ({ ...row, cells: repairSplitAmounts(row.cells, headers.length) }))
  // Column names are matched case-insensitively: Wells Fargo uses "DATE", Chase uses "Date".
  const headerKeys = headers.map(header => header.trim().toLowerCase())
  const has = (...names: string[]) => names.every(name => headerKeys.includes(name.toLowerCase()))
  const get = (row: string[], name: string) => (row[headerKeys.indexOf(name.toLowerCase())] ?? '').trim()

  const dateColumn = DATE_COLUMNS.find(name => headerKeys.includes(name)) ?? 'date'
  const descriptionColumns = ['description', 'payee', 'appears on your statement as', 'merchant', 'details'].filter(name => headerKeys.includes(name))
  const statusColumn = STATUS_COLUMNS.find(name => headerKeys.includes(name))
  const splitAmounts = !has('Amount') && has('Debit', 'Credit')
  /** Signed amount as written in the file (debit/credit columns become negative/positive). */
  const amountOf = (row: string[]) => {
    if (!splitAmounts) return { raw: get(row, 'Amount'), value: parseAmount(get(row, 'Amount')) }
    const credit = get(row, 'Credit')
    const debit = get(row, 'Debit')
    // Citi writes credits as negative numbers ("-25.00") in the Credit column, so the column
    // decides the sign, not how the number is written.
    if (credit) return { raw: credit, value: Math.abs(parseAmount(credit)) }
    return { raw: debit, value: -Math.abs(parseAmount(debit)) }
  }
  const descriptionOf = (row: string[]) => descriptionColumns.map(name => get(row, name)).find(Boolean) ?? ''

  let layout: Layout
  if (headerless) layout = inferLayout(dataRows.map(({ cells }) => ({ text: (cells[1] ?? '').toLowerCase(), amount: parseAmount(cells[2] ?? '') })), 'bank')
  else if (has('Details', 'Posting Date', 'Description', 'Amount', 'Type', 'Balance')) layout = { format: 'Chase checking', institution: 'Chase', style: 'bank', outflowSign: -1 }
  else if (has('Transaction Date', 'Post Date', 'Description', 'Category', 'Type', 'Amount')) layout = { format: 'Chase credit card', institution: 'Chase', style: 'card', outflowSign: -1 }
  else if (has('Date', 'Description', 'Amount', 'Extended Details', 'Category')) layout = { format: 'American Express', institution: 'American Express', style: 'card', outflowSign: 1 }
  // Bank of America credit cards (including Alaska Airlines / Atmos): purchases negative.
  else if (has('Posted Date', 'Reference Number', 'Payee', 'Amount')) layout = { format: 'Bank of America credit card', institution: 'Bank of America', style: 'card', outflowSign: -1 }
  else if (has('Date', 'Description', 'Amount', 'Running Bal.')) layout = { format: 'Bank of America checking', institution: 'Bank of America', style: 'bank', outflowSign: -1 }
  // Wells Fargo credit cards: purchases negative, payments and credits positive.
  else if (has('Date', 'Description', 'Amount', 'Check #', 'Status')) layout = { format: 'Wells Fargo', institution: 'Wells Fargo', style: 'card', outflowSign: -1 }
  // Citi (including Costco and American Airlines cards): separate Debit and Credit columns.
  // Other banks use those columns too, so only Citi's Status column makes the bank certain.
  else if (splitAmounts && has('Date', 'Description')) layout = { format: 'Citi', institution: has('Status') ? 'Citi' : '', style: 'card', outflowSign: -1 }
  else if (has('Transaction Date', 'Posted Date', 'Description', 'Amount', 'Raw Merchant Name')) layout = { format: 'Bilt', institution: 'Bilt', style: 'card', outflowSign: 1 }
  else if (has('Date', 'Cardholder', 'Amount', 'Points', 'Type', 'Merchant')) layout = { format: 'Robinhood credit card', institution: 'Robinhood', style: 'card', outflowSign: 1 }
  else if (descriptionColumns.length && has('Amount')) {
    layout = inferLayout(dataRows.map(({ cells }) => ({ text: descriptionOf(cells).toLowerCase(), amount: parseAmount(get(cells, 'Amount')) })), 'card')
  } else throw new Error('This CSV format is not recognized yet. Map its date, description, and amount columns first.')
  const { format, institution = '', style, outflowSign } = layout
  const accountType: StatementPreview['accountType'] = style === 'card' ? 'Credit card' : 'Bank account'

  // Whose accounts these are: from ACH details ("INDN:AGGARWAL,VINAYAK"), cardholder columns, and the caller.
  const cardholders = ['member name', 'cardholder', 'name on card'].filter(column => headerKeys.includes(column))
  const isZelleToSelf = zelleToSelf([
    ...(options.holderNames ?? []),
    ...holderNamesFromText(dataRows.map(({ cells }) => cells.join(' '))),
    ...cardholders.flatMap(column => dataRows.map(({ cells }) => get(cells, column)).filter(Boolean)),
  ])

  const transactions: ParsedTransaction[] = []
  const skipped: SkippedRow[] = []

  dataRows.forEach(({ cells: row, line }) => {
    const rawDate = get(row, dateColumn)
    const date = parseDate(rawDate)
    const description = descriptionOf(row)
    const { raw: rawAmount, value: amount } = amountOf(row)
    const status = statusColumn ? get(row, statusColumn) : ''
    const reason = /^(beginning|ending|opening|closing) balance\b/i.test(description)
      ? 'Balance line, not a transaction'
      : !rawDate
        ? 'No date'
        : !date
          ? `Unrecognized date "${rawDate}"`
          : !description
            ? 'No description'
            : !rawAmount
              ? 'No amount'
              : Number.isNaN(amount)
                ? `Unrecognized amount "${rawAmount}"`
                : amount === 0
                  ? 'Zero amount'
                  : statusSkipReason(status)
    const direction: ParsedTransaction['direction'] = Math.sign(amount) === outflowSign ? 'debit' : 'credit'
    if (reason || !date) {
      const readable = date && description && amount
      skipped.push({ line, values: row.map(value => value.trim()), reason: reason || 'Invalid row', position: transactions.length, ...(readable ? { row: { date: isoDay(date), description, amount: Math.abs(amount), direction } } : {}) })
      return
    }

    const category = get(row, 'Category')
    const type = get(row, 'Type').toUpperCase()
    const searchable = `${description} ${get(row, 'Extended Details')} ${get(row, 'Memo')}`.toLowerCase()
    const { kind, category: rowCategory } = classify({ style, type, description, searchable, category, direction, toSelf: isZelleToSelf(description) })

    transactions.push({ date: isoDay(date), description, amount: Math.abs(amount), direction, kind, category: rowCategory, ...(isReversedStatus(status) ? { reversed: { cancelledOn: null } } : status && !SETTLED.test(status) ? { unknownStatus: status } : {}) })
  })
  for (const [row, cancelledOn] of pairReversed(transactions)) row.reversed = { cancelledOn }

  if (!transactions.length) throw new Error('No valid transactions were found in the CSV.')

  const sortedDates = transactions.map(t => t.date).sort()
  const formatDate = (day: string) =>
    new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
  const categoryCounts = new Map<string, number>()
  for (const t of transactions) if (t.category) categoryCounts.set(t.category, (categoryCounts.get(t.category) ?? 0) + 1)
  const count = (kind: TransactionKind) => transactions.filter(t => t.kind === kind).length

  const preview: StatementPreview = {
    fileName,
    format,
    institution,
    accountType,
    totalRows: dataRows.length,
    validRows: transactions.length,
    skippedRows: dataRows.length - transactions.length,
    expenses: count('expense'),
    transfers: count('transfer'),
    income: count('income'),
    refunds: count('refund'),
    fees: count('fee'),
    totalExpenses: transactions.filter(t => t.kind === 'expense' || t.kind === 'fee').reduce((sum, t) => sum + t.amount, 0),
    dateStart: formatDate(sortedDates[0]),
    dateEnd: formatDate(sortedDates[sortedDates.length - 1]),
    periodStart: sortedDates[0],
    periodEnd: sortedDates[sortedDates.length - 1],
    categories: [...categoryCounts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 4),
  }
  return { preview, transactions, skipped, headers }
}

export function analyzeCreditCardCSV(source: string, fileName: string): StatementPreview {
  return parseStatementCSV(source, fileName).preview
}

/**
 * Banks label categories differently. American Express uses "Main-Sub" ("Restaurant-Restaurant",
 * "Merchandise & Supplies-Groceries"). Returns a readable label and the names to try matching
 * against your categories, most specific first.
 */
export function bankCategoryNames(raw: string): { label: string; candidates: string[] } {
  const full = raw.trim()
  if (!full) return { label: '', candidates: [] }
  const dash = full.indexOf('-')
  if (dash <= 0 || dash === full.length - 1) return { label: full, candidates: [full] }
  const main = full.slice(0, dash).trim()
  const sub = full.slice(dash + 1).trim()
  if (main.toLowerCase() === sub.toLowerCase()) return { label: main, candidates: [full, main] }
  return { label: `${main} › ${sub}`, candidates: [full, sub, main] }
}
