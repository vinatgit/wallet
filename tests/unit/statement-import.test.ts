import { describe, expect, it } from 'vitest'
import {
  analyzeCreditCardCSV,
  bankCategoryNames,
  holderNamesFromText,
  parseStatementCSV,
  type ParsedTransaction,
} from '@/lib/statement-import'
import { readStatement } from '../helpers/fixtures'

// Every fixture is a small, made-up export in the shape of a real bank's CSV. None of it is real data.

/** The fields worth comparing, in file order. */
const rows = (transactions: ParsedTransaction[]) =>
  transactions.map(t => [t.date, t.description, t.amount, t.direction, t.kind] as const)

describe('parseStatementCSV: one test per bank format', () => {
  it('reads Chase checking (Details, Posting Date, ..., Balance)', () => {
    const { preview, transactions, skipped } = parseStatementCSV(readStatement('chase-checking.csv'), 'chase-checking.csv')
    expect(preview.format).toBe('Chase checking')
    expect(preview.accountType).toBe('Bank account')
    expect(skipped).toEqual([])
    expect(rows(transactions)).toEqual([
      ['2026-01-03', "TRADER JOE'S #123 SPRINGFIELD", 54.21, 'debit', 'expense'],
      ['2026-01-15', 'ACME CORP PAYROLL PPD ID: 000000001', 2500, 'credit', 'income'],
      // Paying a credit card from checking is money moving between your own accounts.
      ['2026-01-16', 'CHASE CREDIT CRD AUTOPAY PPD ID: 000000002', 300, 'debit', 'transfer'],
      ['2026-01-17', 'Online Transfer to SAV ...1234 transaction#: 1', 1000, 'debit', 'transfer'],
      ['2026-01-18', 'MONTHLY SERVICE FEE', 12, 'debit', 'fee'],
      // Pet insurance payouts offset vet bills.
      ['2026-01-20', 'FETCH INS PET CLAIM', 80, 'credit', 'refund'],
      // Without knowing whose account this is, Zelle from a person is income.
      ['2026-01-21', 'Zelle payment from JANE TESTER XYZ123abc', 40, 'credit', 'income'],
      ['2026-01-22', 'Zelle payment to ALEX SAMPLE JPM99zz', 25, 'debit', 'expense'],
      // Tax payments and investing are tracked outside spending.
      ['2026-01-23', 'IRS USATAXPYMT 2025', 500, 'debit', 'transfer'],
      ['2026-01-24', 'ROBINHOOD DEBITS', 200, 'debit', 'transfer'],
    ])
    expect(transactions.find(t => t.description.startsWith('FETCH'))?.category).toBe('Pet')
    expect(preview).toMatchObject({
      totalRows: 10,
      validRows: 10,
      skippedRows: 0,
      expenses: 2,
      transfers: 4,
      income: 2,
      refunds: 1,
      fees: 1,
      periodStart: '2026-01-03',
      periodEnd: '2026-01-24',
      dateStart: 'Jan 3, 2026',
      dateEnd: 'Jan 24, 2026',
    })
    // Expenses plus fees: 54.21 + 25 + 12.
    expect(preview.totalExpenses).toBeCloseTo(91.21, 2)
  })

  it('treats Zelle to or from the account holder as a transfer when their name is known', () => {
    const { transactions } = parseStatementCSV(readStatement('chase-checking.csv'), 'chase-checking.csv', { holderNames: ['Jane Tester'] })
    const zelle = transactions.filter(t => t.description.startsWith('Zelle'))
    expect(zelle.map(t => [t.description.split(' ').slice(3, 5).join(' '), t.kind])).toEqual([
      ['JANE TESTER', 'transfer'],
      ['ALEX SAMPLE', 'expense'],
    ])
  })

  it('reads Chase credit cards (Transaction Date, Post Date, Category, Type)', () => {
    const { preview, transactions } = parseStatementCSV(readStatement('chase-card.csv'), 'chase-card.csv')
    expect(preview.format).toBe('Chase credit card')
    expect(preview.accountType).toBe('Credit card')
    expect(rows(transactions)).toEqual([
      ['2026-02-01', 'STARBUCKS STORE 00001', 6.45, 'debit', 'expense'],
      ['2026-02-03', 'AMAZON MKTPL*AB12CD34', 29.99, 'debit', 'expense'],
      ['2026-02-05', 'Payment Thank You-Mobile', 500, 'credit', 'transfer'],
      ['2026-02-06', 'AMAZON MKTPL*AB12CD34', 29.99, 'credit', 'refund'],
      ['2026-02-08', 'LATE FEE', 39, 'debit', 'fee'],
      ['2026-02-09', 'SHELL OIL 12345', 41.1, 'debit', 'expense'],
    ])
    expect(transactions.map(t => t.category)).toEqual(['Food & Drink', 'Shopping', '', 'Shopping', 'Fees & Adjustments', 'Gas'])
    expect(preview.categories).toEqual([
      { name: 'Shopping', count: 2 },
      { name: 'Food & Drink', count: 1 },
      { name: 'Fees & Adjustments', count: 1 },
      { name: 'Gas', count: 1 },
    ])
  })

  it('reads American Express (charges positive, quoted multi-line addresses)', () => {
    const { preview, transactions, skipped } = parseStatementCSV(readStatement('amex.csv'), 'amex.csv')
    expect(preview.format).toBe('American Express')
    expect(skipped).toEqual([])
    expect(rows(transactions)).toEqual([
      ['2026-03-02', 'AplPay UBER EATS', 23.5, 'debit', 'expense'],
      ['2026-03-04', 'WHOLE FOODS MARKET', 88.12, 'debit', 'expense'],
      ['2026-03-05', 'AUTOPAY PAYMENT - THANK YOU', 400, 'credit', 'transfer'],
      ['2026-03-06', 'WHOLE FOODS MARKET', 10, 'credit', 'refund'],
    ])
    expect(transactions[0].category).toBe('Restaurant-Restaurant')
  })

  it('works out the sign of plain Amex exports (Date, Description, Amount) from payment rows', () => {
    const { preview, transactions } = parseStatementCSV(readStatement('amex-plain.csv'), 'amex-plain.csv')
    expect(preview.format).toBe('Card export (Date, Description, Amount)')
    expect(preview.accountType).toBe('Credit card')
    expect(rows(transactions)).toEqual([
      ['2026-04-01', 'NETFLIX.COM', 15.49, 'debit', 'expense'],
      ['2026-04-02', 'ONLINE PAYMENT - THANK YOU', 200, 'credit', 'transfer'],
      ['2026-04-03', 'CORNER BAKERY', 8.25, 'debit', 'expense'],
    ])
  })

  it('reads Bank of America checking, skipping the balance summary above the header', () => {
    const { preview, transactions, skipped } = parseStatementCSV(readStatement('bofa-checking.csv'), 'bofa-checking.csv')
    expect(preview.format).toBe('Bank of America checking')
    expect(preview.accountType).toBe('Bank account')
    expect(rows(transactions)).toEqual([
      ['2026-01-05', 'EXAMPLE CO DES:PAYROLL ID:XXXXX INDN:TESTER,JANE CO ID:XXXXX PPD', 3000, 'credit', 'income'],
      ['2026-01-07', 'Online Banking transfer to SAV 1234 Confirmation# 0000000001', 250, 'debit', 'transfer'],
      ['2026-01-09', 'CITY WATER UTILITY', 1000, 'debit', 'expense'],
      // The holder's name comes from the payroll row's INDN: field, so this Zelle is to yourself.
      ['2026-01-10', 'Zelle payment to JANE TESTER Conf# abc123', 100, 'debit', 'transfer'],
    ])
    expect(skipped).toEqual([
      expect.objectContaining({ line: 8, reason: 'Balance line, not a transaction' }),
      expect.objectContaining({ line: 13, reason: 'Zero amount' }),
    ])
    expect(preview).toMatchObject({ totalRows: 6, validRows: 4, skippedRows: 2 })
  })

  it('reads Bank of America and Alaska (Atmos) credit cards (Posted Date, Reference Number, Payee)', () => {
    const { preview, transactions } = parseStatementCSV(readStatement('bofa-card.csv'), 'bofa-card.csv')
    expect(preview.format).toBe('Bank of America credit card')
    expect(rows(transactions)).toEqual([
      ['2026-05-02', 'ALASKA AIR 0270000000000', 312.4, 'debit', 'expense'],
      ['2026-05-03', 'PAYMENT - THANK YOU', 500, 'credit', 'transfer'],
      ['2026-05-04', 'SAFEWAY #1234', 62.18, 'debit', 'expense'],
      ['2026-05-05', 'SAFEWAY #1234', 12, 'credit', 'refund'],
    ])
  })

  it('reads Wells Fargo (upper-case headers) and skips pending rows', () => {
    const { preview, transactions, skipped } = parseStatementCSV(readStatement('wells-fargo.csv'), 'wells-fargo.csv')
    expect(preview.format).toBe('Wells Fargo')
    expect(rows(transactions)).toEqual([
      ['2026-06-01', 'COSTCO GAS #0001', 45, 'debit', 'expense'],
      ['2026-06-02', 'ONLINE PAYMENT THANK YOU', 300, 'credit', 'transfer'],
      ['2026-06-04', 'FOREIGN TRANSACTION FEE', 1.2, 'debit', 'fee'],
    ])
    expect(skipped).toEqual([
      { line: 4, values: ['06/03/2026', 'TARGET 00012345', '-19.99', '', 'Pending'], reason: 'Pending, not posted yet', position: 2, row: { date: '2026-06-03', description: 'TARGET 00012345', amount: 19.99, direction: 'debit' } },
    ])
  })

  it('reads Citi (Costco, American Airlines) with Debit and Credit columns and unquoted thousands', () => {
    const { preview, transactions, skipped } = parseStatementCSV(readStatement('citi.csv'), 'citi.csv')
    expect(preview.format).toBe('Citi')
    expect(skipped).toEqual([])
    expect(rows(transactions)).toEqual([
      // "$ 1,476.84" written without quotes splits into two cells; they're glued back together.
      ['2026-07-01', 'COSTCO WHSE #0001', 1476.84, 'debit', 'expense'],
      // Citi writes credits as negative numbers in the Credit column.
      ['2026-07-02', 'AUTOPAY 000000000000000AUTOPAY AUTO-PMT', 1500, 'credit', 'transfer'],
      ['2026-07-03', 'AMERICAN AIRLINES 0010000000000', 250, 'debit', 'expense'],
      ['2026-07-04', 'COSTCO WHSE #0001', 20, 'credit', 'refund'],
    ])
  })

  it('reads Bilt (charges positive, payments negative)', () => {
    const { preview, transactions } = parseStatementCSV(readStatement('bilt.csv'), 'bilt.csv')
    expect(preview.format).toBe('Bilt')
    expect(rows(transactions)).toEqual([
      ['2026-08-01', 'Rent Payment', 2000, 'debit', 'expense'],
      ['2026-08-03', 'Blue Bottle Coffee', 5.75, 'debit', 'expense'],
      ['2026-08-05', 'Payment', 2005.75, 'credit', 'transfer'],
    ])
  })

  it('reads the Robinhood Gold card (ISO dates, Cardholder, Points) and skips pending rows', () => {
    const { preview, transactions, skipped } = parseStatementCSV(readStatement('robinhood-card.csv'), 'robinhood-card.csv')
    expect(preview.format).toBe('Robinhood credit card')
    expect(rows(transactions)).toEqual([
      ['2026-09-01', 'Local Diner', 25, 'debit', 'expense'],
      ['2026-09-02', 'Payment', 25, 'credit', 'transfer'],
      ['2026-09-04', 'Local Diner refund', 4, 'credit', 'refund'],
    ])
    expect(skipped.map(s => [s.line, s.reason])).toEqual([[4, 'Pending, not posted yet']])
  })

  it('skips charges that never went through, and points out statuses it does not know', () => {
    const csv = [
      'Date,Time,Cardholder,Amount,Points,Balance,Status,Type,Merchant,Description',
      ...['Posted', 'Declined', 'FAILED', 'Canceled', 'Cancelled', 'Rejected', 'Other', 'Reversed', ''].map((status, index) => `2026-09-0${index + 1},10:00:00,Jane Tester,${index + 1}.00,0,,${status},Purchase,Shop,Shop`),
    ].join('\n')
    const { transactions, skipped } = parseStatementCSV(csv, 'statuses.csv')
    expect(skipped.map(s => [s.line, s.reason])).toEqual([
      [3, 'Declined, never charged'],
      [4, 'Failed, never charged'],
      [5, 'Canceled, never charged'],
      [6, 'Cancelled, never charged'],
      [7, 'Rejected, never charged'],
    ])
    expect(transactions.map(t => [t.amount, t.unknownStatus])).toEqual([[1, undefined], [7, 'Other'], [8, undefined], [9, undefined]])
    expect(transactions.map(t => t.reversed)).toEqual([undefined, undefined, { cancelledOn: null }, undefined])
    // Where each one is in the file, so the preview can show it in its place.
    expect(skipped.map(s => s.position)).toEqual([1, 1, 1, 1, 1])
  })

  it('reads headerless Robinhood bank exports (YYYY-MM-DD, description, amount)', () => {
    const { preview, transactions, headers } = parseStatementCSV(readStatement('headerless-bank.csv'), 'headerless-bank.csv')
    expect(headers).toEqual(['Date', 'Description', 'Amount'])
    expect(preview.format).toBe('Bank export (Date, Description, Amount)')
    expect(preview.accountType).toBe('Bank account')
    expect(rows(transactions)).toEqual([
      ['2026-10-01', 'EXAMPLE CO DIRECT DEP', 3200, 'credit', 'income'],
      ['2026-10-02', 'ELECTRIC COMPANY', 90.5, 'debit', 'expense'],
      ['2026-10-03', 'ROBINHOOD MONEY PAYMENT', 500, 'debit', 'transfer'],
    ])
  })
})

