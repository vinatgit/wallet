import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eventually } from './fake-electron'

// desktop/updater.cjs: installing a release without the browser. The macOS commands (hdiutil,
// ditto, codesign, plutil, open) are stood in for, so this runs on Linux too.

const require = createRequire(import.meta.url)
const updater = require('../../desktop/updater.cjs') as {
  findChecksum: (text: string, name: string) => string | null
  downloadVerified: (options: { url: string; sumsURL: string; name: string; dir: string; onProgress?: (fraction: number) => void }) => Promise<string>
  appBundlePath: (execPath: string) => string | null
  cannotReplace: (bundle: string) => string | null
  prepareUpdate: (options: { dmg: string; dir: string; version: string; runCommand: (command: string, args: string[]) => Promise<string> }) => Promise<string>
  launchInstaller: (options: { staged: string; bundle: string; dir: string; pid: number; relaunch: boolean; logFile: string }) => unknown
  launchWindowsInstaller: (options: { installer: string; relaunch: boolean; logFile: string; spawnImpl: (command: string, args: string[], options: object) => { unref: () => void } }) => unknown
  removeOldDownloads: (tmpDir: string) => void
}

let root: string
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-updater-test-'))
})
afterEach(() => {
  vi.unstubAllEnvs()
  fs.rmSync(root, { recursive: true, force: true })
})

const sha256 = (data: Buffer | string) => crypto.createHash('sha256').update(data).digest('hex')

describe('findChecksum', () => {
  it('reads shasum -a 256 output', () => {
    const hash = 'a'.repeat(64)
    expect(updater.findChecksum(`${'b'.repeat(64)}  Wallet-x64.dmg\n${hash}  Wallet-arm64.dmg\n`, 'Wallet-arm64.dmg')).toBe(hash)
    expect(updater.findChecksum(`${hash} *Wallet-arm64.dmg`, 'Wallet-arm64.dmg')).toBe(hash)
    expect(updater.findChecksum(`${hash}  Wallet-arm64.dmg.zip`, 'Wallet-arm64.dmg')).toBeNull()
    expect(updater.findChecksum('', 'Wallet-arm64.dmg')).toBeNull()
  })
})

