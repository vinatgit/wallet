import crypto from 'node:crypto'
import { promisify } from 'node:util'
import { count, eq, sql } from 'drizzle-orm'
import { admins, type Database } from '@/db'
import { DEFAULT_CURRENCY, isCurrency } from './money'

// Passwords, sessions and the one account Wallet has.
//
// Passwords are stored as PBKDF2-SHA256 with a random salt, in the same format Payload used, so an
// account created before Payload was removed signs in with the same password:
//   new:    "pbkdf2-sha256-v1:<hex>"  600,000 iterations, 32-byte key
//   legacy: "<hex>"                   25,000 iterations, 512-byte key
//
// A session is a signed cookie (no session table): "<account id>.<expiry ms>.<signature>". The
// signature covers the account's password salt, so changing the password signs out everywhere.

const pbkdf2 = promisify(crypto.pbkdf2)
const PREFIX = 'pbkdf2-sha256-v1:'
const ITERATIONS = 600_000
const KEY_LENGTH = 32
const LEGACY_ITERATIONS = 25_000
const LEGACY_KEY_LENGTH = 512

export const SESSION_COOKIE = 'wallet-session'
/** How long a sign-in lasts. */
export const SESSION_DAYS = 30
export const MIN_PASSWORD_LENGTH = 8

/** After this many wrong passwords in a row, the account is locked for LOCK_MINUTES. */
const MAX_ATTEMPTS = 5
const LOCK_MINUTES = 10

export type Account = { id: number; name: string; email: string; currency: string }

export async function hashPassword(password: string): Promise<{ hash: string; salt: string }> {
  const salt = crypto.randomBytes(32).toString('hex')
  const key = await pbkdf2(password, salt, ITERATIONS, KEY_LENGTH, 'sha256')
  return { hash: `${PREFIX}${key.toString('hex')}`, salt }
}

export async function verifyPassword(password: string, stored: { hash: string | null; salt: string | null }): Promise<boolean> {
  if (!stored.hash || !stored.salt) return false
  const legacy = !stored.hash.startsWith(PREFIX)
  const expected = Buffer.from(legacy ? stored.hash : stored.hash.slice(PREFIX.length), 'hex')
  const actual = await pbkdf2(password, stored.salt, legacy ? LEGACY_ITERATIONS : ITERATIONS, legacy ? LEGACY_KEY_LENGTH : KEY_LENGTH, 'sha256')
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase()

export function checkPassword(password: string) {
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`Use at least ${MIN_PASSWORD_LENGTH} characters for your password.`)
}

export async function accountCount(db: Database) {
  return (await db.select({ n: count() }).from(admins))[0].n
}

const toAccount = (row: typeof admins.$inferSelect): Account => ({ id: row.id, name: row.name?.trim() ?? '', email: row.email, currency: row.currency })

/** Creates the first account. There is only ever one, so this refuses once it exists. */
export async function createAccount(db: Database, input: { name: string; email: string; password: string; currency?: string }): Promise<Account> {
  const name = input.name.trim()
  const currency = input.currency ?? DEFAULT_CURRENCY
  const email = normalizeEmail(input.email)
  if (!name) throw new Error('Please enter your name.')
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.')
  if (!isCurrency(currency)) throw new Error('Choose your home currency.')
  checkPassword(input.password)
  const { hash, salt } = await hashPassword(input.password)
  return db.transaction(async tx => {
    if ((await tx.select({ n: count() }).from(admins))[0].n > 0) throw new Error('This Wallet already has an account. Sign in instead.')
    const [row] = await tx.insert(admins).values({ name, email, hash, salt, currency, loginAttempts: 0 }).returning()
    return toAccount(row)
  })
}

/** Checks an email and password; returns the account, or throws with a message for the person. */
export async function signIn(db: Database, emailInput: string, password: string): Promise<Account> {
  const email = normalizeEmail(emailInput)
  const row = (await db.select().from(admins).where(sql`lower(${admins.email}) = ${email}`).limit(1))[0]
  const wrong = new Error('That email or password is incorrect.')
  if (!row) {
    // Spend the same time as a real check, so timing doesn't reveal which emails exist.
    await verifyPassword(password, { hash: `${PREFIX}00`, salt: 'x' })
    throw wrong
  }
  if (row.lockUntil && Date.parse(row.lockUntil) > Date.now()) {
    throw new Error(`Too many wrong passwords. Try again in ${Math.ceil((Date.parse(row.lockUntil) - Date.now()) / 60_000)} minutes.`)
  }
  if (!(await verifyPassword(password, row))) {
    const attempts = (row.lockUntil ? 0 : (row.loginAttempts ?? 0)) + 1
    const lock = attempts >= MAX_ATTEMPTS
    await db
      .update(admins)
      .set({ loginAttempts: lock ? 0 : attempts, lockUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null })
      .where(eq(admins.id, row.id))
    throw lock ? new Error(`Too many wrong passwords. Try again in ${LOCK_MINUTES} minutes.`) : wrong
  }
  const update: Partial<typeof admins.$inferInsert> = { loginAttempts: 0, lockUntil: null }
  // Accounts from older versions get the stronger hash the first time they sign in.
  if (!row.hash?.startsWith(PREFIX)) Object.assign(update, await hashPassword(password))
  const [saved] = await db.update(admins).set(update).where(eq(admins.id, row.id)).returning()
  return toAccount(saved)
}

/** The key that signs session cookies: WALLET_SECRET, or PAYLOAD_SECRET from earlier versions. */
function secret() {
  const value = process.env.WALLET_SECRET || process.env.PAYLOAD_SECRET
  if (!value) throw new Error('WALLET_SECRET is not set.')
  return value
}

const sign = (payload: string, salt: string) => crypto.createHmac('sha256', secret()).update(`${payload}.${salt}`).digest('base64url')

export async function sessionToken(db: Database, accountId: number, now = Date.now()) {
  const row = (await db.select({ salt: admins.salt }).from(admins).where(eq(admins.id, accountId)))[0]
  if (!row) throw new Error('Not Found')
  const payload = `${accountId}.${now + SESSION_DAYS * 86_400_000}`
  return `${payload}.${sign(payload, row.salt ?? '')}`
}

/** The account a session cookie belongs to, or null if it is missing, expired, forged or out of date. */
export async function accountForToken(db: Database, token: string | undefined, now = Date.now()): Promise<Account | null> {
  const match = token?.match(/^(\d+)\.(\d+)\.([\w-]+)$/)
  if (!match) return null
  const [, id, expires, signature] = match
  if (Number(expires) < now) return null
  const row = (await db.select().from(admins).where(eq(admins.id, Number(id))))[0]
  if (!row) return null
  const expected = Buffer.from(sign(`${id}.${expires}`, row.salt ?? ''))
  const given = Buffer.from(signature)
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null
  return toAccount(row)
}
