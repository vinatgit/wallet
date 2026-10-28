'use server'

import config from '@payload-config'
import { headers } from 'next/headers'
import { getPayload } from 'payload'
import { applyChoice, isSpendingKind, isValidChoice } from '@/lib/categorize'
import { bankCategoryNames, holderNamesFromText, parseStatementCSV } from '@/lib/statement-import'
import { learnFromHistory, suggestFromHistory } from '@/lib/learning'
import { isManual, relationId } from '@/lib/wallet-data'

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string }

const CATEGORY_COLORS = ['#314b5c', '#4e7980', '#d88d5b', '#8c76a3', '#c5a14d', '#6f8f5b', '#b5677a', '#5b7fa8', '#a9b2b5']

// Every action checks the session here first, then writes with overrideAccess so
// Payload doesn't re-run collection access rules (which need a request-bound user).
async function signedIn() {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  if (!user) throw new Error('Your session has expired. Sign in again at /admin.')
  return payload
}

async function run(action: () => Promise<ActionResult>): Promise<ActionResult> {
  try {
    return await action()
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Something went wrong.' }
  }
}

const text = (form: FormData, name: string) => String(form.get(name) ?? '').trim()
const money = (form: FormData, name: string) => {
  const value = text(form, name).replace(/[$,]/g, '')
  return value ? Number(value) : null
}
const requireDate = (value: string, label: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`${label} must be a valid date.`)
  return `${value}T12:00:00.000Z`
}

// ---------- Statement import ----------

