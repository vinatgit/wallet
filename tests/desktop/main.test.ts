import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eventually, fakeElectron, tempLayout } from './fake-electron'

// desktop/main.cjs, the desktop app's main process, run against a fake Electron (fake-electron.ts).

let layout: ReturnType<typeof tempLayout>
let fake: ReturnType<typeof fakeElectron> | null = null

beforeEach(() => {
  layout = tempLayout()
  vi.stubEnv('WALLET_DATA_DIR', '')
  // Tests never ask GitHub; the update tests point this at a local stand-in.
  vi.stubEnv('WALLET_UPDATE_URL', 'off')
})

afterEach(async () => {
  await fake?.cleanup()
  fake = null
  layout.remove()
  vi.unstubAllEnvs()
})

function launch(options: Partial<Parameters<typeof fakeElectron>[0]> = {}) {
  fake = fakeElectron({ userData: layout.userData, resources: layout.resources, ...options })
  fake.start()
  return fake
}

const writeConfig = (config: object) => {
  fs.mkdirSync(layout.userData, { recursive: true })
  fs.writeFileSync(path.join(layout.userData, 'config.json'), JSON.stringify(config))
}
const readConfig = () => JSON.parse(fs.readFileSync(path.join(layout.userData, 'config.json'), 'utf8'))

/** Launches and waits until the window shows the app. */
async function launched(options: Parameters<typeof launch>[0] = {}) {
  const app = launch(options)
  await eventually(() => expect(app.windows[0]?.loadURL).toHaveBeenCalledWith(expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/)))
  const url = app.windows[0].loadURL.mock.calls.at(-1)![0] as string
  return { app, url, child: app.children[0], env: app.children[0].env }
}

describe('first launch', () => {
  it('keeps data in the app\'s own folder, with a new login secret, and starts the server there', async () => {
    const { app, url, env, child } = await launched()
    const secretFile = path.join(layout.userData, 'payload-secret')
    const secret = fs.readFileSync(secretFile, 'utf8').trim()
    expect(secret).toMatch(/^[0-9a-f]{64}$/)
    if (process.platform !== 'win32') expect(fs.statSync(secretFile).mode & 0o777).toBe(0o600)

    expect(child.entry).toBe(path.join(layout.resources, 'server', 'server.js'))
    expect(env).toMatchObject({
      NODE_ENV: 'production',
      HOSTNAME: '127.0.0.1',
      WALLET_PHONE_ACCESS: 'off',
      WALLET_URL: url,
      PORT: new URL(url).port,
      WALLET_PORT: new URL(url).port,
      DATABASE_URI: pathToFileURL(path.join(layout.userData, 'wallet.db')).href,
      WALLET_UPLOADS_DIR: path.join(layout.userData, 'uploads'),
      WALLET_SECRET: secret,
    })
    expect(fs.existsSync(path.join(layout.userData, 'uploads'))).toBe(true)
    // Chromium's own files go in a subfolder, away from your data.
    expect(app.app.setPath).toHaveBeenCalledWith('sessionData', path.join(layout.userData, 'Browser'))

    // The window shows a loading page first, then the app.
    expect(app.windows).toHaveLength(1)
    expect(app.windows[0].loadURL.mock.calls[0][0]).toMatch(/^data:text\/html/)
    // The server's output goes to the log in the data folder.
    await eventually(() => expect(fs.readFileSync(path.join(layout.userData, 'logs', 'server.log'), 'utf8')).toContain('server ready'))
  })

  it('reuses the login secret on later launches', async () => {
    fs.mkdirSync(layout.userData, { recursive: true })
    fs.writeFileSync(path.join(layout.userData, 'payload-secret'), 'existing-secret\n')
    const { env } = await launched()
    expect(env.WALLET_SECRET).toBe('existing-secret')
  })

  it('uses WALLET_DATA_DIR, then the folder chosen in the menu, for data', async () => {
    const chosen = path.join(layout.root, 'chosen')
    writeConfig({ dataDir: chosen })
    let { env } = await launched()
    expect(env.DATABASE_URI).toBe(pathToFileURL(path.join(chosen, 'wallet.db')).href)
    await fake!.cleanup()

    const fromEnv = path.join(layout.root, 'from-env')
    vi.stubEnv('WALLET_DATA_DIR', fromEnv)
    ;({ env } = await launched())
    expect(env.DATABASE_URI).toBe(pathToFileURL(path.join(fromEnv, 'wallet.db')).href)
  })

  it('moves to another port when the usual one is taken', async () => {
    const blocker = net.createServer()
    const blocked = await new Promise<boolean>(resolve => {
      blocker.once('error', () => resolve(false))
      blocker.listen(47321, '127.0.0.1', () => resolve(true))
    })
    try {
      const { url } = await launched()
      if (blocked) expect(new URL(url).port).not.toBe('47321')
    } finally {
      if (blocked) await new Promise(resolve => blocker.close(resolve))
    }
  })

  it('quits when another copy of Wallet is already open', async () => {
    const app = launch({ singleInstance: false })
    expect(app.app.quit).toHaveBeenCalled()
    expect(app.electron.utilityProcess.fork).not.toHaveBeenCalled()
  })

  it('says why when the server is missing', async () => {
    fs.rmSync(path.join(layout.resources, 'server', 'server.js'))
    const app = launch()
    await eventually(() => expect(app.electron.dialog.showErrorBox).toHaveBeenCalled())
    expect(app.electron.dialog.showErrorBox).toHaveBeenCalledWith('Wallet couldn’t start', expect.stringContaining('server isn\'t built'))
    expect(app.app.quit).toHaveBeenCalled()
  })
})

