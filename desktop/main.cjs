// Wallet desktop app: starts the Next.js server inside Electron, on this computer only
// (127.0.0.1), and shows it in a window. With phone access on, it also relays connections from
// your home network to it (network.cjs). Your data lives in a data folder outside the app:
// by default the operating system's per-user app data folder (on macOS,
// ~/Library/Application Support/Wallet), or another folder chosen with File > Choose Data Folder.
const { app, BrowserWindow, Menu, Tray, clipboard, dialog, ipcMain, nativeImage, powerMonitor, safeStorage, shell, systemPreferences, utilityProcess } = require('electron')
const { execFileSync } = require('node:child_process')
const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const network = require('./network.cjs')
const { trayIconPNG } = require('./tray-icon.cjs')
const updater = require('./updater.cjs')

// The port Wallet tries first. A fixed port keeps the address stable (the phone's home screen
// icon points at it); if another program has it, any free port is used instead.
const PREFERRED_PORT = 47321
const READY_TIMEOUT_MS = 120_000

app.setName('Wallet')

// Chromium's own files (cache, cookies) go in a subfolder of the app's folder, so the data
// folder holds only Wallet's data.
const appFolder = app.getPath('userData')
app.setPath('sessionData', path.join(appFolder, 'Browser'))
const configFile = path.join(appFolder, 'config.json')

let mainWindow = null
let server = null
let serverURL = null
let quitting = false

// ---------- Settings and the data folder ----------

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(configFile, 'utf8'))
  } catch {
    return {}
  }
}

function writeConfig(config) {
  fs.mkdirSync(appFolder, { recursive: true })
  fs.writeFileSync(configFile, JSON.stringify(config, null, 2) + '\n')
}

/** The data folder: WALLET_DATA_DIR if set, then the one chosen in the menu, then the default. */
function dataFolder() {
  return process.env.WALLET_DATA_DIR || readConfig().dataDir || appFolder
}

function dataPaths(dir) {
  return {
    dir,
    db: path.join(dir, 'wallet.db'),
    uploads: path.join(dir, 'uploads'),
    // Named from when Wallet used Payload; kept so existing data folders keep their sessions.
    secret: path.join(dir, 'payload-secret'),
    logs: path.join(dir, 'logs'),
    backups: path.join(dir, 'backups'),
  }
}

// ---------- Version and backups ----------

// The commit this copy was built from, written into desktop/package.json by the Desktop release
// workflow (missing when you build it yourself).
const buildCommit = (() => {
  try {
    const commit = require('./package.json').commit
    return typeof commit === 'string' && /^[0-9a-f]{7,40}$/.test(commit) ? commit : null
  } catch {
    return null
  }
})()

/** "1.3.3-beta.7 (a1b2c3d)", or just the version when the commit isn't known. */
function versionLabel() {
  return buildCommit ? `${app.getVersion()} (${buildCommit.slice(0, 7)})` : app.getVersion()
}

function showAbout() {
  dialog.showMessageBox({ type: 'info', message: 'Wallet', detail: `Version ${versionLabel()}`, buttons: ['OK'] })
}

const BACKUPS_KEPT = 5

/**
 * The first time a new version starts, before its server (and any database changes it brings)
 * runs, copies wallet.db into backups/, named with the version it came from, and keeps only the
 * newest few. To go back, quit Wallet and copy a backup over wallet.db.
 */
function backUpAfterUpdate(paths) {
  const config = readConfig()
  const current = app.getVersion()
  const previous = typeof config.lastVersion === 'string' ? config.lastVersion : null
  // Nothing to protect yet on a first launch.
  if (previous === current || !fs.existsSync(paths.db)) return
  try {
    // Before this feature there was no lastVersion, so the first launch with it backs up too.
    {
      fs.mkdirSync(paths.backups, { recursive: true })
      const date = new Date().toISOString().slice(0, 10)
      const safe = (previous ?? `before-${current}`).replace(/[^0-9A-Za-z.-]/g, '')
      let name = `wallet-${safe}-${date}.db`
      for (let n = 2; fs.existsSync(path.join(paths.backups, name)); n++) name = `wallet-${safe}-${date}-${n}.db`
      fs.copyFileSync(paths.db, path.join(paths.backups, name), fs.constants.COPYFILE_EXCL)
      for (const suffix of ['-wal', '-shm']) {
        if (fs.existsSync(paths.db + suffix)) fs.copyFileSync(paths.db + suffix, path.join(paths.backups, name + suffix))
      }
      pruneBackups(paths.backups)
    }
  } catch (error) {
    // A failed backup shouldn't stop Wallet from opening; it's noted in the server log.
    fs.mkdirSync(paths.logs, { recursive: true })
    fs.appendFileSync(path.join(paths.logs, 'server.log'), `Backup before ${current} failed: ${error.message}\n`)
  }
  writeConfig({ ...readConfig(), lastVersion: current })
}

/**
 * Deletes all but the newest BACKUPS_KEPT backups (and their -wal/-shm files). That includes the
 * copies the server saves before changing the database (src/db/migrate.ts), also named wallet-….
 */
