import crypto from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { startPayload, type TestPayload } from '../helpers/payload'

// Accounts, passwords and session cookies, on a fresh migrated database.

let app: TestPayload
let db: typeof import('@/db')
let auth: typeof import('@/lib/auth')

beforeAll(async () => {
  app = await startPayload()
  db = await import('@/db')
  auth = await import('@/lib/auth')
})

afterAll(async () => {
  await app?.close()
})

beforeEach(async () => {
  await db.getDb().delete(db.admins)
})

const jane = { name: ' Jane ', email: ' Jane@Example.com ', password: 'correct horse battery' }

describe('creating the account', () => {
  it('creates the one account, and refuses a second', async () => {
    expect(await auth.accountCount(db.getDb())).toBe(0)
    const account = await auth.createAccount(db.getDb(), jane)
    expect(account).toMatchObject({ name: 'Jane', email: 'jane@example.com' })
    expect(await auth.accountCount(db.getDb())).toBe(1)
    await expect(auth.createAccount(db.getDb(), { ...jane, email: 'other@example.com' })).rejects.toThrow('already has an account')
  })

  it('checks the input', async () => {
    await expect(auth.createAccount(db.getDb(), { ...jane, name: ' ' })).rejects.toThrow('Please enter your name.')
    await expect(auth.createAccount(db.getDb(), { ...jane, email: 'nope' })).rejects.toThrow('Enter a valid email address.')
    await expect(auth.createAccount(db.getDb(), { ...jane, password: 'short' })).rejects.toThrow('at least 8 characters')
    expect(await auth.accountCount(db.getDb())).toBe(0)
  })

  it('is readable by Payload, which still has its admin panel until it is removed', async () => {
    await auth.createAccount(db.getDb(), jane)
    const { user } = await app.payload.login({ collection: 'admins', data: { email: 'jane@example.com', password: jane.password } })
    expect(user).toMatchObject({ email: 'jane@example.com', name: 'Jane' })
  })
})

describe('signing in', () => {
  it('accepts the right password with any capitalization of the email', async () => {
    await auth.createAccount(db.getDb(), jane)
    expect(await auth.signIn(db.getDb(), 'JANE@example.com', jane.password)).toMatchObject({ email: 'jane@example.com' })
    await expect(auth.signIn(db.getDb(), 'jane@example.com', 'wrong password')).rejects.toThrow('That email or password is incorrect.')
    await expect(auth.signIn(db.getDb(), 'nobody@example.com', jane.password)).rejects.toThrow('That email or password is incorrect.')
  })

  it('signs in an account that Payload created, with the same password', async () => {
    await app.payload.create({ collection: 'admins', data: { email: 'old@example.com', password: 'payload password', name: 'Old' }, overrideAccess: true })
    expect(await auth.signIn(db.getDb(), 'old@example.com', 'payload password')).toMatchObject({ name: 'Old' })
  })

  it('upgrades the older, weaker hash format on the first sign-in', async () => {
    // Accounts created by earlier Payload versions: 25,000 iterations, 512-byte key, no prefix.
    const salt = crypto.randomBytes(32).toString('hex')
    const hash = crypto.pbkdf2Sync('old password', salt, 25_000, 512, 'sha256').toString('hex')
    const [row] = await db.getDb().insert(db.admins).values({ email: 'legacy@example.com', name: 'Legacy', hash, salt }).returning()
    expect(await auth.signIn(db.getDb(), 'legacy@example.com', 'old password')).toMatchObject({ id: row.id })
    const [after] = await db.getDb().select().from(db.admins).where(eq(db.admins.id, row.id))
    expect(after.hash).toMatch(/^pbkdf2-sha256-v1:[0-9a-f]{64}$/)
    expect(await auth.signIn(db.getDb(), 'legacy@example.com', 'old password')).toMatchObject({ id: row.id })
  })

  it('locks the account for 10 minutes after 5 wrong passwords in a row', async () => {
    await auth.createAccount(db.getDb(), jane)
    for (let i = 0; i < 4; i += 1) await expect(auth.signIn(db.getDb(), jane.email, 'nope')).rejects.toThrow('incorrect')
    await expect(auth.signIn(db.getDb(), jane.email, 'nope')).rejects.toThrow('Try again in 10 minutes.')
    await expect(auth.signIn(db.getDb(), jane.email, jane.password)).rejects.toThrow('Too many wrong passwords')
    await db.getDb().update(db.admins).set({ lockUntil: new Date(Date.now() - 1000).toISOString() })
    expect(await auth.signIn(db.getDb(), jane.email, jane.password)).toMatchObject({ name: 'Jane' })
  })
})

describe('session cookies', () => {
  it('identify the account until they expire', async () => {
    const account = await auth.createAccount(db.getDb(), jane)
    const token = await auth.sessionToken(db.getDb(), account.id)
    expect(await auth.accountForToken(db.getDb(), token)).toEqual(account)
    expect(await auth.accountForToken(db.getDb(), token, Date.now() + 31 * 86_400_000)).toBeNull()
  })

  it('refuse missing, malformed or altered tokens', async () => {
    const account = await auth.createAccount(db.getDb(), jane)
    const token = await auth.sessionToken(db.getDb(), account.id)
    const [id, expires, signature] = token.split('.')
    expect(await auth.accountForToken(db.getDb(), undefined)).toBeNull()
    expect(await auth.accountForToken(db.getDb(), 'garbage')).toBeNull()
    expect(await auth.accountForToken(db.getDb(), `${id}.${Number(expires) + 86_400_000}.${signature}`)).toBeNull()
    expect(await auth.accountForToken(db.getDb(), `${id}.${expires}.${signature.slice(1)}x`)).toBeNull()
  })

  it('stop working when the password changes', async () => {
    const account = await auth.createAccount(db.getDb(), jane)
    const token = await auth.sessionToken(db.getDb(), account.id)
    await db.getDb().update(db.admins).set(await auth.hashPassword('a new password')).where(eq(db.admins.id, account.id))
    expect(await auth.accountForToken(db.getDb(), token)).toBeNull()
  })
})
