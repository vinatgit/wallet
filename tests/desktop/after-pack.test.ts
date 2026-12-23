import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { Arch } from 'electron-builder'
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

const context = (platform: string, arch = Arch.arm64) => ({
  arch,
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

  it("leaves out the other Mac chip's native packages, and the links to them", async () => {
    const modules = path.join(root, 'build', 'desktop-server', 'node_modules')
    for (const arch of ['arm64', 'x64']) {
      const pkg = path.join('.pnpm', `@libsql+darwin-${arch}@0.4.7`, 'node_modules', '@libsql', `darwin-${arch}`)
      fs.mkdirSync(path.join(modules, pkg), { recursive: true })
      fs.writeFileSync(path.join(modules, pkg, 'index.node'), arch)
      fs.mkdirSync(path.join(modules, '@libsql'), { recursive: true })
      fs.symlinkSync(path.join('..', pkg), path.join(modules, '@libsql', `darwin-${arch}`), 'dir')
    }
    const target = path.join(root, 'out', 'Wallet.app', 'Contents', 'Resources', 'server', 'node_modules')
    for (const [arch, kept, dropped] of [
      [Arch.arm64, 'arm64', 'x64'],
      [Arch.x64, 'x64', 'arm64'],
    ] as const) {
      await afterPack(context('darwin', arch))
      expect(fs.readFileSync(path.join(target, '@libsql', `darwin-${kept}`, 'index.node'), 'utf8')).toBe(kept)
      expect(fs.readdirSync(path.join(target, '@libsql'))).toEqual([`darwin-${kept}`])
      expect(fs.readdirSync(path.join(target, '.pnpm')).filter(name => name.includes(dropped))).toEqual([])
    }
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
