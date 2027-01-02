import crypto from 'node:crypto'

// Encrypts what must not sit in the database as plain text: your Plaid keys and the access each
// connected bank gave. The key that locks them never touches the data folder. The desktop app
// keeps it in this computer's app folder, itself encrypted by the operating system (Keychain on a
// Mac, your Windows sign-in), and hands it to this server when asked (desktop/main.cjs). So a copy
// of wallet.db, in a backup or a synced folder, can't be used to reach your banks.
//
// WALLET_SECRETS_KEY (64 hex digits) replaces it for tests and development, outside the app.

type ParentPort = {
  postMessage: (message: unknown) => void
  on: (event: 'message', listener: (event: { data: unknown }) => void) => void
  off: (event: 'message', listener: (event: { data: unknown }) => void) => void
}

const PREFIX = 'v1'
const ASK_TIMEOUT_MS = 60_000

export class SecretsUnavailable extends Error {}

const cache = globalThis as unknown as { walletSecretsKey?: Buffer }

/** Asks the desktop app for the key. With `create`, it makes one if there is none yet. */
function askDesktop(create: boolean): Promise<Buffer> {
  const port = (process as unknown as { parentPort?: ParentPort }).parentPort
  if (!port) throw new SecretsUnavailable('Bank sync needs the Wallet desktop app, which keeps your keys safe on this computer.')
  const id = crypto.randomUUID()
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer)
      port.off('message', listener)
    }
    const timer = setTimeout(() => {
      done()
      reject(new SecretsUnavailable('This computer’s keychain didn’t answer. Try again, and allow Wallet if it asks.'))
    }, ASK_TIMEOUT_MS)
    const listener = ({ data }: { data: unknown }) => {
      const answer = data as { type?: string; id?: string; key?: string; error?: string }
      if (answer?.type !== 'secrets-key' || answer.id !== id) return
      done()
      if (answer.key) resolve(Buffer.from(answer.key, 'hex'))
      else reject(new SecretsUnavailable(answer.error ?? 'The saved key could not be read on this computer.'))
    }
    port.on('message', listener)
    port.postMessage({ type: 'secrets-key', id, create })
  })
}

async function secretsKey(create = false): Promise<Buffer> {
  const fromEnv = process.env.WALLET_SECRETS_KEY
  if (fromEnv) return Buffer.from(fromEnv, 'hex')
  cache.walletSecretsKey ??= await askDesktop(create)
  return cache.walletSecretsKey
}

export async function encryptSecret(text: string): Promise<string> {
  const key = await secretsKey(true)
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
  return [PREFIX, iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':')
}

/** Throws SecretsUnavailable when this computer doesn't have the key it was encrypted with. */
export async function decryptSecret(saved: string): Promise<string> {
  const key = await secretsKey()
  try {
    const [prefix, iv, tag, data] = saved.split(':')
    if (prefix !== PREFIX) throw new Error('Unknown format')
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'))
    decipher.setAuthTag(Buffer.from(tag, 'base64'))
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8')
  } catch {
    throw new SecretsUnavailable('These were saved on another computer, so this one can’t read them.')
  }
}