function pruneBackups(dir) {
  const backups = fs.readdirSync(dir)
    .filter(name => /^wallet-.*\.db$/.test(name))
    .map(name => ({ name, time: fs.statSync(path.join(dir, name)).mtimeMs }))
    .sort((a, b) => b.time - a.time || b.name.localeCompare(a.name))
  for (const { name } of backups.slice(BACKUPS_KEPT)) {
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(path.join(dir, name + suffix), { force: true })
  }
}

function showBackups() {
  const dir = dataPaths(dataFolder()).backups
  fs.mkdirSync(dir, { recursive: true })
  shell.openPath(dir)
}

/** The secret that signs logins, created on first launch and kept with the data. */
function loadSecret(file) {
  try {
    const secret = fs.readFileSync(file, 'utf8').trim()
    if (secret) return secret
  } catch {
    // Not created yet.
  }
  const secret = crypto.randomBytes(32).toString('hex')
  fs.writeFileSync(file, secret + '\n', { mode: 0o600 })
  return secret
}

// ---------- Phone access (same Wi-Fi) ----------

// Phone access works only on the network it was turned on from (network.cjs): Wallet remembers
// that network's router, and relays connections from the Wi-Fi to its server only while this
// computer is on it. Settings from older versions without a remembered router count as off.
//
// The whole feature is hidden unless WALLET_PHONE_ACCESS_FEATURE=on, because phone access over
// plain HTTP isn't worth it for most people (no password autofill, no encryption). With the flag
// off, the File menu has no phone items and a phone access setting saved earlier is ignored (but
// kept, so turning the flag back on restores it).
const NETWORK_CHECK_MS = 30_000

function phoneAccessFeature() {
  return ['on', '1', 'true', 'yes'].includes((process.env.WALLET_PHONE_ACCESS_FEATURE || '').toLowerCase())
}

function phoneAccess() {
  if (!phoneAccessFeature()) return false
  const config = readConfig()
  return config.phoneAccess === true && typeof config.homeRouter === 'string'
}

let relay = null // the open relay, while on the home network
let relayChange = Promise.resolve()
let networkTimer = null

/** "on" (relaying on the home network), "away" (on another network or none), or "off". */
function phoneAccessState() {
  if (!phoneAccess()) return 'off'
  return relay ? 'on' : 'away'
}

/** Opens or closes the relay to match the current network. */
function syncPhoneAccess() {
  relayChange = relayChange.then(async () => {
    let wanted = null
    if (phoneAccess() && serverURL) {
      const current = await network.currentNetwork()
      if (current.router && current.router === readConfig().homeRouter && current.address) wanted = current.address
    }
    if (relay && relay.address !== wanted) {
      await relay.close()
      relay = null
    }
    if (wanted && !relay) {
      const port = Number(new URL(serverURL).port)
      const started = network.startRelay({ address: wanted, port, targetPort: port })
      try {
        await started.ready
        relay = started
      } catch {
        // The address went away, or the port is taken on it; try again at the next check.
      }
    }
    updatePhoneAccessIndicators()
  }).catch(() => {})
  return relayChange
}

/** Stops watching the network and closes the relay, when Wallet quits. */
function stopPhoneAccess() {
  if (networkTimer) clearInterval(networkTimer)
  networkTimer = null
  relayChange = relayChange.then(async () => {
    if (relay) await relay.close()
    relay = null
  }).catch(() => {})
  return relayChange
}

function watchNetwork() {
  if (networkTimer) return
  networkTimer = setInterval(() => syncPhoneAccess(), Number(process.env.WALLET_NETWORK_CHECK_MS) || NETWORK_CHECK_MS)
  networkTimer.unref?.()
  // A Mac that wakes up may be somewhere else.
  powerMonitor?.on?.('resume', () => syncPhoneAccess())
}

/** The address a phone on the same Wi-Fi opens, such as http://your-mac.local:47321. */
function phoneAddress() {
  if (!serverURL) return null
  const port = new URL(serverURL).port
  let host = null
  if (process.platform === 'darwin') {
    try {
      host = execFileSync('scutil', ['--get', 'LocalHostName'], { encoding: 'utf8', timeout: 2000 }).trim()
    } catch {
      // Fall back to the OS hostname.
    }
  }
  host = (host || os.hostname()).toLowerCase()
  if (!host.includes('.')) host += '.local'
  return `http://${host}:${port}`
}

function showPhoneAddress() {
  const address = phoneAddress()
  const ip = relay ? `http://${relay.address}:${new URL(serverURL).port}` : null
  const away = phoneAccessState() === 'away'
  dialog.showMessageBox(mainWindow ?? undefined, {
    type: 'info',
    message: address ? `On your phone, open ${address}` : 'Wallet is still starting.',
    detail: [
      away ? 'This computer isn’t on your home network right now, so your phone can’t reach Wallet until you’re back.' : 'Your phone must be on the same Wi-Fi as this computer.',
      'Open the address in Safari, sign in, then tap Share > Add to Home Screen.',
      ip ? `If the name doesn’t load, use ${ip}.` : '',
    ].filter(Boolean).join(' '),
    buttons: ['Copy Address', 'OK'],
    defaultId: 1,
  }).then(({ response }) => {
    if (response === 0 && address) clipboard.writeText(address)
  })
}