describe('parseStatementCSV: file handling', () => {
  it('ignores a byte-order mark and Windows line endings', () => {
    const csv = '\uFEFFDate,Description,Amount\r\n01/02/2026,COFFEE,4.50\r\n01/03/2026,PAYMENT RECEIVED,-4.50\r\n'
    const { transactions } = parseStatementCSV(csv, 'bom.csv')
    expect(rows(transactions)).toEqual([
      ['2026-01-02', 'COFFEE', 4.5, 'debit', 'expense'],
      ['2026-01-03', 'PAYMENT RECEIVED', 4.5, 'credit', 'transfer'],
    ])
  })

  it('keeps escaped quotes and commas inside quoted fields', () => {
    const csv = 'Date,Description,Amount\n01/02/2026,"BOB\'S ""BEST"" PIZZA, INC",12.00\n'
    expect(parseStatementCSV(csv, 'q.csv').transactions[0].description).toBe('BOB\'S "BEST" PIZZA, INC')
  })

  it('reads amounts written with $, thousands separators and parentheses', () => {
    const csv = 'Date,Description,Amount,Running Bal.\n01/02/2026,RENT,"($1,200.50)",0\n01/03/2026,PAYROLL,"$2,000.00",0\n'
    expect(rows(parseStatementCSV(csv, 'p.csv').transactions)).toEqual([
      ['2026-01-02', 'RENT', 1200.5, 'debit', 'expense'],
      ['2026-01-03', 'PAYROLL', 2000, 'credit', 'income'],
    ])
  })

  it('reports each skipped row with its line number and reason', () => {
    const csv = [
      'Date,Description,Amount,Running Bal.',
      '01/02/2026,GOOD ROW,-1.00,0',
      ',NO DATE,-1.00,0',
      '2026/01/02,BAD DATE,-1.00,0',
      '01/04/2026,,-1.00,0',
      '01/05/2026,NO AMOUNT,,0',
      '01/06/2026,BAD AMOUNT,abc,0',
    ].join('\n')
    const { skipped, preview } = parseStatementCSV(csv, 's.csv')
    expect(skipped.map(s => [s.line, s.reason])).toEqual([
      [3, 'No date'],
      [4, 'Unrecognized date "2026/01/02"'],
      [5, 'No description'],
      [6, 'No amount'],
      [7, 'Unrecognized amount "abc"'],
    ])
    expect(preview).toMatchObject({ totalRows: 6, validRows: 1, skippedRows: 5 })
  })

  it('rejects empty files, unknown formats and files with no valid rows', () => {
    expect(() => parseStatementCSV('', 'empty.csv')).toThrow('does not contain any transaction rows')
    expect(() => parseStatementCSV('\n\n', 'blank.csv')).toThrow('does not contain any transaction rows')
    expect(() => parseStatementCSV('Foo,Bar\n1,2\n', 'unknown.csv')).toThrow('not recognized yet')
    expect(() => parseStatementCSV('Date,Description,Amount\n01/02/2026,ZERO,0\n', 'zero.csv')).toThrow('No valid transactions')
  })

  it('prefers the transaction date over the posting date', () => {
    const { transactions } = parseStatementCSV(readStatement('bilt.csv'), 'bilt.csv')
    expect(transactions[0].date).toBe('2026-08-01')
  })

  it('analyzeCreditCardCSV returns the same preview', () => {
    const csv = readStatement('chase-card.csv')
    expect(analyzeCreditCardCSV(csv, 'chase-card.csv')).toEqual(parseStatementCSV(csv, 'chase-card.csv').preview)
  })
})