export async function importStatement(form: FormData): Promise<ActionResult> {
  return run(async () => {
    const payload = await signedIn()
    const file = form.get('file')
    if (!(file instanceof File) || !file.size) throw new Error('Choose a CSV file to import.')
    if (file.size > 10 * 1024 * 1024) throw new Error('The CSV must be smaller than 10 MB.')

    const source = await file.text()
    // Your name (and names on accounts already imported) lets the parser spot Zelle transfers to yourself.
    const { user } = await payload.auth({ headers: await headers() })
    const history = await payload.find({ collection: 'transactions', depth: 0, pagination: false, overrideAccess: true })
    const holderNames = [typeof user?.name === 'string' ? user.name : '', ...holderNamesFromText(history.docs.map(doc => doc.description))].filter(Boolean)
    const { preview, transactions } = parseStatementCSV(source, file.name, { holderNames })

    // Resolve the account: an existing one, or a new one described in the form.
    let accountId = Number(text(form, 'accountId')) || null
    if (!accountId) {
      const nickname = text(form, 'accountNickname')
      const institution = text(form, 'accountInstitution')
      const accountType = text(form, 'accountType')
      if (!nickname || !institution) throw new Error('Give the new account a nickname and institution.')
      if (!['checking', 'savings', 'credit-card', 'cash', 'brokerage'].includes(accountType)) throw new Error('Choose an account type.')
      const account = await payload.create({
        overrideAccess: true,
        collection: 'financial-accounts',
        data: {
          nickname,
          institution,
          accountType: accountType as 'checking' | 'savings' | 'credit-card' | 'cash' | 'brokerage',
          lastFour: text(form, 'accountLastFour').slice(0, 4) || undefined,
          currency: 'USD',
          active: true,
        },
      })
      accountId = account.id
    }

    // Keep the original file in uploads/ for your records.
    const media = await payload.create({
        overrideAccess: true,
      collection: 'media',
      data: { alt: file.name },
      file: { data: Buffer.from(source, 'utf8'), mimetype: 'text/csv', name: file.name, size: Buffer.byteLength(source) },
    })

    const statement = await payload.create({
        overrideAccess: true,
      collection: 'statements',
      data: {
        displayName: file.name,
        account: accountId,
        file: media.id,
        periodStart: `${preview.periodStart}T12:00:00.000Z`,
        periodEnd: `${preview.periodEnd}T12:00:00.000Z`,
        status: 'review',
        importedCount: 0,
        skippedCount: preview.skippedRows,
      },
    })

    // Skip rows already imported for this account (e.g. overlapping statements).
    const existing = await payload.find({
      collection: 'transactions',
      where: { account: { equals: accountId } },
      select: { externalId: true },
      depth: 0,
      pagination: false,
      overrideAccess: true,
    })
    const seen = new Set(existing.docs.map(doc => doc.externalId).filter(Boolean))

    // Map the bank's category names onto your existing categories. Imports never create
    // categories; a bank category you don't have comes in as Uncategorized.
    const categories = await payload.find({ collection: 'expense-categories', depth: 0, pagination: false, overrideAccess: true })
    const categoryIds = new Map(categories.docs.map(doc => [doc.name.trim().toLowerCase(), doc.id]))

    // Reuse your past categorization: same merchant → same category (or Transfer / Income).
    const learned = learnFromHistory(history.docs.map(doc => ({
      description: doc.description,
      merchant: doc.merchant ?? '',
      kind: doc.kind,
      categoryId: relationId(doc.category),
      date: doc.date.slice(0, 10),
      manual: isManual(doc),
      bankCategory: doc.bankCategory ?? '',
    })))
    const knownCategoryIds = new Set(categories.docs.map(doc => doc.id))
    let learnedCount = 0

    const occurrences = new Map<string, number>()
    let imported = 0
    let duplicates = 0
    try {
      for (const row of transactions) {
        // Identical rows within one file are legitimate (two coffees, same day), so number them.
        const baseKey = `${accountId}|${row.date}|${row.direction}|${Math.round(row.amount * 100)}|${row.description.toLowerCase().replace(/\s+/g, ' ')}`
        const occurrence = (occurrences.get(baseKey) ?? 0) + 1
        occurrences.set(baseKey, occurrence)
        const externalId = `${baseKey}|${occurrence}`
        if (seen.has(externalId)) {
          duplicates += 1
          continue
        }

        let kind = row.kind
        let categoryId: number | null = null
        const suggestion = suggestFromHistory(row, learned)
        const suggested = suggestion ? applyChoice(row, suggestion.choice) : null
        if (suggested && (suggested.categoryId === null || knownCategoryIds.has(suggested.categoryId))) {
          kind = suggested.kind
          categoryId = suggested.categoryId
          learnedCount += 1
        } else if (row.category && isSpendingKind(row.kind)) {
          for (const name of bankCategoryNames(row.category).candidates) {
            categoryId = categoryIds.get(name.toLowerCase()) ?? null
            if (categoryId !== null) break
          }
        }

        await payload.create({
        overrideAccess: true,
          collection: 'transactions',
          data: {
            account: accountId,
            statement: statement.id,
            date: `${row.date}T12:00:00.000Z`,
            description: row.description,
            amount: row.amount,
            direction: row.direction,
            kind,
            category: categoryId,
            bankCategory: row.category || undefined,
            externalId,
          },
        })
        imported += 1
      }
    } catch (error) {
      await payload.update({
        overrideAccess: true, collection: 'statements', id: statement.id, data: { status: 'failed', importedCount: imported } })
      throw error
    }

    await payload.update({
        overrideAccess: true,
      collection: 'statements',
      id: statement.id,
      data: { status: 'imported', importedCount: imported, skippedCount: preview.skippedRows + duplicates },
    })

    const parts = [`Imported ${imported} transaction${imported === 1 ? '' : 's'}`]
    if (learnedCount) parts.push(`${learnedCount} categorized from your past choices`)
    if (duplicates) parts.push(`skipped ${duplicates} already imported`)
    return { ok: true, message: `${parts.join(', ')}.` }
  })
}

// ---------- Correcting an import ----------

