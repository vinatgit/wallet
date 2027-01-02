import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { vi } from 'vitest'

// A stand-in for the parts of Electron that desktop/main.cjs uses, so the main process can run
// in plain Node. The "server" it forks is a tiny HTTP server that answers like Wallet's server does.

const mainFile = path.resolve(import.meta.dirname, '..', '..', 'desktop', 'main.cjs')
const requireFromMain = createRequire(mainFile)
const networkFile = path.resolve(import.meta.dirname, '..', '..', 'desktop', 'network.cjs')

export type FakeWindow = {
  options: { webPreferences?: Record<string, unknown> }
  loadURL: ReturnType<typeof vi.fn>
  navigate: (url: string) => { prevented: boolean }
  openWindow: (url: string) => unknown
  emit: (event: string) => void
}

export type FakeChild = EventEmitter & { env: Record<string, string>; entry: string; killed: boolean; crash: (code: number) => void; postMessage: ReturnType<typeof vi.fn> }

export type Answers = { messageBox?: number[]; openDialog?: string[]; touchId?: boolean[] }

/** Touch ID on the fake Mac: whether it has a sensor, and whether safeStorage can encrypt. */
export type FakeTouchId = { canPrompt: boolean; encryption: boolean }

/** The network the fake computer is on: its router's MAC address and its own address there. */
export type FakeNetwork = { router: string | null; address: string | null }

type MenuTemplate = Array<{ label?: string; click?: () => unknown; enabled?: boolean; visible?: boolean; type?: string }>

export type FakeTray = { template: MenuTemplate; tooltip: string; destroyed: boolean; item: (label: string) => MenuTemplate[number] }