describe('the window', () => {
  it('keeps Wallet\'s own pages in the window and sends other links to the browser', async () => {
    const { app, url } = await launched()
    const [window] = app.windows
    const { shell } = app.electron

    expect(window.navigate(`${url}/admin`).prevented).toBe(false)
    expect(window.navigate('https://example.com/help').prevented).toBe(true)
    expect(shell.openExternal).toHaveBeenCalledWith('https://example.com/help')

    expect(window.openWindow('mailto:someone@example.com')).toEqual({ action: 'deny' })
    expect(shell.openExternal).toHaveBeenCalledWith('mailto:someone@example.com')
    // Anything that isn't a web or mail link is never opened.
    window.openWindow('file:///etc/passwd')
    expect(shell.openExternal).not.toHaveBeenCalledWith('file:///etc/passwd')

    // A link to Wallet itself that asks for a new window opens in this one.
    expect(window.openWindow(`${url}/admin`)).toEqual({ action: 'deny' })
    expect(window.loadURL).toHaveBeenLastCalledWith(`${url}/admin`)
  })

  it('runs web pages isolated from Node, with only the preload script between them', async () => {
    const { app } = await launched()
    const preload = path.resolve(import.meta.dirname, '..', '..', 'desktop', 'preload.cjs')
    expect(app.windows[0].options.webPreferences).toEqual({ contextIsolation: true, nodeIntegration: false, sandbox: true, preload })
    expect(fs.existsSync(preload)).toBe(true)
  })

  it('closing the window quits Wallet and stops its server', async () => {
    const { app, child } = await launched()
    app.app.emit('window-all-closed')
    await eventually(() => expect(child.killed).toBe(true))
    expect(app.app.quit).toHaveBeenCalled()
  })

  it('offers to restart when the server stops unexpectedly', async () => {
    const { app, child } = await launched({ answers: { messageBox: [0] } })
    child.crash(1)
    await eventually(() => expect(app.app.relaunch).toHaveBeenCalled())
    expect(app.electron.dialog.showMessageBox).toHaveBeenCalledWith(expect.objectContaining({ message: 'Wallet stopped unexpectedly.' }))
    expect(app.app.quit).toHaveBeenCalled()
  })
})

