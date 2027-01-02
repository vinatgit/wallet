import type { PlaidAccount, PlaidTransaction } from './plaid'
import { classify, type ParsedTransaction } from './statement-import'
import type { AccountData } from './wallet-data'

// Turns what Plaid sends into the same rows a statement import makes, so both get their type and
// category the same way (src/lib/learning.ts).

/** A statement row, plus the day it posted. */
export type PlaidRow = Pick<ParsedTransaction, 'date' | 'description' | 'amount' | 'direction' | 'kind' | 'category'> & { posted: string }

/** Wallet's type for a Plaid account, or null for ones without everyday transactions (loans, investments). */
export function accountTypeOf({ type, subtype }: Pick<PlaidAccount, 'type' | 'subtype'>): AccountData['accountType'] | null {
  if (type === 'credit') return 'credit-card'
  if (type !== 'depository') return null
  return subtype === 'savings' || subtype === 'money market' || subtype === 'cd' || subtype === 'hsa' ? 'savings' : 'checking'
}

const words = (code: string) => {
  const text = code.toLowerCase().replaceAll('_', ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** "FOOD_AND_DRINK" + "FOOD_AND_DRINK_GROCERIES" → "Food and drink-Groceries", the shape bank labels have (see bankCategoryNames). */
export function categoryLabel(category: PlaidTransaction['personal_finance_category']): string {
  if (!category || category.confidence_level === 'LOW' || category.confidence_level === 'UNKNOWN') return ''
  const { primary, detailed } = category
  return detailed.startsWith(`${primary}_`) ? `${words(primary)}-${words(detailed.slice(primary.length + 1))}` : words(primary)
}

// Plaid is specific about these. Its other transfers include paying someone by Venmo or Zelle,
// which is spending, so for the rest the bank's own words decide, as they do for statements.
const OWN_MONEY = /^(LOAN_PAYMENTS_CREDIT_CARD_PAYMENT|TRANSFER_(IN|OUT)_(SAVINGS|INVESTMENT_AND_RETIREMENT_FUNDS))$/

/** A posted transaction as a row, or null for one that moved no money. */
export function toPlaidRow(t: PlaidTransaction, accountType: AccountData['accountType'], isZelleToSelf: (description: string) => boolean): PlaidRow | null {
  const amount = Math.round(Math.abs(t.amount) * 100) / 100
  if (!amount) return null
  const direction = t.amount > 0 ? 'debit' : 'credit'
  const style = accountType === 'credit-card' ? 'card' : 'bank'
  // The bank's own wording, as in its statements, so your merchants and category rules carry over.
  const description = t.original_description?.trim() || t.name
  const pfc = t.personal_finance_category
  const row = classify({ style, description, searchable: `${description} ${t.name}`.toLowerCase(), category: categoryLabel(pfc), direction, toSelf: isZelleToSelf(description) })
  const kind = pfc && OWN_MONEY.test(pfc.detailed) ? 'transfer' : row.kind === 'expense' && pfc?.primary === 'BANK_FEES' ? 'fee' : row.kind
  // Card statements list the day of the purchase, bank statements the day it posted.
  return { date: (style === 'card' && t.authorized_date) || t.date, posted: t.date, description, amount, direction, kind, category: row.category }
}