async function togglePhoneAccess() {
  if (phoneAccess()) {
    const { homeRouter, ...rest } = readConfig()
    writeConfig({ ...rest, phoneAccess: false })
    await syncPhoneAccess()
    buildMenu()
    return
  }
  const current = await network.currentNetwork()
  if (!current.router || !current.address) {
    await dialog.showMessageBox(mainWindow ?? undefined, {
      type: 'warning',
      message: 'Wallet couldn’t identify this network',
      detail: 'Phone access is tied to the network you turn it on from, by its router. Connect this computer to your home Wi-Fi and try again.',
      buttons: ['OK'],
    })
    buildMenu()
    return
  }
  const { response } = await dialog.showMessageBox(mainWindow ?? undefined, {
    type: 'warning',
    message: 'Let your phone open Wallet on this network?',
    detail: [
      'Only turn this on at home. Wallet will remember this network’s router and accept connections only while this computer is on it. On any other network it stops by itself.',
      'The connection isn’t encrypted: anyone who can see traffic on this network could capture your Wallet password. Any device on it can also reach Wallet’s sign-in page.',
      'If macOS asks whether Wallet may accept incoming connections, choose Allow.',
    ].join('\n\n'),
    buttons: ['Cancel', 'Turn On'],
    defaultId: 0,
    cancelId: 0,
  })
  if (response !== 1) {
    buildMenu()
    return
  }
  writeConfig({ ...readConfig(), phoneAccess: true, homeRouter: current.router })
  await syncPhoneAccess()
  buildMenu()
  showPhoneAddress()
}

// ---------- Menu bar icon ----------
//
// While phone access is on, Wallet shows an icon in the menu bar (the tray on Windows and Linux),
// and closing the window leaves it running there so your phone can still reach it. Quit from the
// icon's menu or with Wallet > Quit.

let tray = null

function phoneAccessLabel() {
  return { on: 'Phone Access: On (Home Network)', away: 'Phone Access: Paused (Not on Home Network)', off: 'Phone Access: Off' }[phoneAccessState()]
}

function showWindow() {
  if (!mainWindow) {
    if (!serverURL) return
    mainWindow = createWindow()
    mainWindow.loadURL(serverURL)
  } else {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  }
  app.dock?.show()
}

let shownState = null

/** Shows, updates or removes the menu bar icon, and updates the File menu, when the state changes. */
function updatePhoneAccessIndicators() {
  const state = phoneAccessState()
  if (state === shownState) return
  shownState = state
  if (state !== 'off') {
    if (!tray) {
      const icon = nativeImage.createFromBuffer(trayIconPNG(), { scaleFactor: 2 })
      icon.setTemplateImage?.(true)
      tray = new Tray(icon)
    }
    tray.setToolTip(`Wallet: ${phoneAccessLabel().replace('Phone Access: ', 'phone access ').toLowerCase()}`)
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Wallet', click: () => showWindow() },
      { type: 'separator' },
      { label: phoneAccessLabel(), enabled: false },
      { label: 'Phone Address…', click: () => showPhoneAddress() },
      { label: 'Turn Off Phone Access', click: () => togglePhoneAccess() },
      { type: 'separator' },
      { label: 'Quit Wallet', click: () => quitApp() },
    ]))
  } else if (tray) {
    tray.destroy()
    tray = null
    // With the icon gone, nothing would be left to reopen Wallet from.
    if (!mainWindow) quitApp()
  }
  buildMenu()
}

// ---------- The server ----------

function serverFolder() {
  // Packaged: copied into the app's Resources. `pnpm desktop`: built by scripts/desktop-prepare.mjs.
  return app.isPackaged ? path.join(process.resourcesPath, 'server') : path.join(__dirname, '..', 'build', 'desktop-server')
}

function canListen(port) {
  return new Promise(resolve => {
    const probe = net.createServer()
    probe.once('error', () => resolve(false))
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)))
  })
}

async function choosePort() {
  if (await canListen(PREFERRED_PORT)) return PREFERRED_PORT
  return new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })
}

