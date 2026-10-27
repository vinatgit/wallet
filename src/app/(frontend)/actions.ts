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

// ---------- Liabilities ----------

const LIABILITY_TYPES = ['mortgage', 'auto-loan', 'student-loan', 'personal-loan', 'other'] as const

export async function saveLiability(form: FormData): Promise<ActionResult> {
  return run(async () => {
    const payload = await signedIn()
    const balance = money(form, 'balance')
    if (balance === null || Number.isNaN(balance) || balance < 0) throw new Error('Enter the remaining balance.')
    const snapshotDate = requireDate(text(form, 'asOf'), 'Balance date')
    const interestRate = money(form, 'rate')
    const monthlyPayment = money(form, 'payment')

    let liabilityId = Number(text(form, 'liabilityId')) || null
    if (liabilityId) {
      await payload.update({
        overrideAccess: true,
        collection: 'liability-accounts',
        id: liabilityId,
        data: {
          ...(interestRate !== null && !Number.isNaN(interestRate) ? { interestRate } : {}),
          ...(monthlyPayment !== null && !Number.isNaN(monthlyPayment) ? { monthlyPayment } : {}),
          status: balance === 0 ? 'paid-off' : 'active',
        },
      })
    } else {
      const nickname = text(form, 'nickname')
      const lender = text(form, 'lender')
      const liabilityType = text(form, 'type') as (typeof LIABILITY_TYPES)[number]
      if (!nickname || !lender) throw new Error('Enter a nickname and lender.')
      if (!LIABILITY_TYPES.includes(liabilityType)) throw new Error('Choose a liability type.')
      const created = await payload.create({
        overrideAccess: true,
        collection: 'liability-accounts',
        data: {
          nickname,
          lender,
          liabilityType,
          interestRate: interestRate !== null && !Number.isNaN(interestRate) ? interestRate : undefined,
          monthlyPayment: monthlyPayment !== null && !Number.isNaN(monthlyPayment) ? monthlyPayment : undefined,
          status: balance === 0 ? 'paid-off' : 'active',
        },
      })
      liabilityId = created.id
    }

    await payload.create({
        overrideAccess: true,
      collection: 'liability-snapshots',
      data: { liability: liabilityId, snapshotDate, remainingPrincipal: balance },
    })
    return { ok: true }
  })
}

// ---------- Assets, income and gains ----------

export async function saveRecord(form: FormData): Promise<ActionResult> {
  return run(async () => {
    const payload = await signedIn()
    const kind = text(form, 'kind')
    const name = text(form, 'name')
    const type = text(form, 'type')
    const amount = money(form, 'amount')
    const date = requireDate(text(form, 'date'), 'Date')
    const notes = text(form, 'notes') || undefined
    if (!name) throw new Error('Enter a name or description.')
    if (amount === null || Number.isNaN(amount) || amount < 0) throw new Error('Enter an amount of zero or more.')

    if (kind === 'asset') {
      const assetTypes = ['cash', 'property', 'retirement', 'investment', 'vehicle', 'other'] as const
      if (!assetTypes.includes(type as (typeof assetTypes)[number])) throw new Error('Choose an asset type.')
      await payload.create({
        overrideAccess: true,
        collection: 'asset-snapshots',
        data: { name, assetType: type as (typeof assetTypes)[number], snapshotDate: date, value: amount, notes },
      })
    } else if (kind === 'income') {
      const recordTypes = ['employment-income', 'interest', 'dividend', 'tax-withholding', 'estimated-tax-payment', 'other-income'] as const
      if (!recordTypes.includes(type as (typeof recordTypes)[number])) throw new Error('Choose a record type.')
      const withheld = money(form, 'withheld')
      await payload.create({
        overrideAccess: true,
        collection: 'income-tax-records',
        data: {
          description: name,
          date,
          recordType: type as (typeof recordTypes)[number],
          amount,
          taxWithheld: withheld !== null && !Number.isNaN(withheld) ? withheld : undefined,
        },
      })
    } else if (kind === 'investment') {
      if (type !== 'short-term' && type !== 'long-term') throw new Error('Choose short-term or long-term.')
      const costBasis = money(form, 'costBasis')
      if (costBasis === null || Number.isNaN(costBasis) || costBasis < 0) throw new Error('Enter the cost basis.')
      const taxPaid = money(form, 'taxPaid')
      await payload.create({
        overrideAccess: true,
        collection: 'capital-gain-records',
        data: {
          assetName: name,
          saleDate: date,
          proceeds: amount,
          costBasis,
          gainType: type,
          taxPaid: taxPaid !== null && !Number.isNaN(taxPaid) ? taxPaid : undefined,
        },
      })
    } else {
      throw new Error('Unknown record type.')
    }
    return { ok: true }
  })
}