describe('phone access', () => {
  it('is off by default: the server listens only on this computer', async () => {
    const { app, env } = await launched()
    expect(env.HOSTNAME).toBe('127.0.0.1')
    expect(app.menuItem('File', 'Allow Access from Phone (Same Wi-Fi)').checked).toBe(false)
    expect(app.menuItem('File', 'Phone Address…').enabled).toBe(false)
  })

  it('turning it on asks first, then restarts listening on the network and shows the address', async () => {
    let { app, child } = await launched({ answers: { messageBox: [0] } })
    await app.menuItem('File', 'Allow Access from Phone (Same Wi-Fi)').click!()
    expect(app.electron.dialog.showMessageBox).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ message: 'Allow access from your phone on this Wi-Fi?' }))
    expect(readConfig()).toMatchObject({ phoneAccess: true, showPhoneAddress: true })
    expect(child.killed).toBe(true)
    expect(app.app.relaunch).toHaveBeenCalled()
    expect(app.app.exit).toHaveBeenCalledWith(0)
    await fake!.cleanup()

    // The relaunch.
    let env
    ;({ app, env } = await launched())
    expect(env).toMatchObject({ HOSTNAME: '0.0.0.0', WALLET_PHONE_ACCESS: 'on' })
    await eventually(() => expect(app.electron.dialog.showMessageBox).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      message: expect.stringMatching(new RegExp(`^On your phone, open http://.+:${env.PORT}$`)),
    })))
    // The address is shown once, right after turning it on.
    expect(readConfig()).toMatchObject({ phoneAccess: true, showPhoneAddress: false })
    expect(app.menuItem('File', 'Allow Access from Phone (Same Wi-Fi)').checked).toBe(true)
    expect(app.menuItem('File', 'Phone Address…').enabled).toBe(true)
  })

  it('cancelling leaves it off', async () => {
    const { app, child } = await launched({ answers: { messageBox: [1] } })
    await app.menuItem('File', 'Allow Access from Phone (Same Wi-Fi)').click!()
    expect(fs.existsSync(path.join(layout.userData, 'config.json'))).toBe(false)
    expect(child.killed).toBe(false)
    expect(app.app.relaunch).not.toHaveBeenCalled()
  })

  it('turning it off needs no confirmation', async () => {
    writeConfig({ phoneAccess: true })
    const { app } = await launched()
    await app.menuItem('File', 'Allow Access from Phone (Same Wi-Fi)').click!()
    expect(readConfig()).toMatchObject({ phoneAccess: false, showPhoneAddress: false })
    expect(app.electron.dialog.showMessageBox).not.toHaveBeenCalled()
    expect(app.app.relaunch).toHaveBeenCalled()
  })
})

