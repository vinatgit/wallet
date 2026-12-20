// Gathers the built Next.js standalone server into build/desktop-server for the desktop app,
// and renders the app icon. Run after `pnpm build` (the desktop scripts in package.json do both).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const standalone = path.join(root, '.next', 'standalone')
const out = path.join(root, 'build', 'desktop-server')

if (!fs.existsSync(path.join(standalone, 'server.js'))) {
  console.error('No standalone build found in .next/standalone. Run pnpm build first.')
  process.exit(1)
}

/**
 * Copies the standalone server. pnpm links packages with symlinks, and the standalone build
 * points them at absolute paths in this checkout, so each link is rewritten as a relative one
 * inside the copy (keeping one copy of every package). A link that points outside the build
 * is replaced by a copy of its target.
 * On Windows every link is replaced by a copy, because the installer can't hold links. (The
 * Windows build installs packages without pnpm's links, so only Next's few aliases are left.)
 */
function copyServer(from, to) {
  const entry = fs.lstatSync(from)
  if (entry.isSymbolicLink()) {
    const target = fs.realpathSync(from)
    const inside = path.relative(standalone, target)
    if (process.platform !== 'win32' && !inside.startsWith('..') && !path.isAbsolute(inside)) {
      const type = fs.statSync(target).isDirectory() ? 'dir' : 'file'
      fs.symlinkSync(path.relative(path.dirname(to), path.join(out, inside)), to, type)
    } else {
      fs.cpSync(target, to, { recursive: true, dereference: true })
    }
  } else if (entry.isDirectory()) {
    fs.mkdirSync(to, { recursive: true })
    for (const name of fs.readdirSync(from)) copyServer(path.join(from, name), path.join(to, name))
  } else {
    fs.copyFileSync(from, to)
    fs.chmodSync(to, entry.mode)
  }
}

fs.rmSync(out, { recursive: true, force: true })
copyServer(standalone, out)
fs.cpSync(path.join(root, '.next', 'static'), path.join(out, '.next', 'static'), { recursive: true })
if (fs.existsSync(path.join(root, 'public'))) fs.cpSync(path.join(root, 'public'), path.join(out, 'public'), { recursive: true })

// The standalone copy can include files that belong to your local setup, not the app.
for (const name of ['.env', 'data', 'uploads', 'backups']) fs.rmSync(path.join(out, name), { recursive: true, force: true })

const icon = path.join(root, 'build', 'icon.png')
await sharp(path.join(root, 'desktop', 'icon.svg')).resize(1024, 1024).png().toFile(icon)

console.log(`Desktop server ready in ${path.relative(root, out)}; icon in ${path.relative(root, icon)}.`)