/** Moves every transaction from one statement import to a different account. */
export async function moveStatement(statementId: number, accountId: number): Promise<ActionResult> {
  return run(async () => {
    const payload = await signedIn()
    const statement = await payload.findByID({ collection: 'statements', id: statementId, depth: 0, overrideAccess: true })
    if (relationId(statement.account) === accountId) return { ok: true }
    const target = await payload.findByID({ collection: 'financial-accounts', id: accountId, depth: 0, overrideAccess: true })

    const rows = await payload.find({
      collection: 'transactions',
      where: { statement: { equals: statementId } },
      depth: 0,
      pagination: false,
      overrideAccess: true,
    })
    const existing = await payload.find({
      collection: 'transactions',
      where: { account: { equals: accountId } },
      select: { externalId: true },
      depth: 0,
      pagination: false,
      overrideAccess: true,
    })
    const taken = new Set(existing.docs.map(doc => doc.externalId).filter(Boolean))

    let moved = 0
    let merged = 0
    for (const row of rows.docs) {
      // The duplicate-detection key starts with the account id, so it moves with the row.
      const externalId = row.externalId ? `${accountId}|${row.externalId.split('|').slice(1).join('|')}` : null
      if (externalId && taken.has(externalId)) {
        // Already in the target account (e.g. imported there separately): keep that copy only.
        await payload.delete({ collection: 'transactions', id: row.id, overrideAccess: true })
        merged += 1
        continue
      }
      await payload.update({ overrideAccess: true, collection: 'transactions', id: row.id, data: { account: accountId, externalId } })
      if (externalId) taken.add(externalId)
      moved += 1
    }
    await payload.update({ overrideAccess: true, collection: 'statements', id: statementId, data: { account: accountId } })

    const parts = [`Moved ${moved} transaction${moved === 1 ? '' : 's'} to ${target.nickname}`]
    if (merged) parts.push(`${merged} already there ${merged === 1 ? 'was' : 'were'} merged`)
    return { ok: true, message: `${parts.join('; ')}.` }
  })
}

/** Deletes a statement import: its transactions, the statement record and the saved CSV file. */
export async function undoStatement(statementId: number): Promise<ActionResult> {
  return run(async () => {
    const payload = await signedIn()
    const statement = await payload.findByID({ collection: 'statements', id: statementId, depth: 0, overrideAccess: true })
    const rows = await payload.find({
      collection: 'transactions',
      where: { statement: { equals: statementId } },
      depth: 0,
      pagination: false,
      overrideAccess: true,
    })
    for (const row of rows.docs) await payload.delete({ collection: 'transactions', id: row.id, overrideAccess: true })
    await payload.delete({ collection: 'statements', id: statementId, overrideAccess: true })
    const fileId = relationId(statement.file)
    if (fileId !== null) {
      try {
        await payload.delete({ collection: 'media', id: fileId, overrideAccess: true })
      } catch {
        // The file may already be gone; the import itself has been removed.
      }
    }
    return { ok: true, message: `Removed ${statement.displayName} and its ${rows.docs.length} transaction${rows.docs.length === 1 ? '' : 's'}.` }
  })
}

// ---------- Transactions and categories ----------

export async function categorizeTransactions(transactionIds: number[], choice: string): Promise<ActionResult> {
  return run(async () => {
    const payload = await signedIn()
    if (!isValidChoice(choice)) throw new Error('Unknown category.')
    const ids = transactionIds.filter(id => Number.isInteger(id))
    if (!ids.length) return { ok: true }
    const rows = await payload.find({
      collection: 'transactions',
      where: { id: { in: ids } },
      depth: 0,
      pagination: false,
      overrideAccess: true,
    })
    // Each row is updated on its own because the resulting type depends on its direction.
    for (const row of rows.docs) {
      const next = applyChoice({ kind: row.kind, direction: row.direction }, choice)
      await payload.update({
        overrideAccess: true,
        collection: 'transactions',
        id: row.id,
        data: { kind: next.kind, category: next.categoryId },
      })
    }
    return ids.length > 1 ? { ok: true, message: `Updated ${rows.docs.length} transactions.` } : { ok: true }
  })
}