describe('holderNamesFromText', () => {
  it('finds account holder names in ACH details', () => {
    expect(holderNamesFromText([
      'EXAMPLE CO DES:PAYROLL ID:1 INDN:TESTER,JANE CO ID:2 PPD',
      'BANK DES:PAYMENT ID:3 INDN:TESTER JANE CO ID:4 WEB',
      'EXAMPLE CO DES:PAYROLL ID:5 INDN:TESTER,JANE CO ID:6 PPD',
      'COFFEE SHOP',
    ])).toEqual(['TESTER,JANE', 'TESTER JANE'])
  })

  it('returns nothing when no row names a holder', () => {
    expect(holderNamesFromText(['COFFEE', 'RENT'])).toEqual([])
  })
})

describe('bankCategoryNames', () => {
  it('splits Amex "Main-Sub" labels into readable names, most specific first', () => {
    expect(bankCategoryNames('Merchandise & Supplies-Groceries')).toEqual({
      label: 'Merchandise & Supplies › Groceries',
      candidates: ['Merchandise & Supplies-Groceries', 'Groceries', 'Merchandise & Supplies'],
    })
  })

  it('collapses repeated halves like "Restaurant-Restaurant"', () => {
    expect(bankCategoryNames('Restaurant-Restaurant')).toEqual({ label: 'Restaurant', candidates: ['Restaurant-Restaurant', 'Restaurant'] })
  })

  it('keeps plain labels and labels with a dash at either end as they are', () => {
    expect(bankCategoryNames(' Food & Drink ')).toEqual({ label: 'Food & Drink', candidates: ['Food & Drink'] })
    expect(bankCategoryNames('-Gas')).toEqual({ label: '-Gas', candidates: ['-Gas'] })
    expect(bankCategoryNames('Gas-')).toEqual({ label: 'Gas-', candidates: ['Gas-'] })
    expect(bankCategoryNames('   ')).toEqual({ label: '', candidates: [] })
  })
})