describe('Choose Data Folder', () => {
  const seedData = () => {
    fs.mkdirSync(path.join(layout.userData, 'uploads'), { recursive: true })
    fs.writeFileSync(path.join(layout.userData, 'wallet.db'), 'database')
    fs.writeFileSync(path.join(layout.userData, 'uploads', 'statement.csv'), 'csv')
    fs.writeFileSync(path.join(layout.userData, 'payload-secret'), 'secret\n')
  }

  it('copies your data to the new folder and switches to it', async () => {
    seedData()
    const target = path.join(layout.root, 'new-folder')
    const { app } = await launched({ answers: { openDialog: [target], messageBox: [0] } })
    await app.menuItem('File', 'Choose Data Folder…').click!()
    expect(fs.readFileSync(path.join(target, 'wallet.db'), 'utf8')).toBe('database')
    expect(fs.readFileSync(path.join(target, 'uploads', 'statement.csv'), 'utf8')).toBe('csv')
    expect(fs.readFileSync(path.join(target, 'payload-secret'), 'utf8')).toBe('secret\n')
    // The old folder is left as it is.
    expect(fs.existsSync(path.join(layout.userData, 'wallet.db'))).toBe(true)
    expect(readConfig().dataDir).toBe(target)
    expect(app.app.relaunch).toHaveBeenCalled()
  })

  it('can start empty in the new folder', async () => {
    seedData()
    const target = path.join(layout.root, 'empty-folder')
    const { app } = await launched({ answers: { openDialog: [target], messageBox: [1] } })
    await app.menuItem('File', 'Choose Data Folder…').click!()
    expect(fs.existsSync(path.join(target, 'wallet.db'))).toBe(false)
    expect(readConfig().dataDir).toBe(target)
  })

  it('uses a folder that already has Wallet data without copying over it', async () => {
    seedData()
    const target = path.join(layout.root, 'existing')
    fs.mkdirSync(target)
    fs.writeFileSync(path.join(target, 'wallet.db'), 'other database')
    const { app } = await launched({ answers: { openDialog: [target], messageBox: [0] } })
    await app.menuItem('File', 'Choose Data Folder…').click!()
    expect(app.electron.dialog.showMessageBox).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ message: 'That folder already has Wallet data.' }))
    expect(fs.readFileSync(path.join(target, 'wallet.db'), 'utf8')).toBe('other database')
    expect(readConfig().dataDir).toBe(target)
  })

  it('does nothing when cancelled or when the same folder is chosen', async () => {
    seedData()
    const { app, child } = await launched({ answers: { openDialog: [layout.userData] } })
    await app.menuItem('File', 'Choose Data Folder…').click!()
    await app.menuItem('File', 'Choose Data Folder…').click!()
    expect(fs.existsSync(path.join(layout.userData, 'config.json'))).toBe(false)
    expect(child.killed).toBe(false)
    expect(app.app.relaunch).not.toHaveBeenCalled()
  })
})

describe('menu', () => {
  it('opens the dashboard, data folder and browser', async () => {
    const { app, url } = await launched()
    expect(() => app.menuItem('View', 'Admin Panel')).toThrow()
    app.menuItem('View', 'Dashboard').click!()
    expect(app.windows[0].loadURL).toHaveBeenLastCalledWith(url)
    app.menuItem('File', 'Open Data Folder').click!()
    expect(app.electron.shell.openPath).toHaveBeenCalledWith(layout.userData)
    app.menuItem('File', 'Open in Browser').click!()
    expect(app.electron.shell.openExternal).toHaveBeenCalledWith(url)
  })
})