function startServer(paths, port) {
  const folder = serverFolder()
  const entry = path.join(folder, 'server.js')
  if (!fs.existsSync(entry)) throw new Error(`The Wallet server isn't built (${entry} is missing). Run pnpm desktop:build.`)

  fs.mkdirSync(paths.uploads, { recursive: true })
  fs.mkdirSync(paths.logs, { recursive: true })
  const log = fs.createWriteStream(path.join(paths.logs, 'server.log'), { flags: 'a' })
  log.write(`\n--- Wallet started ${new Date().toISOString()} on port ${port} ---\n`)

  const url = `http://127.0.0.1:${port}`
  const child = utilityProcess.fork(entry, [], {
    cwd: folder,
    serviceName: 'Wallet server',
    stdio: 'pipe',
    env: {
      ...process.env,
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
      // The server only ever listens on this computer. Phone access relays to it (network.cjs).
      HOSTNAME: '127.0.0.1',
      WALLET_PHONE_ACCESS: 'off',
      PORT: String(port),
      WALLET_PORT: String(port),
      WALLET_URL: url,
      DATABASE_URI: pathToFileURL(paths.db).href,
      WALLET_UPLOADS_DIR: paths.uploads,
      WALLET_SECRET: loadSecret(paths.secret),
      // Shown at the bottom of the account menu.
      WALLET_VERSION: versionLabel(),
    },
  })
  child.stdout?.pipe(log, { end: false })
  child.stderr?.pipe(log, { end: false })
  child.on('message', message => answerServer(child, message))
  child.on('exit', code => {
    log.end(`--- Wallet server exited with code ${code} ---\n`)
    if (server === child) server = null
    if (!quitting) serverStopped(paths, code)
  })
  return { child, url }
}

// Bank sync encrypts your Plaid keys and bank access with a key of its own (src/lib/secrets.ts).
// That key is kept here, encrypted with safeStorage (as for Touch ID below), which only this
// computer can undo. So a copy of your data, wherever it ends up, can't be used to reach your banks.
// It's made the first time the server needs it, so the Keychain isn't touched before that.
const secretsKeyFile = () => path.join(app.getPath('userData'), 'bank-key')

function secretsKey(create) {
  // On Linux without a keyring, Electron would only pretend to encrypt.
  if (!safeStorage.isEncryptionAvailable() || (process.platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text')) {
    throw new Error('This computer has no keychain that Wallet can use to keep your keys safe.')
  }
  const file = secretsKeyFile()
  const exists = fs.existsSync(file)
  if (exists) {
    let key = ''
    try {
      key = safeStorage.decryptString(fs.readFileSync(file))
    } catch {
      // Reported below. The file is kept: it may be readable again once the Keychain allows it.
    }
    if (/^[0-9a-f]{64}$/.test(key)) return key
    if (!create) throw new Error('This computer can’t read your saved Plaid keys. If its keychain asked about Wallet, restart Wallet and choose Always Allow.')
    // You're entering your keys again. The old key is set aside, in case the keychain had only refused.
    fs.renameSync(file, `${file}-old`)
  }
  if (!create) throw new Error('Your Plaid keys were saved on another computer, so this one can’t read them.')
  const key = crypto.randomBytes(32).toString('hex')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, safeStorage.encryptString(key), { mode: 0o600 })
  return key
}

/** Answers the server's request for that key. Only the server process can ask. */
function answerServer(child, message) {
  if (message?.type !== 'secrets-key') return
  const answer = { type: 'secrets-key', id: message.id }
  try {
    child.postMessage({ ...answer, key: secretsKey(message.create === true) })
  } catch (error) {
    child.postMessage({ ...answer, error: error.message })
  }
}

function stopServer() {
  const child = server
  server = null
  if (!child) return Promise.resolve()
  return new Promise(resolve => {
    const timer = setTimeout(resolve, 5000)
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
    child.kill()
  })
}

/**
 * Waits until the server answers /api/health. The server brings the database up to date before
 * it answers anything (src/instrumentation.ts), so the first page opens without a long pause.
 */