export function fakeElectron({ userData, resources, singleInstance = true, answers = {}, touchId = { canPrompt: true, encryption: true }, version = '1.0.1', isPackaged = true, network = { router: null, address: null } }: { userData: string; resources: string; singleInstance?: boolean; answers?: Answers; touchId?: FakeTouchId; version?: string; isPackaged?: boolean; network?: FakeNetwork }) {
  const appEvents = new EventEmitter()
  const windows: FakeWindow[] = []
  const children: FakeChild[] = []
  const servers: http.Server[] = []
  const exited = new Set<FakeChild>()
  let menu: Array<{ label?: string; submenu?: Array<{ label?: string; click?: () => unknown; checked?: boolean; enabled?: boolean; visible?: boolean }> }> = []
  const messageBoxAnswers = [...(answers.messageBox ?? [])]
  const openDialogAnswers = [...(answers.openDialog ?? [])]
  const touchIdAnswers = [...(answers.touchId ?? [])]
  const ipcHandlers = new Map<string, (event: { senderFrame: { url: string } }, ...args: unknown[]) => unknown>()

  const trays: FakeTray[] = []
  const currentNetwork = { ...network }
  const powerEvents = new EventEmitter()

  class Tray {
    state: FakeTray
    constructor() {
      const state: FakeTray = {
        template: [],
        tooltip: '',
        destroyed: false,
        item: (label: string) => {
          const found = state.template.find(entry => entry.label === label)
          if (!found) throw new Error(`No tray menu item ${label}`)
          return found
        },
      }
      this.state = state
      trays.push(state)
    }
    setToolTip(text: string) {
      this.state.tooltip = text
    }
    setContextMenu(template: MenuTemplate) {
      this.state.template = template
    }
    destroy() {
      this.state.destroyed = true
    }
  }

  const app = Object.assign(appEvents, {
    dock: { show: vi.fn(), hide: vi.fn() },
    isPackaged,
    name: 'Wallet',
    getVersion: vi.fn(() => version),
    setName: vi.fn(),
    getPath: vi.fn((name: string) => {
      if (name !== 'userData') throw new Error(`Unexpected path ${name}`)
      return userData
    }),
    setPath: vi.fn(),
    requestSingleInstanceLock: vi.fn(() => singleInstance),
    whenReady: vi.fn(() => Promise.resolve()),
    relaunch: vi.fn(),
    exit: vi.fn(),
    quit: vi.fn(() => {
      // Like Electron: quitting emits before-quit and will-quit, and will-quit can be cancelled.
      appEvents.emit('before-quit')
      const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true } }
      appEvents.emit('will-quit', event)
    }),
  })

  class BrowserWindow extends EventEmitter {
    options: unknown
    webContents: EventEmitter & { setWindowOpenHandler: (handler: (details: { url: string }) => unknown) => void }
    openHandler: ((details: { url: string }) => unknown) | null = null
    loadURL = vi.fn(async (_url: string) => {})
    show = vi.fn()
    focus = vi.fn()
    setProgressBar = vi.fn()
    restore = vi.fn()
    isMinimized = vi.fn(() => false)

    constructor(options: unknown) {
      super()
      this.options = options
      const contents = new EventEmitter() as BrowserWindow['webContents']
      contents.setWindowOpenHandler = handler => {
        this.openHandler = handler
      }
      this.webContents = contents
      windows.push({
        options: options as FakeWindow['options'],
        loadURL: this.loadURL,
        navigate: url => {
          let prevented = false
          contents.emit('will-navigate', { preventDefault: () => { prevented = true } }, url)
          return { prevented }
        },
        openWindow: url => this.openHandler?.({ url }),
        emit: event => this.emit(event),
      })
    }
  }

  const utilityProcess = {
    fork: vi.fn((entry: string, _args: string[], options: { env: Record<string, string> }) => {
      const child = Object.assign(new EventEmitter(), {
        env: options.env,
        entry,
        killed: false,
        postMessage: vi.fn(),
        stdout: new PassThrough(),
        stderr: new PassThrough(),
        kill: () => {
          child.killed = true
          server.close(() => child.emit('exit', 0))
          server.closeAllConnections()
        },
        crash: (code: number) => {
          server.close(() => child.emit('exit', code))
          server.closeAllConnections()
        },
      }) as FakeChild & { stdout: PassThrough; stderr: PassThrough; kill: () => void }
      const server = http.createServer((req, res) => {
        res.statusCode = req.url === '/api/health' ? 200 : 404
        res.end('{}')
      })
      child.once('exit', () => exited.add(child))
      server.listen(Number(options.env.PORT), '127.0.0.1', () => child.stdout.write('server ready\n'))
      servers.push(server)
      children.push(child)
      return child
    }),
  }

  const electron = {
    app,
    BrowserWindow,
    Tray,
    nativeImage: { createFromBuffer: vi.fn(() => ({ setTemplateImage: vi.fn() })) },
    powerMonitor: powerEvents,
    Menu: {
      buildFromTemplate: vi.fn((template: typeof menu) => template),
      setApplicationMenu: vi.fn((template: typeof menu) => {
        menu = template
      }),
    },
    clipboard: { writeText: vi.fn() },
    dialog: {
      showMessageBox: vi.fn(async () => ({ response: messageBoxAnswers.shift() ?? 0 })),
      showErrorBox: vi.fn(),
      showOpenDialog: vi.fn(async () => {
        const chosen = openDialogAnswers.shift()
        return { canceled: !chosen, filePaths: chosen ? [chosen] : [] }
      }),
    },
    shell: { openExternal: vi.fn(), openPath: vi.fn(), showItemInFolder: vi.fn() },
    utilityProcess,
    ipcMain: { handle: vi.fn((channel: string, handler: (event: { senderFrame: { url: string } }, ...args: unknown[]) => unknown) => ipcHandlers.set(channel, handler)) },
    systemPreferences: {
      canPromptTouchID: vi.fn(() => touchId.canPrompt),
      // Resolves when the finger is accepted; rejects when cancelled.
      promptTouchID: vi.fn(async () => {
        if (!(touchIdAnswers.shift() ?? true)) throw new Error('Touch ID cancelled')
      }),
    },
    // "Encrypts" by reversing and tagging, so a test can tell the file isn't plain text.
    safeStorage: {
      isEncryptionAvailable: vi.fn(() => touchId.encryption),
      encryptString: vi.fn((text: string) => Buffer.from(`enc:${[...text].reverse().join('')}`)),
      decryptString: vi.fn((data: Buffer) => {
        const text = data.toString()
        if (!text.startsWith('enc:')) throw new Error('Could not decrypt')
        return [...text.slice(4)].reverse().join('')
      }),
    },
  }

  /** Calls an IPC handler as a page at `from` would through desktop/preload.cjs. */
  const invoke = async (from: string, channel: string, ...args: unknown[]) => {
    const handler = ipcHandlers.get(channel)
    if (!handler) throw new Error(`No handler for ${channel}`)
    return handler({ senderFrame: { url: from } }, ...args)
  }

  /** Loads desktop/main.cjs (afresh) against this fake Electron. */
  function start() {
    const electronPath = requireFromMain.resolve('electron')
    requireFromMain.cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: electron } as NodeJS.Module
    // The real network module, except that it reports the fake network.
    delete requireFromMain.cache[networkFile]
    const realNetwork = requireFromMain(networkFile)
    requireFromMain.cache[networkFile]!.exports = { ...realNetwork, currentNetwork: vi.fn(async () => ({ ...currentNetwork })) }
    delete requireFromMain.cache[mainFile]
    ;(process as { resourcesPath?: string }).resourcesPath = resources
    requireFromMain(mainFile)
  }

  const menuItem = (top: string, label: string) => {
    const item = menu.find(entry => entry.label === top)?.submenu?.find(entry => entry.label === label)
    if (!item) throw new Error(`No menu item ${top} > ${label}`)
    return item
  }

  async function cleanup() {
    // Quit, as Electron would, so this copy of main.cjs stops its server, its network checks and
    // its phone relay instead of running on into the next test.
    app.quit()
    await eventually(() => children.every(child => child.killed || exited.has(child))).catch(() => {})
    for (const server of servers) {
      server.closeAllConnections()
      await new Promise(resolve => server.close(resolve))
    }
    delete requireFromMain.cache[requireFromMain.resolve('electron')]
    delete requireFromMain.cache[mainFile]
    delete requireFromMain.cache[networkFile]
  }

  /** Moves the fake computer to another network (takes effect at the next check). */
  const moveTo = (next: FakeNetwork) => Object.assign(currentNetwork, next)

  return { electron, app, windows, children, trays, powerEvents, menuItem, moveTo, invoke, start, cleanup }
}

/** A temporary folder layout: the app's own folder, a packaged server, and a data folder. */
export function tempLayout() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-desktop-test-'))
  const userData = path.join(root, 'userData')
  const resources = path.join(root, 'Resources')
  fs.mkdirSync(path.join(resources, 'server'), { recursive: true })
  fs.writeFileSync(path.join(resources, 'server', 'server.js'), '// stand-in for the Next.js server\n')
  return { root, userData, resources, remove: () => fs.rmSync(root, { recursive: true, force: true }) }
}

/** Waits until `check` stops throwing (or returns true). */
export async function eventually(check: () => unknown, timeout = 10_000) {
  const deadline = Date.now() + timeout
  for (;;) {
    try {
      if ((await check()) !== false) return
    } catch (error) {
      if (Date.now() > deadline) throw error
    }
    if (Date.now() > deadline) throw new Error('Timed out waiting for a condition')
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}
