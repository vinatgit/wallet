import type { StatementPreview } from './statement-import'

export type MatchableAccount = { id: number; nickname: string; institution: string; accountType: string }

// Other ways a bank's name is commonly written.
const BANK_NAMES: Record<string, RegExp> = {
  'American Express': /\b(american express|amex)\b/i,
  'Bank of America': /\b(bank of america|bofa)\b/i,
  Bilt: /\bbilt\b/i,
  Chase: /\bchase\b/i,
  Citi: /\bciti(bank)?\b/i,
  Robinhood: /\brobinhood\b/i,
  'Wells Fargo': /\bwells fargo\b/i,
}

/**
 * The accounts a statement could belong to, going by its bank and whether it's a card or a bank
 * account. Only a suggestion: a file's columns say which bank made it, not which of your accounts
 * it is, so the account is always yours to choose. Empty when the bank isn't known.
 */
export function likelyAccounts<T extends MatchableAccount>(statement: Pick<StatementPreview, 'institution' | 'accountType'>, accounts: T[]): T[] {
  const bank = BANK_NAMES[statement.institution]
  if (!bank) return []
  const isCard = statement.accountType === 'Credit card'
  return accounts.filter(account => (account.accountType === 'credit-card') === isCard && (bank.test(account.institution) || bank.test(account.nickname)))
}