async function waitUntilReady(url) {
  const deadline = Date.now() + READY_TIMEOUT_MS
  while (Date.now() < deadline) {
    if (!server) throw new Error('The Wallet server stopped while starting.')
    const status = await new Promise(resolve => {
      const req = http.get(`${url}/api/health`, res => {
        res.resume()
        resolve(res.statusCode)
      })
      req.on('error', () => resolve(0))
      req.setTimeout(30_000, () => req.destroy())
    })
    if (status && status < 500) return
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  throw new Error('The Wallet server took too long to start.')
}

async function serverStopped(paths, code) {
  const logFile = path.join(paths.logs, 'server.log')
  const { response } = await dialog.showMessageBox({
    type: 'error',
    message: 'Wallet stopped unexpectedly.',
    detail: `The server exited with code ${code}. Details are in ${logFile}.`,
    buttons: ['Restart Wallet', 'Show Log', 'Quit'],
    defaultId: 0,
  })
  if (response === 1) shell.showItemInFolder(logFile)
  if (response === 0) {
    app.relaunch()
  }
  quitApp()
}

// ---------- The window ----------

const loadingPage = `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html>
<meta name="color-scheme" content="light dark">
<body style="margin:0;height:100vh;display:grid;place-items:center;font:15px -apple-system,system-ui,sans-serif;color:#667">
<p>Starting Wallet…</p></body>`)}`

function isAppURL(target) {
  try {
    return serverURL !== null && new URL(target).origin === new URL(serverURL).origin
  } catch {
    return false
  }
}

function openExternally(target) {
  if (/^https?:|^mailto:/i.test(target)) shell.openExternal(target)
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 380,
    minHeight: 500,
    title: 'Wallet',
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.cjs') },
  })
  win.once('ready-to-show', () => win.show())
  // Only Wallet's own pages open in the window; other links go to your browser.
  win.webContents.on('will-navigate', (event, target) => {
    if (!isAppURL(target) && !target.startsWith('data:')) {
      event.preventDefault()
      openExternally(target)
    }
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAppURL(url)) win.loadURL(url)
    else openExternally(url)
    return { action: 'deny' }
  })
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })
  win.loadURL(loadingPage)
  return win
}

// ---------- Touch ID sign-in ----------
//
// After you sign in with your password, Wallet can save that sign-in for Touch ID. It is encrypted
// with safeStorage, whose key macOS keeps in your login Keychain ("Wallet Safe Storage"), and
// stored in this Mac's app folder (not the data folder, which may be synced to other computers).
// Touch ID must be passed before it is decrypted. Only Wallet's own pages can ask for it.

let stagedLogin = null

const touchIdFile = () => path.join(app.getPath('userData'), 'touch-id-login')

function touchIdAvailable() {
  try {
    // canPromptTouchID only exists on macOS; elsewhere this throws and Touch ID stays off.
    return systemPreferences.canPromptTouchID() && safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

function readSavedLogin() {
  try {
    const login = JSON.parse(safeStorage.decryptString(fs.readFileSync(touchIdFile())))
    return typeof login.email === 'string' && typeof login.password === 'string' ? login : null
  } catch {
    return null
  }
}

function forgetSavedLogin() {
  stagedLogin = null
  fs.rmSync(touchIdFile(), { force: true })
}

function handleFromApp(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isAppURL(event.senderFrame?.url ?? '')) throw new Error('Not allowed')
    return handler(...args)
  })
}

function registerTouchId() {
  handleFromApp('touch-id:status', () => {
    const available = touchIdAvailable()
    return { available, savedEmail: available ? readSavedLogin()?.email ?? null : null }
  })
  handleFromApp('touch-id:unlock', async () => {
    if (!touchIdAvailable()) return null
    const login = readSavedLogin()
    if (!login) return null
    try {
      await systemPreferences.promptTouchID('sign in to Wallet')
    } catch {
      return null
    }
    return login
  })
  handleFromApp('touch-id:stage', (email, password) => {
    stagedLogin = touchIdAvailable() && email && password ? { email, password } : null
  })
  handleFromApp('touch-id:commit', () => {
    if (!stagedLogin) return false
    fs.mkdirSync(path.dirname(touchIdFile()), { recursive: true })
    fs.writeFileSync(touchIdFile(), safeStorage.encryptString(JSON.stringify(stagedLogin)), { mode: 0o600 })
    stagedLogin = null
    return true
  })
  handleFromApp('touch-id:discard', () => {
    stagedLogin = null
  })
  handleFromApp('touch-id:forget', () => forgetSavedLogin())
}

async function forgetTouchIdFromMenu() {
  const saved = fs.existsSync(touchIdFile())
  if (saved) forgetSavedLogin()
  await dialog.showMessageBox(mainWindow ?? undefined, {
    type: 'info',
    message: saved ? 'Touch ID sign-in removed' : 'No Touch ID sign-in is saved',
    detail: 'Next time you sign in with your password, Wallet will offer to save it for Touch ID again.',
  })
}

// ---------- Updates ----------
//
// Wallet asks GitHub for the latest release when it starts, every few hours, and from Check for
// Updates…. If that is newer, it offers to install it: on macOS it downloads and verifies the disk
// image itself and swaps the new app in (updater.cjs), which avoids macOS asking you to allow the
// app again. If that isn't possible, it opens the download in your browser instead. Your data is
// outside the app either way.

const RELEASES_REPO = 'vinatgit/wallet'
const UPDATE_TIMEOUT_MS = 15_000
// While Wallet stays open it checks again this often (WALLET_UPDATE_INTERVAL_MS overrides it).
const UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000

/** Where to ask for the latest release. WALLET_UPDATE_URL=off turns checking off. */
function latestReleaseURL() {
  return process.env.WALLET_UPDATE_URL || `https://api.github.com/repos/${RELEASES_REPO}/releases/latest`
}

/** Where to list recent releases, betas included (the latest-release address without /latest). */
function releasesListURL() {
  return `${latestReleaseURL().replace(/\/latest\/?$/, '')}?per_page=30`
}

// Beta updates: every merge to main publishes a GitHub pre-release such as v1.3.3-beta.7, which
// GitHub's "latest release" (and so everyone else's update check) leaves out. With Receive Beta
// Updates on, Wallet looks at those too. A beta counts as older than the release of the same
// number, so 1.3.3 replaces 1.3.3-beta.7 by itself.
function betaUpdates() {
  return readConfig().betaUpdates === true
}

/** "v1.2.3" -> [1, 2, 3, Infinity]; "1.2.3-beta.4" -> [1, 2, 3, 4]; null when it's neither. */
function parseVersion(text) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$/.exec(String(text ?? '').trim())
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] === undefined ? Infinity : Number(match[4])]
}

