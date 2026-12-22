import { describe, expect, it } from 'vitest'
import { likelyAccounts } from '@/lib/account-match'
import { parseStatementCSV } from '@/lib/statement-import'
import { readStatement } from '../helpers/fixtures'

const accounts = [
  { id: 1, nickname: 'Everyday', institution: 'JPMorgan Chase', accountType: 'checking' },
  { id: 2, nickname: 'Freedom', institution: 'Chase', accountType: 'credit-card' },
  { id: 3, nickname: 'Gold', institution: 'Amex', accountType: 'credit-card' },
  { id: 4, nickname: 'Blue Cash', institution: 'American Express', accountType: 'credit-card' },
  { id: 5, nickname: 'Costco', institution: 'Citibank', accountType: 'credit-card' },
  { id: 6, nickname: 'Green card', institution: 'Citizens Bank', accountType: 'credit-card' },
]
const likely = (file: string) => likelyAccounts(parseStatementCSV(readStatement(file), file).preview, accounts).map(account => account.id)

describe('likelyAccounts', () => {
  it('goes by the bank and by card or bank account', () => {
    expect(likely('chase-card.csv')).toEqual([2])
    expect(likely('chase-checking.csv')).toEqual([1])
  })

  it('offers every account that fits, however the bank is written', () => {
    expect(likely('amex.csv')).toEqual([3, 4])
    expect(likely('citi.csv')).toEqual([5])
  })

  it('suggests nothing when the bank is unknown or you have no account there', () => {
    expect(likely('amex-plain.csv')).toEqual([])
    expect(likely('headerless-bank.csv')).toEqual([])
    expect(likely('wells-fargo.csv')).toEqual([])
    const plain = parseStatementCSV('Date,Description,Debit,Credit\n01/02/2026,SHOP,5.00,\n', 'other.csv').preview
    expect(likelyAccounts(plain, accounts)).toEqual([])
  })
})