describe('Touch ID sign-in', () => {
  const savedFile = () => path.join(layout.userData, 'touch-id-login')

  it('saves a sign-in only once it has worked, encrypted, and returns it after Touch ID', async () => {
    const { app, url } = await launched({ answers: { touchId: [false, true] } })
    expect(await app.invoke(url, 'touch-id:status')).toEqual({ available: true, savedEmail: null })

    // A sign-in that failed is dropped.
    await app.invoke(`${url}/login`, 'touch-id:stage', 'jane@example.com', 'wrong')
    await app.invoke(`${url}/login`, 'touch-id:discard')
    expect(await app.invoke(url, 'touch-id:commit')).toBe(false)
    expect(fs.existsSync(savedFile())).toBe(false)

    await app.invoke(`${url}/login`, 'touch-id:stage', 'jane@example.com', 'correct horse')
    expect(await app.invoke(url, 'touch-id:commit')).toBe(true)
    expect(fs.readFileSync(savedFile(), 'utf8')).not.toContain('correct horse')
    if (process.platform !== 'win32') expect(fs.statSync(savedFile()).mode & 0o777).toBe(0o600)
    expect(await app.invoke(url, 'touch-id:status')).toEqual({ available: true, savedEmail: 'jane@example.com' })

    // Cancelling Touch ID returns nothing; passing it returns the sign-in.
    expect(await app.invoke(`${url}/login`, 'touch-id:unlock')).toBeNull()
    expect(await app.invoke(`${url}/login`, 'touch-id:unlock')).toEqual({ email: 'jane@example.com', password: 'correct horse' })
    expect(app.electron.systemPreferences.promptTouchID).toHaveBeenCalledWith('sign in to Wallet')

    await app.invoke(url, 'touch-id:forget')
    expect(fs.existsSync(savedFile())).toBe(false)
    expect(await app.invoke(`${url}/login`, 'touch-id:unlock')).toBeNull()
  })

  it('only answers Wallet\'s own pages', async () => {
    const { app } = await launched()
    await expect(app.invoke('https://example.com/', 'touch-id:unlock')).rejects.toThrow('Not allowed')
    await expect(app.invoke('data:text/html,hi', 'touch-id:status')).rejects.toThrow('Not allowed')
  })

  it('stays off without a Touch ID sensor or Keychain encryption', async () => {
    for (const touchId of [{ canPrompt: false, encryption: true }, { canPrompt: true, encryption: false }]) {
      const { app, url } = await launched({ touchId })
      expect(await app.invoke(url, 'touch-id:status')).toEqual({ available: false, savedEmail: null })
      await app.invoke(url, 'touch-id:stage', 'jane@example.com', 'pw')
      expect(await app.invoke(url, 'touch-id:commit')).toBe(false)
      await fake?.cleanup()
      fake = null
    }
  })

  it('can be forgotten from the File menu', async () => {
    const { app, url } = await launched()
    await app.invoke(url, 'touch-id:stage', 'jane@example.com', 'pw')
    await app.invoke(url, 'touch-id:commit')
    await app.menuItem('File', 'Forget Touch ID Sign-in').click!()
    expect(fs.existsSync(savedFile())).toBe(false)
    expect(app.electron.dialog.showMessageBox).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ message: 'Touch ID sign-in removed' }))
  })
})

