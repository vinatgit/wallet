import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// scripts/desktop-after-pack.cjs: electron-builder's hook that copies the gathered server into the app.
const require = createRequire(import.meta.url)
const afterPack = require('../../scripts/desktop-after-pack.cjs').default as (context: object) => Promise<void>

let root: string
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-after-pack-'))
  const server = path.join(root, 'build', 'desktop-server')
  fs.mkdirSync(path.join(server, 'node_modules', '.pnpm', 'pkg@1', 'node_modules', 'pkg'), { recursive: true })
  fs.writeFileSync(path.join(server, 'server.js'), 'server')
  fs.writeFileSync(path.join(server, 'node_modules', '.pnpm', 'pkg@1', 'node_modules', 'pkg', 'index.js'), 'pkg')
  // pnpm links packages with relative symlinks, which must survive the copy.
  fs.symlinkSync(path.join('.pnpm', 'pkg@1', 'node_modules', 'pkg'), path.join(server, 'node_modules', 'pkg'), 'dir')
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

const context = (platform: string) => ({
  electronPlatformName: platform,
  appOutDir: path.join(root, 'out'),
  packager: { projectDir: root, appInfo: { productFilename: 'Wallet' } },
})

describe('desktop-after-pack', () => {
  it('copies the server into Wallet.app/Contents/Resources/server on macOS, node_modules and links included', async () => {
    await afterPack(context('darwin'))
    const target = path.join(root, 'out', 'Wallet.app', 'Contents', 'Resources', 'server')
    expect(fs.readFileSync(path.join(target, 'server.js'), 'utf8')).toBe('server')
    const link = path.join(target, 'node_modules', 'pkg')
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true)
    expect(fs.readlinkSync(link)).toBe(path.join('.pnpm', 'pkg@1', 'node_modules', 'pkg'))
    expect(fs.readFileSync(path.join(link, 'index.js'), 'utf8')).toBe('pkg')
  })

  it('copies into resources/server on other systems, replacing an older copy', async () => {
    const target = path.join(root, 'out', 'resources', 'server')
    fs.mkdirSync(target, { recursive: true })
    fs.writeFileSync(path.join(target, 'stale.js'), 'old')
    await afterPack(context('linux'))
    expect(fs.existsSync(path.join(target, 'server.js'))).toBe(true)
    expect(fs.existsSync(path.join(target, 'stale.js'))).toBe(false)
  })
})