function isBeta(version) {
  const parsed = parseVersion(version)
  return Boolean(parsed && parsed[3] !== Infinity)
}

function isNewer(candidate, current) {
  const a = parseVersion(candidate)
  const b = parseVersion(current)
  if (!a || !b) return false
  for (let i = 0; i < 4; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}

async function fetchJSON(url) {
  const response = await fetch(url, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Wallet-desktop' },
    signal: AbortSignal.timeout(UPDATE_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
  return response.json()
}

/**
 * The release to offer: the latest release, or with beta updates on the newest of the recent
 * releases, betas included. Returns its version and where to download it (this computer's
 * installer if listed).
 */
async function latestRelease() {
  let release
  if (betaUpdates()) {
    const list = await fetchJSON(releasesListURL())
    const candidates = (Array.isArray(list) ? list : []).filter(item => !item?.draft && parseVersion(item?.tag_name))
    release = candidates.reduce((best, item) => (!best || isNewer(item.tag_name, best.tag_name) ? item : best), null)
    if (!release) throw new Error('GitHub listed no releases with a version number')
  } else {
    release = await fetchJSON(latestReleaseURL())
  }
  const version = String(release.tag_name ?? '').replace(/^v/, '')
  if (!parseVersion(version)) throw new Error('The latest release has no version number')
  const assetURL = name => {
    const url = (release.assets ?? []).find(item => item.name === name)?.browser_download_url
    return typeof url === 'string' && url.startsWith('https://') ? url : null
  }
  const dmgName = `Wallet-${process.arch}.dmg`
  const dmg = assetURL(dmgName)
  const exeName = `Wallet-Setup-${process.arch}.exe`
  const exe = assetURL(exeName)
  // Windows downloads its installer; macOS (and anything else) the disk image.
  const installer = process.platform === 'win32' ? exe : dmg
  const page = typeof release.html_url === 'string' && release.html_url.startsWith('https://') ? release.html_url : null
  return { version, download: installer ?? page, page, dmg, dmgName, exe, exeName, sums: assetURL('SHA256SUMS.txt') }
}

/** Turns beta updates on or off from the menu. Turning them on checks right away. */
async function toggleBetaUpdates() {
  const on = !betaUpdates()
  writeConfig({ ...readConfig(), betaUpdates: on })
  buildMenu()
  if (on) return checkForUpdate({ manual: true })
  if (isBeta(app.getVersion())) {
    await dialog.showMessageBox({
      type: 'info',
      message: 'Beta updates are off',
      detail: `You keep this beta (${app.getVersion()}) until the next release is out, then Wallet offers that as usual.`,
      buttons: ['OK'],
    })
  }
}

let checkingForUpdate = false
// The version already offered since Wallet started, so the regular checks ask only once about it.
let offeredVersion = null

/**
 * Looks for a newer release. At startup and on the regular checks (manual false) it stays quiet
 * unless there is one you haven't skipped or already been offered; from the menu it always says
 * what it found.
 */
async function checkForUpdate({ manual = false } = {}) {
  if (checkingForUpdate) return
  if (!manual && (!app.isPackaged || latestReleaseURL() === 'off')) return
  checkingForUpdate = true
  try {
    const current = app.getVersion()
    let latest
    try {
      latest = await latestRelease()
    } catch (error) {
      if (manual) await dialog.showMessageBox({ type: 'warning', message: 'Couldn’t check for updates', detail: `${error.message}. Check your internet connection and try again.`, buttons: ['OK'] })
      return
    }
    if (!isNewer(latest.version, current)) {
      if (manual) await dialog.showMessageBox({ type: 'info', message: 'Wallet is up to date', detail: `You have the latest version, ${current}.`, buttons: ['OK'] })
      return
    }
    if (!manual && (readConfig().skippedVersion === latest.version || offeredVersion === latest.version)) return
    offeredVersion = latest.version
    const { response } = await dialog.showMessageBox({
      type: 'info',
      message: `Wallet ${latest.version} is available`,
      detail: `You have ${current}. Your data stays where it is.`,
      buttons: [canInstallItself(latest) ? 'Install' : 'Download', 'Later', 'Skip This Version'],
      defaultId: 0,
      cancelId: 1,
    })
    if (response === 0) await installUpdate(latest)
    if (response === 2) writeConfig({ ...readConfig(), skippedVersion: latest.version })
  } finally {
    checkingForUpdate = false
  }
}

// An update ready to swap in when Wallet quits: { staged, bundle, dir, relaunch }.
let pendingInstall = null

/** Whether Wallet can install this release itself (otherwise the browser downloads it). */
function canInstallItself(latest) {
  if (!app.isPackaged || !latest.sums) return false
  if (process.platform === 'darwin') return Boolean(latest.dmg)
  if (process.platform === 'win32') return Boolean(latest.exe)
  return false
}

function downloadInBrowser(latest) {
  if (latest.download) shell.openExternal(latest.download)
}

/** Downloads, verifies and prepares the release, then restarts into it (now or at quit). */
async function installUpdate(latest) {
  if (!canInstallItself(latest)) return downloadInBrowser(latest)
  const fallback = async reason => {
    const { response } = await dialog.showMessageBox({
      type: 'warning',
      message: 'Wallet couldn’t install the update itself',
      detail: `${reason}\n\nDownload it in your browser instead? Then ${process.platform === 'win32' ? 'run the installer' : 'open it and drag Wallet into Applications'}.`,
      buttons: ['Download in Browser', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
    })
    if (response === 0) downloadInBrowser(latest)
  }
  if (process.platform === 'win32') return installWindowsUpdate(latest, fallback)
  const bundle = updater.appBundlePath(process.execPath)
  if (!bundle) return fallback('Wallet isn’t running from an app.')
  const problem = updater.cannotReplace(bundle)
  if (problem) return fallback(problem)

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-update-'))
  let staged
  try {
    mainWindow?.setProgressBar(0)
    const dmg = await updater.downloadVerified({ url: latest.dmg, sumsURL: latest.sums, name: latest.dmgName, dir, onProgress: fraction => mainWindow?.setProgressBar(fraction) })
    staged = await updater.prepareUpdate({ dmg, dir, version: latest.version })
    fs.rmSync(dmg, { force: true })
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true })
    return fallback(error.message)
  } finally {
    mainWindow?.setProgressBar(-1)
  }

  const relaunch = await askToRestart(latest)
  pendingInstall = { staged, bundle, dir, relaunch }
  if (relaunch) quitApp()
}

/** Asks whether to restart into the downloaded update now (true) or at the next quit. */
async function askToRestart(latest) {
  const { response } = await dialog.showMessageBox({
    type: 'info',
    message: `Wallet ${latest.version} is ready to install`,
    detail: 'Wallet will quit, replace itself with the new version and open again. Your data stays where it is. If you choose Later, it installs the next time you quit Wallet.',
    buttons: ['Restart Now', 'Later'],
    defaultId: 0,
    cancelId: 1,
  })
  return response === 0
}

/** Windows: downloads and verifies the installer, which runs silently when Wallet quits. */
async function installWindowsUpdate(latest, fallback) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-update-'))
  let installer
  try {
    mainWindow?.setProgressBar(0)
    installer = await updater.downloadVerified({ url: latest.exe, sumsURL: latest.sums, name: latest.exeName, dir, onProgress: fraction => mainWindow?.setProgressBar(fraction) })
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true })
    return fallback(error.message)
  } finally {
    mainWindow?.setProgressBar(-1)
  }
  const relaunch = await askToRestart(latest)
  pendingInstall = { installer, relaunch }
  if (relaunch) quitApp()
}

