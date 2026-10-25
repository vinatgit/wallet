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

export function analyzeCreditCardCSV(source: string, fileName: string): StatementPreview {
  const rows = parseRows(source.replace(/^\uFEFF/, ''))
  if (!rows.length) throw new Error('The CSV does not contain any transaction rows.')

  const firstRow = rows[0].map(value => value.trim())
  const headerless = /^\d{4}-\d{2}-\d{2}$/.test(firstRow[0] ?? '') && firstRow.length === 3
  const headers = headerless ? ['Date', 'Description', 'Amount'] : firstRow
  const dataRows = headerless ? rows : rows.slice(1)
  const has = (...names: string[]) => names.every(name => headers.includes(name))

  let format = ''
  let accountType: StatementPreview['accountType'] = 'Credit card'
  if (headerless) {
    format = 'Three-column bank export'
    accountType = 'Bank account'
  } else if (has('Details', 'Posting Date', 'Description', 'Amount', 'Type', 'Balance')) {
    format = 'Chase checking'
    accountType = 'Bank account'
  } else if (has('Transaction Date', 'Post Date', 'Description', 'Category', 'Type', 'Amount')) {
    format = 'Chase credit card'
  } else if (has('Date', 'Description', 'Amount', 'Extended Details', 'Category')) {
    format = 'American Express'
  } else if (has('Date', 'Description', 'Amount')) {
    format = 'Generic card CSV'
  } else {
    throw new Error('This CSV format is not recognized yet. Map its date, description, and amount columns first.')
  }

  const get = (row: string[], name: string) => (row[headers.indexOf(name)] ?? '').trim()
  const categoryCounts = new Map<string, number>()
  const dates: Date[] = []
  let validRows = 0
  let expenses = 0
  let transfers = 0
  let income = 0
  let refunds = 0
  let fees = 0
  let totalExpenses = 0

  for (const row of dataRows) {
    const dateColumn = format === 'Chase credit card' ? 'Transaction Date' : format === 'Chase checking' ? 'Posting Date' : 'Date'
    const date = parseDate(get(row, dateColumn))
    const description = get(row, 'Description') || get(row, 'Details') || get(row, 'Appears On Your Statement As')
    const amount = parseAmount(get(row, 'Amount'))
    if (!date || !description || Number.isNaN(amount)) continue

    validRows += 1
    dates.push(date)
    const category = get(row, 'Category')
    if (category) categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + 1)
    const type = get(row, 'Type').toUpperCase()
    const searchable = `${description} ${get(row, 'Extended Details')} ${get(row, 'Details')} ${get(row, 'Memo')}`.toLowerCase()
    const paymentText = /\b(payment|autopay|thank you|cardmember|credit card)\b/.test(searchable)
    const transferText = /\b(transfer|loan pmt|loan payment)\b/.test(searchable)
    const feeText = /\b(fee|interest charge)\b/.test(searchable)
    let kind: 'expense' | 'transfer' | 'income' | 'refund' | 'fee'

    if (format === 'Chase credit card') {
      kind = type === 'PAYMENT' ? 'transfer' : type === 'RETURN' ? 'refund' : 'expense'
    } else if (format === 'American Express' || format === 'Generic card CSV') {
      if (paymentText) kind = 'transfer'
      else if (amount < 0) kind = 'refund'
      else if (category.toLowerCase().includes('fees & adjustments') || feeText) kind = 'fee'
      else kind = 'expense'
    } else {
      const transferType = ['CHASE_TO_PARTNERFI', 'PARTNERFI_TO_CHASE', 'LOAN_PMT'].includes(type)
      if (transferType || transferText || paymentText) kind = 'transfer'
      else if (type === 'FEE_TRANSACTION' || feeText) kind = 'fee'
      else if (amount > 0) kind = 'income'
      else kind = 'expense'
    }

    if (kind === 'transfer') transfers += 1
    else if (kind === 'refund') refunds += 1
    else if (kind === 'income') income += 1
    else if (kind === 'fee') {
      fees += 1
      totalExpenses += Math.abs(amount)
    } else {
      expenses += 1
      totalExpenses += Math.abs(amount)
    }
  }

  if (!validRows) throw new Error('No valid transactions were found in the CSV.')
  dates.sort((a, b) => a.getTime() - b.getTime())
  const formatDate = (date: Date) => date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
  return {
    fileName,
    format,
    accountType,
    totalRows: dataRows.length,
    validRows,
    skippedRows: dataRows.length - validRows,
    expenses,
    transfers,
    income,
    refunds,
    fees,
    totalExpenses,
    dateStart: formatDate(dates[0]),
    dateEnd: formatDate(dates[dates.length - 1]),
    categories: [...categoryCounts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 4),
  }
}
