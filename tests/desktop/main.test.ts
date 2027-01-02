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
  const HOME = { router: 'a4:2b:b0:01:02:03', address: '127.0.0.2' }
  const CAFE = { router: '00:11:22:33:44:55', address: '127.0.0.3' }
  const TOGGLE = 'Allow Access from Phone (Home Wi-Fi)'

  beforeEach(() => {
    vi.stubEnv('WALLET_NETWORK_CHECK_MS', '50')
    vi.stubEnv('WALLET_PHONE_ACCESS_FEATURE', 'on')
  })

  /** Whether a phone at `address` gets an answer from Wallet on its port. */
  const reachable = (address: string, port: string) =>
    new Promise<boolean>(resolve => {
      const req = http.get({ host: address, port, path: '/api/health', timeout: 1000 }, res => {
        res.resume()
        resolve(res.statusCode === 200)
      })
      req.on('error', () => resolve(false))
      req.on('timeout', () => {
        req.destroy()
        resolve(false)
      })
    })

  it('is off by default: the server listens only on this computer, with no menu bar icon', async () => {
    const { app, env, url } = await launched({ network: HOME })
    expect(env.HOSTNAME).toBe('127.0.0.1')
    expect(app.menuItem('File', TOGGLE).checked).toBe(false)
    expect(app.menuItem('File', 'Phone Address…').enabled).toBe(false)
    expect(app.trays).toHaveLength(0)
    expect(await reachable(HOME.address, new URL(url).port)).toBe(false)
  })

  it('turning it on warns first, with Cancel as the default, and cancelling leaves it off', async () => {
    const { app, child } = await launched({ network: HOME, answers: { messageBox: [0] } })
    await app.menuItem('File', TOGGLE).click!()
    expect(app.electron.dialog.showMessageBox).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      message: 'Let your phone open Wallet on this network?',
      detail: expect.stringContaining('could capture your Wallet password'),
      buttons: ['Cancel', 'Turn On'],
      defaultId: 0,
      cancelId: 0,
    }))
    expect(fs.existsSync(path.join(layout.userData, 'config.json'))).toBe(false)
    expect(app.trays).toHaveLength(0)
    expect(child.killed).toBe(false)
  })

  it('remembers the home router and relays from the network without restarting', async () => {
    const { app, url, child } = await launched({ network: HOME, answers: { messageBox: [1] } })
    const port = new URL(url).port
    await app.menuItem('File', TOGGLE).click!()
    expect(readConfig()).toMatchObject({ phoneAccess: true, homeRouter: HOME.router })
    expect(child.killed).toBe(false)
    expect(app.app.relaunch).not.toHaveBeenCalled()
    expect(await reachable(HOME.address, port)).toBe(true)
    // It shows the address to open, and that it's on, in the menu and the menu bar.
    expect(app.electron.dialog.showMessageBox).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ message: expect.stringMatching(new RegExp(`^On your phone, open http://.+:${port}$`)) }))
    expect(app.menuItem('File', TOGGLE).checked).toBe(true)
    expect(app.menuItem('File', 'Phone Access: On (Home Network)').visible).toBe(true)
    expect(app.trays).toHaveLength(1)
    expect(app.trays[0].item('Phone Access: On (Home Network)').enabled).toBe(false)
  })

  it('stops on another network and starts again back home', async () => {
    writeConfig({ phoneAccess: true, homeRouter: HOME.router })
    const { app, url } = await launched({ network: HOME })
    const port = new URL(url).port
    await eventually(async () => expect(await reachable(HOME.address, port)).toBe(true))
    // The relay answers a moment before the menu bar says it's on. Until it does, the menu still
    // shows the "Paused" it started with, which the check below would take for the move to CAFE.
    await eventually(() => expect(app.trays[0].template.some(item => item.label === 'Phone Access: On (Home Network)')).toBe(true))

    app.moveTo(CAFE)
    await eventually(() => expect(app.trays[0].template.some(item => item.label === 'Phone Access: Paused (Not on Home Network)')).toBe(true))
    expect(await reachable(HOME.address, port)).toBe(false)
    expect(await reachable(CAFE.address, port)).toBe(false)

    app.moveTo(HOME)
    await eventually(async () => expect(await reachable(HOME.address, port)).toBe(true))
    expect(app.trays[0].template.some(item => item.label === 'Phone Access: On (Home Network)')).toBe(true)
  })

  it('is hidden and stays off without the feature flag, even if it was turned on before', async () => {
    vi.stubEnv('WALLET_PHONE_ACCESS_FEATURE', '')
    writeConfig({ phoneAccess: true, homeRouter: HOME.router })
    const { app, url, child } = await launched({ network: HOME })
    for (const label of [TOGGLE, 'Phone Address…']) expect(app.menuItem('File', label).visible).toBe(false)
    expect(app.menuItem('File', 'Phone Access: Off').visible).toBe(false)
    expect(app.trays).toHaveLength(0)
    expect(await reachable(HOME.address, new URL(url).port)).toBe(false)
    // The saved setting is kept for when the flag comes back.
    expect(readConfig()).toMatchObject({ phoneAccess: true, homeRouter: HOME.router })
    // Closing the window quits, as with phone access off.
    app.windows[0].emit('closed')
    app.app.emit('window-all-closed')
    await eventually(() => expect(child.killed).toBe(true))
  })

  // One launch per test: two launches in one test could pass the 5-second limit on a slow runner.
  it('stays off at launch away from home', async () => {
    writeConfig({ phoneAccess: true, homeRouter: HOME.router })
    const { app, url } = await launched({ network: CAFE })
    await eventually(() => expect(app.trays[0]?.template.some(item => item.label === 'Phone Access: Paused (Not on Home Network)')).toBe(true))
    expect(await reachable(CAFE.address, new URL(url).port)).toBe(false)
  })

  it('treats settings without a home router as off', async () => {
    // Phone access turned on by an older version, before it was tied to a network.
    writeConfig({ phoneAccess: true })
    const old = await launched({ network: HOME })
    expect(old.app.menuItem('File', TOGGLE).checked).toBe(false)
    expect(await reachable(HOME.address, new URL(old.url).port)).toBe(false)
  })

  it('won\'t turn on when it can\'t identify the network', async () => {
    const { app } = await launched({ network: { router: null, address: null } })
    await app.menuItem('File', TOGGLE).click!()
    expect(app.electron.dialog.showMessageBox).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ message: 'Wallet couldn’t identify this network' }))
    expect(fs.existsSync(path.join(layout.userData, 'config.json'))).toBe(false)
  })

  it('turning it off needs no confirmation, closes the relay and forgets the network', async () => {
    writeConfig({ phoneAccess: true, homeRouter: HOME.router })
    const { app, url } = await launched({ network: HOME })
    const port = new URL(url).port
    await eventually(async () => expect(await reachable(HOME.address, port)).toBe(true))
    await app.menuItem('File', TOGGLE).click!()
    expect(readConfig().phoneAccess).toBe(false)
    expect(readConfig().homeRouter).toBeUndefined()
    expect(app.electron.dialog.showMessageBox).not.toHaveBeenCalled()
    expect(await reachable(HOME.address, port)).toBe(false)
    expect(app.trays[0].destroyed).toBe(true)
  })

  it('keeps running in the menu bar when the window closes, and quits from there', async () => {
    writeConfig({ phoneAccess: true, homeRouter: HOME.router })
    const { app, url, child } = await launched({ network: HOME })
    await eventually(() => expect(app.trays).toHaveLength(1))
    app.windows[0].emit('closed')
    app.app.emit('window-all-closed')
    expect(app.app.quit).not.toHaveBeenCalled()
    expect(child.killed).toBe(false)
    expect(app.app.dock.hide).toHaveBeenCalled()

    // Open Wallet brings a window back.
    app.trays[0].item('Open Wallet').click!()
    expect(app.windows).toHaveLength(2)
    expect(app.windows[1].loadURL).toHaveBeenLastCalledWith(url)
    expect(app.app.dock.show).toHaveBeenCalled()

    app.trays[0].item('Quit Wallet').click!()
    await eventually(() => expect(child.killed).toBe(true))
  })

  it('without phone access, closing the window still quits', async () => {
    const { app, child } = await launched({ network: HOME })
    app.windows[0].emit('closed')
    app.app.emit('window-all-closed')
    await eventually(() => expect(child.killed).toBe(true))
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
    // (config.json exists: the launch noted its version for backups.)
    expect(readConfig().dataDir).toBeUndefined()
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

describe('the key for your Plaid keys', () => {
  const keyFile = () => path.join(layout.userData, 'bank-key')
  const ask = (child: Awaited<ReturnType<typeof launched>>['child'], create: boolean) => {
    child.emit('message', { type: 'secrets-key', id: 'x', create })
    return child.postMessage.mock.calls.at(-1)![0] as { key?: string; error?: string }
  }

  it('is made when first needed, kept encrypted, and the same from then on', async () => {
    const { child } = await launched()
    expect(ask(child, false)).toMatchObject({ type: 'secrets-key', id: 'x', error: expect.stringContaining('another computer') })
    expect(fs.existsSync(keyFile())).toBe(false)
    const { key } = ask(child, true)
    expect(key).toMatch(/^[0-9a-f]{64}$/)
    expect(fs.readFileSync(keyFile(), 'utf8')).not.toContain(key)
    if (process.platform !== 'win32') expect(fs.statSync(keyFile()).mode & 0o777).toBe(0o600)
    expect(ask(child, false).key).toBe(key)
    expect(ask(child, true).key).toBe(key)
  })

  it('from another computer is never used, and only replaced when you enter your keys again', async () => {
    const { child } = await launched()
    fs.writeFileSync(keyFile(), 'from another computer')
    expect(ask(child, false).error).toContain('can’t read')
    expect(fs.readFileSync(keyFile(), 'utf8')).toBe('from another computer')
    expect(ask(child, true).key).toMatch(/^[0-9a-f]{64}$/)
    expect(fs.readFileSync(`${keyFile()}-old`, 'utf8')).toBe('from another computer')
  })

  it('is refused without a keychain, and other messages get no answer', async () => {
    const { child } = await launched({ touchId: { canPrompt: false, encryption: false } })
    expect(ask(child, true)).toMatchObject({ error: expect.stringContaining('no keychain') })
    child.postMessage.mockClear()
    child.emit('message', { type: 'something-else' })
    child.emit('message', null)
    expect(child.postMessage).not.toHaveBeenCalled()
  })
})

describe('updates', () => {
  let releases: http.Server
  let latest: { status: number; body: unknown }
  // The recent releases, betas included (asked for only with beta updates on).
  let list: unknown[]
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
    list = []
    releases = http.createServer((req, res) => {
      res.statusCode = latest.status
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(req.url?.startsWith('/latest') ? latest.body : list))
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

  it('on Windows, Download opens the Windows installer', async () => {
    const exe = `https://github.com/vinatgit/wallet/releases/download/v1.2.0/Wallet-Setup-${process.arch}.exe`
    ;(latest.body as { assets: object[] }).assets.push({ name: `Wallet-Setup-${process.arch}.exe`, browser_download_url: exe })
    const realPlatform = process.platform
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
    try {
      const { app } = await launched({ answers: { messageBox: [0] } })
      await eventually(() => expect(app.electron.shell.openExternal).toHaveBeenCalledWith(exe))
    } finally {
      Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true })
    }
  })

  it('on Windows, offers Install when the release lists its installer and checksums', async () => {
    const exe = `https://github.com/vinatgit/wallet/releases/download/v1.2.0/Wallet-Setup-${process.arch}.exe`
    ;(latest.body as { assets: object[] }).assets.push(
      { name: `Wallet-Setup-${process.arch}.exe`, browser_download_url: exe },
      { name: 'SHA256SUMS.txt', browser_download_url: 'https://github.com/vinatgit/wallet/releases/download/v1.2.0/SHA256SUMS.txt' },
    )
    const realPlatform = process.platform
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
    try {
      const { app } = await launched({ answers: { messageBox: [1] } })
      await eventually(() => expect(updatePrompt(app)).toBeTruthy())
      expect(app.electron.dialog.showMessageBox).toHaveBeenCalledWith(expect.objectContaining({ buttons: ['Install', 'Later', 'Skip This Version'] }))
    } finally {
      Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true })
    }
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

  describe('beta updates', () => {
    const release = (tag: string, prerelease = false) => ({ tag_name: tag, prerelease, html_url: `https://github.com/vinatgit/wallet/releases/tag/${tag}`, assets: [] })

    it('are off by default: betas are never offered', async () => {
      list = [release('v1.3.0-beta.4', true), release('v1.2.0')]
      const { app } = await launched({ answers: { messageBox: [1] } })
      await eventually(() => expect(updatePrompt(app)).toBeTruthy())
      expect(app.electron.dialog.showMessageBox).toHaveBeenCalledWith(expect.objectContaining({ message: 'Wallet 1.2.0 is available' }))
    })

    it('with Receive Beta Updates on, offers the newest release, betas included', async () => {
      writeConfig({ betaUpdates: true })
      list = [release('v1.2.0'), release('v1.3.0-beta.4', true), release('v1.3.0-beta.12', true), { ...release('v1.4.0'), draft: true }, release('nightly')]
      const { app } = await launched({ answers: { messageBox: [1] } })
      await eventually(() => expect(updatePrompt(app)).toBeTruthy())
      expect(app.electron.dialog.showMessageBox).toHaveBeenCalledWith(expect.objectContaining({ message: 'Wallet 1.3.0-beta.12 is available' }))
    })

    it('a beta moves on to the release of the same number, but not to an older beta', async () => {
      writeConfig({ betaUpdates: true })
      list = [release('v1.3.0-beta.3', true)]
      const { app } = await launched({ version: '1.3.0-beta.4', answers: { messageBox: [1] } })
      await app.menuItem('Help', 'Check for Updates…').click!()
      expect(app.electron.dialog.showMessageBox).toHaveBeenLastCalledWith(expect.objectContaining({ message: 'Wallet is up to date' }))
      list = [release('v1.3.0-beta.3', true), release('v1.3.0')]
      await app.menuItem('Help', 'Check for Updates…').click!()
      expect(app.electron.dialog.showMessageBox).toHaveBeenLastCalledWith(expect.objectContaining({ message: 'Wallet 1.3.0 is available' }))
    })

    it('the menu switch saves the choice and checks right away; turning it off on a beta explains', async () => {
      latest.body = release('v1.0.1')
      list = [release('v1.1.0-beta.2', true)]
      const { app } = await launched({ answers: { messageBox: [1, 0] } })
      await app.menuItem('Help', 'Receive Beta Updates').click!()
      expect(readConfig().betaUpdates).toBe(true)
      await eventually(() => expect(app.electron.dialog.showMessageBox).toHaveBeenCalledWith(expect.objectContaining({ message: 'Wallet 1.1.0-beta.2 is available' })))
      expect(app.menuItem('Help', 'Receive Beta Updates').checked).toBe(true)
      await app.menuItem('Help', 'Receive Beta Updates').click!()
      expect(readConfig().betaUpdates).toBe(false)
    })
  })
})

describe('version and backups', () => {
  const backups = () => path.join(layout.userData, 'backups')

  it('tells the server the version to show in the account menu', async () => {
    const { env } = await launched({ version: '1.3.0-beta.4' })
    expect(env.WALLET_VERSION).toMatch(/^1\.3\.0-beta\.4( \([0-9a-f]{7}\))?$/)
  })

  it('backs up the database when a new version first starts, keeping the newest 5', async () => {
    fs.mkdirSync(backups(), { recursive: true })
    for (let i = 1; i <= 5; i++) {
      const file = path.join(backups(), `wallet-1.0.${i}-2026-01-0${i}.db`)
      fs.writeFileSync(file, 'old')
      fs.utimesSync(file, new Date(2026, 0, i), new Date(2026, 0, i))
    }
    fs.writeFileSync(path.join(layout.userData, 'wallet.db'), 'my data')
    writeConfig({ lastVersion: '1.2.0' })
    const first = await launched({ version: '1.3.0-beta.4' })
    const names = fs.readdirSync(backups()).sort()
    expect(names).toHaveLength(5)
    expect(names).not.toContain('wallet-1.0.1-2026-01-01.db')
    const made = names.find(name => name.startsWith('wallet-1.2.0-'))!
    expect(fs.readFileSync(path.join(backups(), made), 'utf8')).toBe('my data')
    expect(readConfig().lastVersion).toBe('1.3.0-beta.4')
    await first.app.cleanup()

    // The same version starting again doesn't back up again.
    await launched({ version: '1.3.0-beta.4' })
    expect(fs.readdirSync(backups()).sort()).toEqual(names)
  })

  it('makes no backup on a first launch without data, and Show Backups opens the folder', async () => {
    const { app } = await launched()
    expect(fs.existsSync(backups())).toBe(false)
    await app.menuItem('File', 'Show Backups').click!()
    expect(app.electron.shell.openPath).toHaveBeenCalledWith(backups())
  })
})
