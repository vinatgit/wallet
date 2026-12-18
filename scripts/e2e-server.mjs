// Starts the built Wallet server (pnpm build) on a new, empty database for the end-to-end tests,
// the way the desktop app and Docker run it: NODE_ENV=production, so migrations run on startup.
// Usage: node scripts/e2e-server.mjs  (PORT defaults to 3123)
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const standalone = path.join(root, '.next', 'standalone')
if (!fs.existsSync(path.join(standalone, 'server.js'))) {
  console.error('No standalone build found in .next/standalone. Run pnpm build first.')
  process.exit(1)
}
// The standalone server serves static files only from its own folder (as in the Dockerfile).
fs.cpSync(path.join(root, '.next', 'static'), path.join(standalone, '.next', 'static'), { recursive: true })

const port = process.env.PORT || '3123'
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-e2e-'))
const child = spawn(process.execPath, ['server.js'], {
  cwd: standalone,
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    // Listens on the network too, like the desktop app with phone access on, so a test can open
    // it at this computer's network address (tests/e2e/phone.spec.ts).
    HOSTNAME: '0.0.0.0',
    PORT: port,
    WALLET_PORT: port,
    WALLET_URL: `http://127.0.0.1:${port}`,
    DATABASE_URI: pathToFileURL(path.join(data, 'wallet.db')).href,
    WALLET_UPLOADS_DIR: path.join(data, 'uploads'),
    WALLET_SECRET: 'e2e-secret-not-for-real-use',
  },
})
const stop = () => child.kill()
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
child.on('exit', code => {
  fs.rmSync(data, { recursive: true, force: true })
  process.exit(code ?? 0)
})