describe('updates', () => {
  let releases: http.Server
  let latest: { status: number; body: unknown }
  const dmg = `https://github.com/vinatgit/wallet/releases/download/v1.2.0/Wallet-${process.arch}.dmg`

  beforeEach(async () => {
    latest = {
      status: 200,
      body: {
        tag_name: 'v1.2.0',
        html_url: 'https://github.com/vinatgit/wallet/releases/tag/v1.2.0',
        assets: [{ name: 'Wallet-other.dmg', browser_download_url: 'https://example.com/other.dmg' }, { name: `Wallet-${process.arch}.dmg`, browser_download_url: dmg }],
      },
    }
    releases = http.createServer((_req, res) => {
      res.statusCode = latest.status
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(latest.body))
    })
    await new Promise<void>(resolve => releases.listen(0, '127.0.0.1', resolve))
    vi.stubEnv('WALLET_UPDATE_URL', `http://127.0.0.1:${(releases.address() as { port: number }).port}/latest`)
  })

  afterEach(async () => {
    releases.closeAllConnections()
    await new Promise(resolve => releases.close(resolve))
  })

  const updatePrompt = (app: ReturnType<typeof fakeElectron>) =>
    app.electron.dialog.showMessageBox.mock.calls.find(call => (call as unknown as [{ message?: string }])[0]?.message?.includes('is available'))

  it('offers a newer release at launch, and Download opens this Mac\'s disk image', async () => {
    const { app } = await launched({ answers: { messageBox: [0] } })
    await eventually(() => expect(app.electron.shell.openExternal).toHaveBeenCalledWith(dmg))
    expect(app.electron.dialog.showMessageBox).toHaveBeenCalledWith(expect.objectContaining({
      message: 'Wallet 1.2.0 is available',
      detail: expect.stringContaining('You have 1.0.1'),
      buttons: ['Download', 'Later', 'Skip This Version'],
    }))
  })

  it('checks again while open, but offers each version only once', async () => {
    vi.stubEnv('WALLET_UPDATE_INTERVAL_MS', '50')
    latest.body = { tag_name: 'v1.0.1', html_url: 'https://github.com/vinatgit/wallet/releases/tag/v1.0.1', assets: [] }
    const { app } = await launched({ answers: { messageBox: [1, 1] } })
    await new Promise(resolve => setTimeout(resolve, 200))
    expect(updatePrompt(app)).toBeUndefined()

    // A release comes out while Wallet is open: the next check offers it, and Later is final
    // until the next launch.
    latest.body = { tag_name: 'v1.2.0', html_url: 'https://github.com/vinatgit/wallet/releases/tag/v1.2.0', assets: [] }
    await eventually(() => expect(updatePrompt(app)).toBeTruthy())
    await new Promise(resolve => setTimeout(resolve, 300))
    const prompts = app.electron.dialog.showMessageBox.mock.calls.filter(call => (call as unknown as [{ message?: string }])[0]?.message?.includes('is available'))
    expect(prompts).toHaveLength(1)

    // An even newer one is offered too.
    latest.body = { tag_name: 'v1.3.0', html_url: 'https://github.com/vinatgit/wallet/releases/tag/v1.3.0', assets: [] }
    await eventually(() => expect(app.electron.dialog.showMessageBox).toHaveBeenLastCalledWith(expect.objectContaining({ message: 'Wallet 1.3.0 is available' })))
  })

  it('falls back to the release page when there is no disk image for this Mac', async () => {
    latest.body = { tag_name: 'v1.2.0', html_url: 'https://github.com/vinatgit/wallet/releases/tag/v1.2.0', assets: [] }
    const { app } = await launched({ answers: { messageBox: [0] } })
    await eventually(() => expect(app.electron.shell.openExternal).toHaveBeenCalledWith('https://github.com/vinatgit/wallet/releases/tag/v1.2.0'))
  })

  it('Later does nothing; Skip This Version stops asking about that version at launch', async () => {
    const first = await launched({ answers: { messageBox: [1] } })
    await eventually(() => expect(updatePrompt(first.app)).toBeTruthy())
    expect(first.app.electron.shell.openExternal).not.toHaveBeenCalled()
    await first.app.cleanup()

    const second = await launched({ answers: { messageBox: [2] } })
    await eventually(() => expect(readConfig().skippedVersion).toBe('1.2.0'))
    await second.app.cleanup()

    const third = await launched()
    await new Promise(resolve => setTimeout(resolve, 300))
    expect(updatePrompt(third.app)).toBeUndefined()
    // Asking from the menu still offers it.
    await third.app.menuItem('Help', 'Check for Updates…').click!()
    expect(updatePrompt(third.app)).toBeTruthy()
  }, 20_000) // three launches

  // One launch per case: each waits for the server to start, which is slow on CI.
  it.each([
    ['up to date', { version: '1.2.0' }, 200],
    ['offline', {}, 500],
    ['not packaged (pnpm desktop)', { isPackaged: false }, 200],
  ] as const)('stays quiet at launch when %s', async (_case, options, status) => {
    latest.status = status
    const { app } = await launched(options)
    await new Promise(resolve => setTimeout(resolve, 300))
    expect(app.electron.dialog.showMessageBox).not.toHaveBeenCalled()
  })

  it('Check for Updates… says when you are up to date or it can\'t reach GitHub', async () => {
    const { app } = await launched({ version: '1.10.0' })
    await app.menuItem('Help', 'Check for Updates…').click!()
    expect(app.electron.dialog.showMessageBox).toHaveBeenLastCalledWith(expect.objectContaining({ message: 'Wallet is up to date', detail: expect.stringContaining('1.10.0') }))
    latest.status = 403
    await app.menuItem('Help', 'Check for Updates…').click!()
    expect(app.electron.dialog.showMessageBox).toHaveBeenLastCalledWith(expect.objectContaining({ message: 'Couldn’t check for updates', detail: expect.stringContaining('403') }))
  })
})
