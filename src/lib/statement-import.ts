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
}

export type SkippedRow = {
  /** 1-based line number in the CSV file. */
  line: number
  values: string[]
  reason: string
}

export type StatementPreview = {
  fileName: string
  format: string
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

function parseRows(source: string) {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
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
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && source[index + 1] === '\n') index += 1
      row.push(field)
      if (row.some(value => value.trim())) rows.push(row)
      row = []
      field = ''
    } else field += character
  }
  if (field || row.length) {
    row.push(field)
    if (row.some(value => value.trim())) rows.push(row)
  }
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
  const normalized = value.trim().replace(/[$,]/g, '').replace(/^\((.*)\)$/, '-$1')
  return normalized ? Number(normalized) : Number.NaN
}

const isoDay = (date: Date) => date.toISOString().slice(0, 10)

/**
 * Parses a bank or card CSV export into normalized transactions.
 * Runs in both the browser (for the preview) and the server (for the actual import).
 */
export function parseStatementCSV(source: string, fileName: string) {
  const rows = parseRows(source.replace(/^﻿/, ''))
  if (!rows.length) throw new Error('The CSV does not contain any transaction rows.')

  const firstRow = rows[0].map(value => value.trim())
  const headerless = /^\d{4}-\d{2}-\d{2}$/.test(firstRow[0] ?? '') && firstRow.length === 3
  const headers = headerless ? ['Date', 'Description', 'Amount'] : firstRow
  const dataRows = headerless ? rows : rows.slice(1)
  const has = (...names: string[]) => names.every(name => headers.includes(name))

  let format = ''
  let accountType: StatementPreview['accountType'] = 'Credit card'
  // Which sign means "money out" in this export.
  let outflowSign: 1 | -1 = 1
  if (headerless) {
    format = 'Three-column bank export'
    accountType = 'Bank account'
    outflowSign = -1
  } else if (has('Details', 'Posting Date', 'Description', 'Amount', 'Type', 'Balance')) {
    format = 'Chase checking'
    accountType = 'Bank account'
    outflowSign = -1
  } else if (has('Transaction Date', 'Post Date', 'Description', 'Category', 'Type', 'Amount')) {
    format = 'Chase credit card'
    outflowSign = -1
  } else if (has('Date', 'Description', 'Amount', 'Extended Details', 'Category')) {
    format = 'American Express'
  } else if (has('Date', 'Description', 'Amount')) {
    format = 'Generic card CSV'
  } else {
    throw new Error('This CSV format is not recognized yet. Map its date, description, and amount columns first.')
  }

  const get = (row: string[], name: string) => (row[headers.indexOf(name)] ?? '').trim()
  const transactions: ParsedTransaction[] = []
  const skipped: SkippedRow[] = []

  dataRows.forEach((row, rowIndex) => {
    const line = rowIndex + (headerless ? 1 : 2)
    const dateColumn = format === 'Chase credit card' ? 'Transaction Date' : format === 'Chase checking' ? 'Posting Date' : 'Date'
    const rawDate = get(row, dateColumn)
    const date = parseDate(rawDate)
    const description = get(row, 'Description') || get(row, 'Details') || get(row, 'Appears On Your Statement As')
    const rawAmount = get(row, 'Amount')
    const amount = parseAmount(rawAmount)
    const reason = !rawDate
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
                : ''
    if (reason || !date) {
      skipped.push({ line, values: row.map(value => value.trim()), reason: reason || 'Invalid row' })
      return
    }

    const category = get(row, 'Category')
    const type = get(row, 'Type').toUpperCase()
    const searchable = `${description} ${get(row, 'Extended Details')} ${get(row, 'Details')} ${get(row, 'Memo')}`.toLowerCase()
    const paymentText = /\b(autopay|payment thank you|thank you for your payment|cardmember|credit card payment|card payment|online payment|mobile payment|epayment|ach pmt)\b/.test(searchable)
    const transferText = /\b(transfer|loan pmt|loan payment)\b/.test(searchable)
    const feeText = /\b(fee|interest charge)\b/.test(searchable)
    const direction: ParsedTransaction['direction'] = Math.sign(amount) === outflowSign ? 'debit' : 'credit'
    let kind: TransactionKind

    if (format === 'Chase credit card') {
      kind = type === 'PAYMENT' ? 'transfer' : type === 'RETURN' ? 'refund' : type === 'FEE' || feeText ? 'fee' : direction === 'credit' ? 'refund' : 'expense'
    } else if (format === 'American Express' || format === 'Generic card CSV') {
      if (paymentText) kind = 'transfer'
      else if (direction === 'credit') kind = 'refund'
      else if (category.toLowerCase().includes('fees & adjustments') || feeText) kind = 'fee'
      else kind = 'expense'
    } else {
      const transferType = ['CHASE_TO_PARTNERFI', 'PARTNERFI_TO_CHASE', 'LOAN_PMT', 'ACCT_XFER'].includes(type)
      if (transferType || transferText || paymentText) kind = 'transfer'
      else if (type === 'FEE_TRANSACTION' || (feeText && direction === 'debit')) kind = 'fee'
      else if (direction === 'credit') kind = 'income'
      else kind = 'expense'
    }

    transactions.push({ date: isoDay(date), description, amount: Math.abs(amount), direction, kind, category })
  })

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