export async function createCategory(name: string): Promise<ActionResult> {
  return run(async () => {
    const payload = await signedIn()
    const trimmed = name.trim()
    if (!trimmed) throw new Error('Enter a category name.')
    const existing = await payload.find({ collection: 'expense-categories', depth: 0, pagination: false, overrideAccess: true })
    if (existing.docs.some(doc => doc.name.toLowerCase() === trimmed.toLowerCase())) throw new Error('That category already exists.')
    await payload.create({
        overrideAccess: true,
      collection: 'expense-categories',
      data: { name: trimmed, color: CATEGORY_COLORS[existing.docs.length % CATEGORY_COLORS.length], active: true },
    })
    return { ok: true }
  })
}

/** Deletes a category. Its transactions are kept and become Uncategorized. */
export async function deleteCategory(categoryId: number): Promise<ActionResult> {
  return run(async () => {
    const payload = await signedIn()
    const category = await payload.findByID({ collection: 'expense-categories', id: categoryId, depth: 0, overrideAccess: true })
    const rows = await payload.find({
      collection: 'transactions',
      where: { category: { equals: categoryId } },
      depth: 0,
      pagination: false,
      overrideAccess: true,
    })
    for (const row of rows.docs) {
      await payload.update({ overrideAccess: true, collection: 'transactions', id: row.id, data: { category: null } })
    }
    await payload.delete({ collection: 'expense-categories', id: categoryId, overrideAccess: true })
    const count = rows.docs.length
    return { ok: true, message: `Deleted ${category.name}${count ? `; ${count} transaction${count === 1 ? ' is' : 's are'} now uncategorized` : ''}.` }
  })
}

export async function renameCategory(categoryId: number, name: string): Promise<ActionResult> {
  return run(async () => {
    const payload = await signedIn()
    const trimmed = name.trim()
    if (!trimmed) throw new Error('Category names cannot be empty.')
    await payload.update({
        overrideAccess: true, collection: 'expense-categories', id: categoryId, data: { name: trimmed } })
    return { ok: true }
  })
}

// ---------- Net worth: holdings and their yearly values ----------

const ASSET_TYPES = ['checking', 'savings', 'cash', 'brokerage', 'retirement', 'crypto', 'property', 'vehicle', 'other'] as const
const LIABILITY_TYPES = ['credit-card', 'mortgage', 'auto-loan', 'student-loan', 'personal-loan', 'other'] as const
type HoldingTypeValue = (typeof ASSET_TYPES)[number] | (typeof LIABILITY_TYPES)[number]

export type HoldingInput = {
  name: string
  side: 'asset' | 'liability'
  holdingType: string
  institution?: string
  closed?: boolean
}

/** Where a value is recorded: an existing holding, or an imported account that has no holding yet. */
export type HoldingRef = { holdingId: number } | { accountId: number }

function checkHolding(input: HoldingInput) {
  const name = input.name.trim()
  if (!name) throw new Error('Enter a name.')
  if (input.side !== 'asset' && input.side !== 'liability') throw new Error('Choose asset or liability.')
  const allowed: readonly string[] = input.side === 'asset' ? ASSET_TYPES : LIABILITY_TYPES
  if (!allowed.includes(input.holdingType)) throw new Error('Choose a type.')
  return {
    name,
    side: input.side,
    holdingType: input.holdingType as HoldingTypeValue,
    institution: input.institution?.trim() || undefined,
    closed: Boolean(input.closed),
  }
}

type PayloadClient = Awaited<ReturnType<typeof signedIn>>

