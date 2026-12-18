// Copies the Wallet.app built by `pnpm desktop:build` into /Applications (macOS).
// Your data lives in a separate data folder, so replacing the app never touches it.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist-desktop')

if (process.platform !== 'darwin') {
  console.log(`On this system, run the app from ${dist} or copy it where you like.`)
  process.exit(0)
}

const built = fs
  .readdirSync(dist, { withFileTypes: true })
  .filter(entry => entry.isDirectory() && entry.name.startsWith('mac'))
  .map(entry => path.join(dist, entry.name, 'Wallet.app'))
  .find(app => fs.existsSync(app))
if (!built) {
  console.error('No Wallet.app found in dist-desktop. Run pnpm desktop:build first.')
  process.exit(1)
}

try {
  execFileSync('pgrep', ['-x', 'Wallet'], { stdio: 'ignore' })
  console.error('Wallet is running. Quit it, then run this again.')
  process.exit(1)
} catch {
  // Not running.
}

const target = '/Applications/Wallet.app'
fs.rmSync(target, { recursive: true, force: true })
// ditto keeps the app's signature and symlinks intact.
execFileSync('ditto', [built, target], { stdio: 'inherit' })
console.log(`Installed ${target}. Open it from Applications, Launchpad or Spotlight, and keep it in the Dock.`)
