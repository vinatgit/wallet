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
/** The significant words of a description: no processor prefixes, store numbers or location codes. */
function merchantWords(description: string) {
  let text = description.toLowerCase().trim()
  // Amex marks Apple Pay purchases "AplPay UBER EATS"; the prefix isn't part of the merchant.
  text = text.replace(/^aplpay\s+/, '')
  text = text.replace(PROCESSOR_PREFIX, '')
  text = text.replace(/['’]/g, '').replace(/\d+/g, ' ').replace(/[^a-z& ]+/g, ' ')
  return text.split(/\s+/).filter(word => word.length > 1 && !NOISE.has(word))
}

/**
 * Apps that pass your money on to someone else. The name says nothing about what you paid for
 * (every Venmo payment reads "VENMO PAYMENT"), so only the amount can tell two payments apart.
 * "PAYPAL *SPOTIFY" is not one of these: the prefix is dropped and Spotify is the merchant.
 */
const PLATFORMS: Record<string, string> = { venmo: 'Venmo', zelle: 'Zelle', paypal: 'PayPal', cashapp: 'Cash App', 'cash app': 'Cash App', upi: 'UPI', 'apple cash': 'Apple Cash' }

/** The payment app a description is for ("venmo", "cash app", …), or null for an ordinary merchant. */
export function platformOf(description: string): string | null {
  const words = merchantWords(description)
  const name = [words.slice(0, 2).join(' '), words[0]].find(candidate => candidate !== undefined && candidate in PLATFORMS)
  return name === undefined ? null : name === 'cashapp' ? 'cash app' : name
}

/** A readable merchant name for display: "COSTCO WHSE #0001 SEATTLE WA" → "Costco Whse". */
export function merchantLabel(description: string) {
  const lower = description.toLowerCase()
  if (/^(aplpay\s+)?(amzn|amazon|amz\*?)\b|^(aplpay\s+)?amz\*/.test(lower) || lower.includes('amazon.com')) return 'Amazon'
  const platform = platformOf(description)
  if (platform) return PLATFORMS[platform]
  const words = merchantWords(description).slice(0, 2)
  return words.length ? words.map(word => word[0].toUpperCase() + word.slice(1)).join(' ') : description.trim()
}

export function merchantKey(description: string) {
  const lower = description.toLowerCase().trim()
  if (/^(aplpay\s+)?(amzn|amazon|amz\*?)\b|^(aplpay\s+)?amz\*/.test(lower) || lower.includes('amazon.com')) return 'amazon'
  const platform = platformOf(description)
  if (platform) return platform
  const words = merchantWords(description)
    // "joe's", "joes" and "joe" should match.
    .map(word => (word.length > 3 ? word.replace(/s$/, '') : word))
  return words.slice(0, 2).join(' ')
}

export type SimilarMatch = {
  transaction: TransactionData
  sameMerchant: boolean
  sameAmount: boolean
  /** Whether the row starts ticked: the same merchant, and for a payment app the same amount too. */
  likely: boolean
}

/** Rows that share a merchant and/or the exact amount with `source`, excluding ones already set to `choice`. */
export function findSimilar(source: TransactionData, all: TransactionData[], choice: string): SimilarMatch[] {
  const key = merchantKey(source.merchant || source.description)
  const cents = Math.round(source.amount * 100)
  // Two Venmo payments are only alike when the amount matches too.
  const platform = platformOf(source.merchant || source.description) !== null
  return all
    .filter(t => t.id !== source.id && choiceOf(t) !== choice)
    .map(t => {
      const sameMerchant = key !== '' && merchantKey(t.merchant || t.description) === key
      const sameAmount = Math.round(t.amount * 100) === cents && t.direction === source.direction
      return { transaction: t, sameMerchant, sameAmount, likely: sameMerchant && (!platform || sameAmount) }
    })
    .filter(match => match.sameMerchant || match.sameAmount)
    .sort((a, b) => {
      const score = (m: SimilarMatch) => (m.sameMerchant ? 2 : 0) + (m.sameAmount ? 1 : 0)
      return score(b) - score(a) || b.transaction.date.localeCompare(a.transaction.date)
    })
}