/** Imported bank and card accounts get a holding the first time a value is entered for them. */
async function resolveHolding(payload: PayloadClient, ref: HoldingRef): Promise<number> {
  if ('holdingId' in ref) return ref.holdingId
  const existing = await payload.find({ collection: 'holdings', where: { account: { equals: ref.accountId } }, limit: 1, depth: 0, overrideAccess: true })
  if (existing.docs[0]) return existing.docs[0].id
  const account = await payload.findByID({ collection: 'financial-accounts', id: ref.accountId, depth: 0, overrideAccess: true })
  const holding = await payload.create({
    overrideAccess: true,
    collection: 'holdings',
    data: {
      name: account.nickname,
      side: account.accountType === 'credit-card' ? 'liability' : 'asset',
      holdingType: account.accountType,
      institution: account.institution,
      account: account.id,
      closed: account.active === false,
    },
  })
  return holding.id
}

/** Closing an imported account also closes its net-worth holding, and the reverse, so every view agrees. */
async function syncClosed(payload: PayloadClient, link: { accountId?: number | null; holdingId?: number }, closed: boolean) {
  if (link.accountId) await payload.update({ overrideAccess: true, collection: 'financial-accounts', id: link.accountId, data: { active: !closed } })
  const linked = link.accountId
    ? (await payload.find({ collection: 'holdings', where: { account: { equals: link.accountId } }, depth: 0, pagination: false, overrideAccess: true })).docs
    : []
  for (const holding of linked) {
    if (holding.id !== link.holdingId && Boolean(holding.closed) !== closed) await payload.update({ overrideAccess: true, collection: 'holdings', id: holding.id, data: { closed } })
  }
}

/** Closes or reopens an imported bank or card account. */
export async function setAccountClosed(accountId: number, closed: boolean): Promise<ActionResult> {
  return run(async () => {
    const payload = await signedIn()
    const account = await payload.findByID({ collection: 'financial-accounts', id: accountId, depth: 0, overrideAccess: true })
    await syncClosed(payload, { accountId }, closed)
    return { ok: true, message: `${closed ? 'Closed' : 'Reopened'} ${account.nickname}.` }
  })
}

const yearEndOrToday = (year: number) => {
  const today = new Date().toISOString().slice(0, 10)
  return `${year < Number(today.slice(0, 4)) ? `${year}-12-31` : today}T12:00:00.000Z`
}