describe('downloadVerified', () => {
  let server: http.Server
  let base: string
  const image = Buffer.alloc(300_000, 7)
  let sums = ''

  beforeEach(async () => {
    sums = `${sha256(image)}  Wallet-arm64.dmg\n`
    server = http.createServer((req, res) => {
      if (req.url === '/SHA256SUMS.txt') return res.end(sums)
      if (req.url === '/Wallet-arm64.dmg') {
        res.setHeader('Content-Length', image.length)
        return res.end(image)
      }
      res.statusCode = 404
      res.end()
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })
  afterEach(async () => {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  })

  const download = (onProgress?: (fraction: number) => void) =>
    updater.downloadVerified({ url: `${base}/Wallet-arm64.dmg`, sumsURL: `${base}/SHA256SUMS.txt`, name: 'Wallet-arm64.dmg', dir: root, onProgress })

  it('saves the image when it matches the release checksum, reporting progress', async () => {
    const progress: number[] = []
    const file = await download(fraction => progress.push(fraction))
    expect(file).toBe(path.join(root, 'Wallet-arm64.dmg'))
    expect(fs.readFileSync(file).equals(image)).toBe(true)
    expect(progress.at(-1)).toBe(1)
  })

  it('refuses and deletes an image that doesn\'t match', async () => {
    sums = `${'0'.repeat(64)}  Wallet-arm64.dmg\n`
    await expect(download()).rejects.toThrow(/doesn’t match the release’s checksum/)
    expect(fs.existsSync(path.join(root, 'Wallet-arm64.dmg'))).toBe(false)
  })

  it('refuses when the checksums don\'t list the image or can\'t be fetched', async () => {
    sums = `${sha256(image)}  Wallet-x64.dmg\n`
    await expect(download()).rejects.toThrow(/don’t list Wallet-arm64.dmg/)
    await expect(updater.downloadVerified({ url: `${base}/Wallet-arm64.dmg`, sumsURL: `${base}/missing`, name: 'Wallet-arm64.dmg', dir: root })).rejects.toThrow(/404/)
  })
})

describe('where Wallet runs from', () => {
  it('finds the app bundle from the executable', () => {
    expect(updater.appBundlePath('/Applications/Wallet.app/Contents/MacOS/Wallet')).toBe('/Applications/Wallet.app')
    expect(updater.appBundlePath('/usr/local/bin/electron')).toBeNull()
  })

  it('can replace a writable app, but not a read-only or translocated one', () => {
    const bundle = path.join(root, 'Wallet.app')
    fs.mkdirSync(bundle)
    expect(updater.cannotReplace(bundle)).toBeNull()
    expect(updater.cannotReplace('/private/var/folders/x/AppTranslocation/ABC/d/Wallet.app')).toMatch(/Move Wallet into Applications/)
    if (process.getuid?.() !== 0) {
      fs.chmodSync(root, 0o555)
      try {
        expect(updater.cannotReplace(bundle)).toMatch(/permission/)
      } finally {
        fs.chmodSync(root, 0o755)
      }
    }
  })
})

describe('prepareUpdate', () => {
  /** Stands in for the macOS commands; "mounting" puts an app with `version` at the mount point. */
  function fakeCommands({ version = '1.2.0', withApp = true, signatureOK = true } = {}) {
    const calls: string[] = []
    const runCommand = vi.fn(async (command: string, args: string[]) => {
      calls.push(command)
      if (command === 'hdiutil' && args[0] === 'attach' && withApp) {
        const mount = args[args.indexOf('-mountpoint') + 1]
        fs.mkdirSync(path.join(mount, 'Wallet.app', 'Contents'), { recursive: true })
        fs.writeFileSync(path.join(mount, 'Wallet.app', 'Contents', 'Info.plist'), version)
      }
      if (command === 'ditto') fs.cpSync(args[0], args[1], { recursive: true })
      if (command === 'codesign' && !signatureOK) throw new Error('codesign failed: invalid signature')
      if (command === 'plutil') return fs.readFileSync(args.at(-1)!, 'utf8')
      return ''
    })
    return { runCommand, calls }
  }

  it('copies Wallet.app out of the image, unmounts it, and checks signature and version', async () => {
    const { runCommand, calls } = fakeCommands()
    const staged = await updater.prepareUpdate({ dmg: path.join(root, 'Wallet-arm64.dmg'), dir: root, version: '1.2.0', runCommand })
    expect(staged).toBe(path.join(root, 'Wallet.app'))
    expect(fs.existsSync(path.join(staged, 'Contents', 'Info.plist'))).toBe(true)
    expect(calls).toEqual(['hdiutil', 'ditto', 'hdiutil', 'codesign', 'plutil'])
    expect(runCommand).toHaveBeenCalledWith('hdiutil', expect.arrayContaining(['attach', '-readonly', '-nobrowse']))
    expect(runCommand).toHaveBeenCalledWith('hdiutil', ['detach', path.join(root, 'mount'), '-force'])
  })

  it('fails on a wrong version, a bad signature, or an image without the app (still unmounting)', async () => {
    const dmg = path.join(root, 'Wallet-arm64.dmg')
    await expect(updater.prepareUpdate({ dmg, dir: fs.mkdtempSync(path.join(root, 'a')), version: '1.3.0', runCommand: fakeCommands().runCommand })).rejects.toThrow('The update is version 1.2.0, not 1.3.0.')
    await expect(updater.prepareUpdate({ dmg, dir: fs.mkdtempSync(path.join(root, 'b')), version: '1.2.0', runCommand: fakeCommands({ signatureOK: false }).runCommand })).rejects.toThrow(/invalid signature/)
    const empty = fakeCommands({ withApp: false })
    await expect(updater.prepareUpdate({ dmg, dir: fs.mkdtempSync(path.join(root, 'c')), version: '1.2.0', runCommand: empty.runCommand })).rejects.toThrow(/no Wallet.app/)
    expect(empty.calls).toEqual(['hdiutil', 'hdiutil'])
  })
})

describe('the install script', () => {
  /** Fake `ditto` (a copy that can be made to fail) and `open` (records what it opened). */
  function fakeTools({ dittoFails = false } = {}) {
    const bin = path.join(root, 'bin')
    fs.mkdirSync(bin)
    fs.writeFileSync(path.join(bin, 'ditto'), dittoFails ? '#!/bin/sh\nexit 1\n' : '#!/bin/sh\ncp -R "$1" "$2"\n', { mode: 0o755 })
    fs.writeFileSync(path.join(bin, 'open'), `#!/bin/sh\necho "$1" >> "${path.join(root, 'opened')}"\n`, { mode: 0o755 })
    vi.stubEnv('PATH', `${bin}:${process.env.PATH}`)
  }

  function layout() {
    const bundle = path.join(root, 'Applications', 'Wallet.app')
    fs.mkdirSync(bundle, { recursive: true })
    fs.writeFileSync(path.join(bundle, 'version'), 'old')
    const dir = path.join(root, 'update')
    const staged = path.join(dir, 'Wallet.app')
    fs.mkdirSync(staged, { recursive: true })
    fs.writeFileSync(path.join(staged, 'version'), 'new')
    return { bundle, dir, staged, logFile: path.join(root, 'logs', 'update.log') }
  }

  it('waits for Wallet to quit, swaps the new app in, cleans up and reopens it', async () => {
    fakeTools()
    const { bundle, dir, staged, logFile } = layout()
    const wallet = spawn('sleep', ['0.5'])
    updater.launchInstaller({ staged, bundle, dir, pid: wallet.pid!, relaunch: true, logFile })
    // Still the old app while "Wallet" runs.
    await new Promise(resolve => setTimeout(resolve, 200))
    expect(fs.readFileSync(path.join(bundle, 'version'), 'utf8')).toBe('old')

    await eventually(() => expect(fs.readFileSync(path.join(root, 'opened'), 'utf8').trim()).toBe(bundle))
    expect(fs.readFileSync(path.join(bundle, 'version'), 'utf8')).toBe('new')
    expect(fs.existsSync(dir)).toBe(false)
    expect(fs.readdirSync(path.dirname(bundle))).toEqual(['Wallet.app'])
    expect(fs.readFileSync(logFile, 'utf8')).toContain('installed')
  })

  it('keeps the old app when copying the new one fails, and reopens only when asked', async () => {
    fakeTools({ dittoFails: true })
    const { bundle, dir, staged, logFile } = layout()
    updater.launchInstaller({ staged, bundle, dir, pid: 999_999_999, relaunch: false, logFile })
    await eventually(() => expect(fs.readFileSync(logFile, 'utf8')).toContain('keeping the old version'))
    await eventually(() => expect(fs.existsSync(dir)).toBe(false))
    expect(fs.readFileSync(path.join(bundle, 'version'), 'utf8')).toBe('old')
    expect(fs.readdirSync(path.dirname(bundle))).toEqual(['Wallet.app'])
    expect(fs.existsSync(path.join(root, 'opened'))).toBe(false)
  })
})

describe('Windows', () => {
  it('runs the installer silently, on its own, and opens Wallet afterwards only when asked', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-win-'))
    const logFile = path.join(dir, 'logs', 'update.log')
    const calls: Array<[string, string[], object]> = []
    const unref = vi.fn()
    const spawnImpl = (command: string, args: string[], options: object) => {
      calls.push([command, args, options])
      return { unref }
    }
    updater.launchWindowsInstaller({ installer: 'C:\\Temp\\Wallet-Setup-x64.exe', relaunch: true, logFile, spawnImpl })
    updater.launchWindowsInstaller({ installer: 'C:\\Temp\\Wallet-Setup-x64.exe', relaunch: false, logFile, spawnImpl })
    expect(calls[0]).toEqual(['C:\\Temp\\Wallet-Setup-x64.exe', ['/S', '--updated', '--force-run'], expect.objectContaining({ detached: true, stdio: 'ignore' })])
    expect(calls[1][1]).toEqual(['/S', '--updated'])
    expect(unref).toHaveBeenCalledTimes(2)
    expect(fs.readFileSync(logFile, 'utf8')).toContain('Wallet-Setup-x64.exe /S --updated --force-run')
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('tidies up earlier update downloads only', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-tmp-'))
    fs.mkdirSync(path.join(tmp, 'wallet-update-abc'))
    fs.writeFileSync(path.join(tmp, 'wallet-update-abc', 'Wallet-Setup-x64.exe'), 'x')
    fs.mkdirSync(path.join(tmp, 'something-else'))
    updater.removeOldDownloads(tmp)
    expect(fs.readdirSync(tmp)).toEqual(['something-else'])
    fs.rmSync(tmp, { recursive: true, force: true })
  })
})
