import { choiceOf } from './categorize'
import type { TransactionData } from './wallet-data'

// Payment-processor prefixes that come before the real merchant name, e.g. "SQ *BLUE BOTTLE".
const PROCESSOR_PREFIX = /^(sq|tst|sp|pp|py|paypal|ckc|dd|gglpay|google|apple pay|ic|in|bt|pos|zel)\s*\*\s*/

// Words that describe the payment rather than the merchant.
const NOISE = new Set([
  'pos', 'debit', 'credit', 'card', 'purchase', 'recurring', 'ach', 'withdrawal', 'online', 'checkcard', 'chkcard',
  'visa', 'mc', 'mastercard', 'payment', 'pmt', 'web', 'id', 'ref', 'store', 'inc', 'llc', 'co', 'corp', 'the',
  'www', 'com', 'net', 'org', 'usa', 'us', 'ca', 'ny', 'tx', 'wa', 'fl', 'il', 'nj', 'ma', 'pa',
])

/**
 * Reduces a bank description to a stable merchant key:
 * "TRADER JOE'S #552 SEATTLE WA" and "TRADER JOES #118" both become "trader joe".
 */
export function merchantKey(description: string) {
  let text = description.toLowerCase().trim()
  if (/^(amzn|amazon)\b/.test(text) || text.includes('amazon.com')) return 'amazon'
  text = text.replace(PROCESSOR_PREFIX, '')
  text = text.replace(/['’]/g, '').replace(/\d+/g, ' ').replace(/[^a-z& ]+/g, ' ')
  const words = text
    .split(/\s+/)
    .filter(word => word.length > 1 && !NOISE.has(word))
    // "joe's", "joes" and "joe" should match.
    .map(word => (word.length > 3 ? word.replace(/s$/, '') : word))
  return words.slice(0, 2).join(' ')
}

export type SimilarMatch = { transaction: TransactionData; sameMerchant: boolean; sameAmount: boolean }

/** Rows that share a merchant and/or the exact amount with `source`, excluding ones already set to `choice`. */
export function findSimilar(source: TransactionData, all: TransactionData[], choice: string): SimilarMatch[] {
  const key = merchantKey(source.merchant || source.description)
  const cents = Math.round(source.amount * 100)
  return all
    .filter(t => t.id !== source.id && choiceOf(t) !== choice)
    .map(t => ({
      transaction: t,
      sameMerchant: key !== '' && merchantKey(t.merchant || t.description) === key,
      sameAmount: Math.round(t.amount * 100) === cents && t.direction === source.direction,
    }))
    .filter(match => match.sameMerchant || match.sameAmount)
    .sort((a, b) => {
      const score = (m: SimilarMatch) => (m.sameMerchant ? 2 : 0) + (m.sameAmount ? 1 : 0)
      return score(b) - score(a) || b.transaction.date.localeCompare(a.transaction.date)
    })
}