async function writeValue(payload: PayloadClient, holdingId: number, year: number, value: number | null) {
  const existing = await payload.find({
    collection: 'holding-balances',
    where: { and: [{ holding: { equals: holdingId } }, { year: { equals: year } }] },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  const current = existing.docs[0]
  if (value === null) {
    if (current) await payload.delete({ collection: 'holding-balances', id: current.id, overrideAccess: true })
    return
  }
  const data = { value, asOf: yearEndOrToday(year) }
  if (current) await payload.update({ overrideAccess: true, collection: 'holding-balances', id: current.id, data })
  else await payload.create({ overrideAccess: true, collection: 'holding-balances', data: { ...data, holding: holdingId, year } })
}

/** Sets (or, with null, clears) a holding's value for a year: the year-end value, or today's for the current year. */
export async function saveHoldingValue(ref: HoldingRef, year: number, value: number | null): Promise<ActionResult> {
  return run(async () => {
    const payload = await signedIn()
    if (!Number.isInteger(year) || year < 1900 || year > new Date().getFullYear()) throw new Error('Choose a valid year.')
    if (value !== null && (!Number.isFinite(value) || value < 0)) throw new Error('Enter a value of zero or more.')
    const holdingId = await resolveHolding(payload, ref)
    await writeValue(payload, holdingId, year, value === null ? null : Math.round(value * 100) / 100)
    return { ok: true }
  })
}

export async function createHolding(input: HoldingInput, value: number | null, year = new Date().getFullYear()): Promise<ActionResult> {
  return run(async () => {
    const payload = await signedIn()
    if (!Number.isInteger(year) || year < 1900 || year > new Date().getFullYear()) throw new Error('Choose a valid year.')
    if (value !== null && (!Number.isFinite(value) || value < 0)) throw new Error('Enter a value of zero or more.')
    const holding = await payload.create({ overrideAccess: true, collection: 'holdings', data: checkHolding(input) })
    if (value !== null) await writeValue(payload, holding.id, year, Math.round(value * 100) / 100)
    return { ok: true, message: `Added ${holding.name}.` }
  })
}

export async function updateHolding(id: number, input: HoldingInput): Promise<ActionResult> {
  return run(async () => {
    const payload = await signedIn()
    const holding = await payload.update({ overrideAccess: true, collection: 'holdings', id, data: checkHolding(input) })
    const accountId = typeof holding.account === 'object' && holding.account ? holding.account.id : holding.account
    if (accountId) await syncClosed(payload, { accountId, holdingId: id }, Boolean(input.closed))
    return { ok: true }
  })
}

/** Deletes a holding and all its yearly values. */
export async function deleteHolding(id: number): Promise<ActionResult> {
  return run(async () => {
    const payload = await signedIn()
    const holding = await payload.findByID({ collection: 'holdings', id, depth: 0, overrideAccess: true })
    const balances = await payload.find({ collection: 'holding-balances', where: { holding: { equals: id } }, depth: 0, pagination: false, overrideAccess: true })
    for (const balance of balances.docs) await payload.delete({ collection: 'holding-balances', id: balance.id, overrideAccess: true })
    await payload.delete({ collection: 'holdings', id, overrideAccess: true })
    return { ok: true, message: `Deleted ${holding.name}.` }
  })
}

// ---------- Tax returns ----------

export type TaxReturnInput = {
  year: number
  wages: number | null
  interestIncome: number | null
  capitalGains: number | null
  taxPaid: number | null
  otherIncome: Array<{ label: string; amount: number }>
  notes: string
}

/** Saves one year's tax return figures, replacing whatever was saved for that year. */
export async function saveTaxReturn(input: TaxReturnInput): Promise<ActionResult> {
  return run(async () => {
    const payload = await signedIn()
    const { year } = input
    if (!Number.isInteger(year) || year < 1900 || year > new Date().getFullYear()) throw new Error('Choose a valid tax year.')
    const amount = (value: number | null, label: string, allowNegative = false) => {
      if (value === null) return null
      if (!Number.isFinite(value) || (!allowNegative && value < 0)) throw new Error(`Enter a valid amount for ${label}.`)
      return Math.round(value * 100) / 100
    }
    const otherIncome = input.otherIncome
      .filter(item => item.label.trim() || item.amount)
      .map(item => {
        if (!item.label.trim()) throw new Error('Name each other income line.')
        return { label: item.label.trim(), amount: amount(item.amount, item.label.trim(), true) ?? 0 }
      })
    const data = {
      year,
      wages: amount(input.wages, 'W-2 wages'),
      interestIncome: amount(input.interestIncome, 'interest income'),
      capitalGains: amount(input.capitalGains, 'capital gains', true),
      taxPaid: amount(input.taxPaid, 'tax paid'),
      otherIncome,
      notes: input.notes.trim() || null,
    }
    const existing = await payload.find({ collection: 'tax-returns', where: { year: { equals: year } }, limit: 1, depth: 0, overrideAccess: true })
    if (existing.docs[0]) await payload.update({ overrideAccess: true, collection: 'tax-returns', id: existing.docs[0].id, data })
    else await payload.create({ overrideAccess: true, collection: 'tax-returns', data })
    return { ok: true, message: `Saved your ${year} tax return.` }
  })
}

export async function deleteTaxReturn(id: number): Promise<ActionResult> {
  return run(async () => {
    const payload = await signedIn()
    const doc = await payload.findByID({ collection: 'tax-returns', id, depth: 0, overrideAccess: true })
    await payload.delete({ collection: 'tax-returns', id, overrideAccess: true })
    return { ok: true, message: `Deleted your ${doc.year} tax return.` }
  })
}