/** Starts swapping in a prepared update; it finishes after Wallet has quit. */
function runPendingInstall() {
  if (!pendingInstall) return
  const install = pendingInstall
  pendingInstall = null
  const logFile = path.join(appFolder, 'logs', 'update.log')
  try {
    if (install.installer) updater.launchWindowsInstaller({ installer: install.installer, relaunch: install.relaunch, logFile })
    else updater.launchInstaller({ ...install, pid: process.pid, logFile })
  } catch {
    // The old version stays; the update is offered again next launch.
  }
}

/** Checks at launch, then every few hours while Wallet is open. */
function startUpdateChecks() {
  // Downloads from an update that has since been installed (or abandoned).
  if (app.isPackaged) updater.removeOldDownloads(os.tmpdir())
  checkForUpdate().catch(() => {})
  const interval = Number(process.env.WALLET_UPDATE_INTERVAL_MS) || UPDATE_INTERVAL_MS
  setInterval(() => checkForUpdate().catch(() => {}), interval).unref?.()
}

// ---------- Menu ----------

async function chooseDataFolder() {
  const current = dataFolder()
  const result = await dialog.showOpenDialog(mainWindow ?? undefined, {
    title: 'Choose Data Folder',
    message: 'Choose the folder where Wallet keeps your database and statements.',
    defaultPath: current,
    properties: ['openDirectory', 'createDirectory'],
  })
  const chosen = result.filePaths[0]
  if (result.canceled || !chosen || path.resolve(chosen) === path.resolve(current)) return

  const to = dataPaths(chosen)
  const from = dataPaths(current)
  let copy = false
  if (fs.existsSync(to.db)) {
    const { response } = await dialog.showMessageBox(mainWindow ?? undefined, {
      type: 'question',
      message: 'That folder already has Wallet data.',
      detail: 'Wallet will restart and use the data in that folder. Your current data folder is left as it is.',
      buttons: ['Use That Folder', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
    })
    if (response === 1) return
  } else if (fs.existsSync(from.db)) {
    const { response } = await dialog.showMessageBox(mainWindow ?? undefined, {
      type: 'question',
      message: 'Copy your data to the new folder?',
      detail: 'Copy brings your database, uploaded statements and login secret along. The old folder is left as it is, so you can delete it yourself once you have checked the new one.',
      buttons: ['Copy Data', 'Start Empty', 'Cancel'],
      defaultId: 0,
      cancelId: 2,
    })
    if (response === 2) return
    copy = response === 0
  }

  quitting = true
  await stopServer()
  try {
    if (copy) {
      fs.mkdirSync(to.dir, { recursive: true })
      fs.copyFileSync(from.db, to.db, fs.constants.COPYFILE_EXCL)
      if (fs.existsSync(from.uploads)) fs.cpSync(from.uploads, to.uploads, { recursive: true, errorOnExist: false, force: false })
      if (fs.existsSync(from.secret)) fs.copyFileSync(from.secret, to.secret, fs.constants.COPYFILE_EXCL)
    }
    writeConfig({ ...readConfig(), dataDir: chosen })
  } catch (error) {
    dialog.showErrorBox('Wallet couldn’t switch data folders', `${error.message}\n\nWallet will keep using ${current}.`)
  }
  app.relaunch()
  app.exit(0)
}

function buildMenu() {
  const isMac = process.platform === 'darwin'
  const template = [
    ...(isMac
      ? [{
          label: app.name,
          submenu: [
            { role: 'about' },
            { label: 'Check for Updates…', click: () => checkForUpdate({ manual: true }) },
            { label: 'Receive Beta Updates', type: 'checkbox', checked: betaUpdates(), click: () => toggleBetaUpdates() },
            { type: 'separator' },
            { role: 'services' },
            { type: 'separator' },
            { role: 'hide' },
            { role: 'hideOthers' },
            { role: 'unhide' },
            { type: 'separator' },
            { role: 'quit' },
          ],
        }]
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'Open Data Folder', click: () => shell.openPath(dataFolder()) },
        { label: 'Choose Data Folder…', click: () => chooseDataFolder() },
        { label: 'Show Backups', click: () => showBackups() },
        { type: 'separator' },
        { label: 'Open in Browser', click: () => serverURL && shell.openExternal(serverURL) },
        { type: 'separator', visible: phoneAccessFeature() },
        { label: 'Allow Access from Phone (Home Wi-Fi)', type: 'checkbox', checked: phoneAccess(), visible: phoneAccessFeature(), click: () => togglePhoneAccess() },
        { label: phoneAccessLabel(), enabled: false, visible: phoneAccess() },
        { label: 'Phone Address…', enabled: phoneAccess(), visible: phoneAccessFeature(), click: () => showPhoneAddress() },
        { type: 'separator' },
        { label: 'Forget Touch ID Sign-in', visible: isMac, click: () => forgetTouchIdFromMenu() },
        { type: 'separator', visible: isMac },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { label: 'Dashboard', accelerator: 'CmdOrCtrl+1', click: () => serverURL && mainWindow?.loadURL(serverURL) },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
    ...(isMac
      ? []
      : [{
          label: 'Help',
          submenu: [
            { label: 'Check for Updates…', click: () => checkForUpdate({ manual: true }) },
            { label: 'Receive Beta Updates', type: 'checkbox', checked: betaUpdates(), click: () => toggleBetaUpdates() },
            { type: 'separator' },
            { label: 'About Wallet', click: () => showAbout() },
          ],
        }]),
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

// ---------- Startup and shutdown ----------

function quitApp() {
  quitting = true
  app.quit()
}

async function launch() {
  // About Wallet (macOS) shows the version and the commit it was built from.
  app.setAboutPanelOptions?.({ applicationVersion: app.getVersion(), version: buildCommit ? buildCommit.slice(0, 7) : '' })
  registerTouchId()
  buildMenu()
  mainWindow = createWindow()
  const paths = dataPaths(dataFolder())
  try {
    fs.mkdirSync(paths.dir, { recursive: true })
    backUpAfterUpdate(paths)
    const port = await choosePort()
    const started = startServer(paths, port)
    server = started.child
    serverURL = started.url
    await waitUntilReady(serverURL)
    if (mainWindow) await mainWindow.loadURL(serverURL)
    if (phoneAccessFeature()) {
      watchNetwork()
      await syncPhoneAccess()
    }
    startUpdateChecks()
  } catch (error) {
    if (quitting) return
    quitting = true
    dialog.showErrorBox('Wallet couldn’t start', `${error.message}\n\nData folder: ${paths.dir}\nLog: ${path.join(paths.logs, 'server.log')}`)
    app.quit()
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => showWindow())
  app.whenReady().then(launch)
  // On macOS, clicking the Dock icon with no window open brings the window back.
  app.on('activate', () => {
    if (!mainWindow && serverURL) showWindow()
  })
  // Closing the window quits Wallet (and stops its server), unless phone access is on: then
  // Wallet keeps running from its menu bar icon.
  app.on('window-all-closed', () => {
    if (tray && !quitting) app.dock?.hide()
    else quitApp()
  })
  app.on('before-quit', () => {
    quitting = true
    runPendingInstall()
  })
  app.on('will-quit', event => {
    if (!server && !networkTimer && !relay) return
    event.preventDefault()
    stopPhoneAccess().then(stopServer).then(() => app.quit())
  })
}
