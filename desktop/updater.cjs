// Installs a new Wallet release without the browser, on macOS and Windows.
//
// Windows: the release's installer is downloaded and checked against SHA256SUMS.txt the same way.
// A file Node downloads has no "downloaded from the internet" mark, so SmartScreen doesn't stop
// it. Once Wallet quits, the installer runs silently over the installed copy (keeping your data)
// and, if asked, opens Wallet again. The steps below are the macOS ones.
//
// Wallet is signed ad hoc, so macOS asks you to allow it (Privacy & Security → Open Anyway) when
// it was downloaded by a browser: browsers put a "quarantine" flag on what they download, and
// Gatekeeper checks flagged apps. A file Wallet downloads itself with Node's fetch gets no flag,
// so the copy installed from it opens without asking again. To make sure it is the release's own
// image, its SHA-256 must match the SHA256SUMS.txt published with the release.
//
// Steps: download and verify the image, copy Wallet.app out of it into a temporary folder, check
// its signature and version, then (once Wallet has quit) swap it in for the running app with a
// small shell script and open it again. Any failure before the swap leaves the old app as it is.
const { execFile, spawn } = require('node:child_process')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

/** Runs a command; rejects with its error output. */
function run(command, args) {
  return new Promise((resolve, reject) => {
    execFile(command, args, (error, stdout, stderr) => {
      if (error) reject(new Error(`${path.basename(command)} failed: ${(stderr || error.message).trim()}`))
      else resolve(stdout)
    })
  })
}

/** The SHA-256 listed for `name` in a `shasum -a 256` file, or null. */
function findChecksum(text, name) {
  for (const line of String(text).split('\n')) {
    const match = /^([0-9a-f]{64})\s+\*?(.+?)\s*$/i.exec(line)
    if (match && match[2] === name) return match[1].toLowerCase()
  }
  return null
}

/**
 * Downloads `url` into `dir` as `name`, checking it against the release's checksum file.
 * Returns the downloaded file's path.
 */
async function downloadVerified({ url, sumsURL, name, dir, onProgress = () => {}, fetchImpl = fetch }) {
  const sums = await fetchImpl(sumsURL, { headers: { 'User-Agent': 'Wallet-desktop' } })
  if (!sums.ok) throw new Error(`Couldn’t get the release’s checksums (GitHub answered ${sums.status}).`)
  const expected = findChecksum(await sums.text(), name)
  if (!expected) throw new Error(`The release’s checksums don’t list ${name}.`)

  const response = await fetchImpl(url, { headers: { 'User-Agent': 'Wallet-desktop' } })
  if (!response.ok || !response.body) throw new Error(`Couldn’t download the update (GitHub answered ${response.status}).`)
  const total = Number(response.headers.get('content-length')) || 0
  const file = path.join(dir, name)
  const out = fs.createWriteStream(file, { mode: 0o600 })
  const hash = crypto.createHash('sha256')
  let received = 0
  try {
    for await (const chunk of response.body) {
      hash.update(chunk)
      received += chunk.length
      if (!out.write(chunk)) await new Promise(resolve => out.once('drain', resolve))
      if (total) onProgress(Math.min(received / total, 1))
    }
  } finally {
    await new Promise(resolve => out.end(resolve))
  }
  if (hash.digest('hex') !== expected) {
    fs.rmSync(file, { force: true })
    throw new Error('The downloaded update doesn’t match the release’s checksum, so it wasn’t installed.')
  }
  return file
}

/** The .app bundle the running app is in (from its executable's path), or null. */
function appBundlePath(execPath) {
  const bundle = path.resolve(execPath, '..', '..', '..')
  return bundle.endsWith('.app') && path.basename(path.dirname(execPath)) === 'MacOS' ? bundle : null
}

/**
 * Why Wallet can't replace `bundle` itself, or null if it can. It must be writable, along with the
 * folder it's in, and not on a read-only disk (such as the opened disk image) or a translocated
 * copy that macOS made of an app opened straight from Downloads.
 */
function cannotReplace(bundle) {
  if (bundle.includes('/AppTranslocation/')) return 'macOS is running Wallet from a temporary copy. Move Wallet into Applications first.'
  try {
    fs.accessSync(path.dirname(bundle), fs.constants.W_OK)
    fs.accessSync(bundle, fs.constants.W_OK)
    return null
  } catch {
    return `Wallet doesn’t have permission to replace itself in ${path.dirname(bundle)}.`
  }
}

/**
 * Copies Wallet.app out of the downloaded disk image into `dir`, and checks its signature and that
 * it is `version`. Returns the copied app's path.
 */
async function prepareUpdate({ dmg, dir, version, runCommand = run }) {
  const mountPoint = path.join(dir, 'mount')
  const staged = path.join(dir, 'Wallet.app')
  fs.mkdirSync(mountPoint, { recursive: true })
  await runCommand('hdiutil', ['attach', dmg, '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', mountPoint])
  try {
    const source = path.join(mountPoint, 'Wallet.app')
    if (!fs.existsSync(source)) throw new Error('The update’s disk image has no Wallet.app.')
    await runCommand('ditto', [source, staged])
  } finally {
    await runCommand('hdiutil', ['detach', mountPoint, '-force']).catch(() => {})
  }
  await runCommand('codesign', ['--verify', '--deep', staged])
  const found = String(await runCommand('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', path.join(staged, 'Contents', 'Info.plist')])).trim()
  if (found !== version) throw new Error(`The update is version ${found || 'unknown'}, not ${version}.`)
  return staged
}

// Waits (up to a minute) for Wallet to quit, swaps the new app in, puts the old one back if
// copying fails, and opens Wallet again if asked.
const INSTALL_SCRIPT = `#!/bin/sh
pid="$1"; staged="$2"; bundle="$3"; dir="$4"; relaunch="$5"
tries=0
while kill -0 "$pid" 2>/dev/null && [ "$tries" -lt 300 ]; do sleep 0.2; tries=$((tries + 1)); done
echo "$(date): installing $staged over $bundle"
old="$bundle.old-$$"
if mv "$bundle" "$old"; then
  if ditto "$staged" "$bundle"; then
    rm -rf "$old"
    echo "installed"
  else
    echo "copy failed; keeping the old version"
    rm -rf "$bundle"
    mv "$old" "$bundle"
  fi
else
  echo "couldn't move the old version aside; nothing changed"
fi
rm -rf "$dir"
if [ "$relaunch" = 1 ]; then open "$bundle"; fi
`

/**
 * Starts the script that installs `staged` over `bundle` once process `pid` has quit. It runs on
 * its own, so it keeps going after Wallet quits. Its output goes to `logFile`.
 */
function launchInstaller({ staged, bundle, dir, pid, relaunch, logFile }) {
  const script = path.join(dir, 'install.sh')
  fs.writeFileSync(script, INSTALL_SCRIPT, { mode: 0o700 })
  fs.mkdirSync(path.dirname(logFile), { recursive: true })
  const log = fs.openSync(logFile, 'a')
  const child = spawn('/bin/sh', [script, String(pid), staged, bundle, dir, relaunch ? '1' : '0'], { detached: true, stdio: ['ignore', log, log] })
  child.unref()
  fs.closeSync(log)
  return child
}

/**
 * Windows: starts the downloaded installer silently, on its own so it keeps going after Wallet
 * quits. /S is a silent install, --updated keeps the existing shortcuts, and --force-run opens
 * Wallet when it's done. The installer waits for (or closes) the running Wallet itself.
 */
function launchWindowsInstaller({ installer, relaunch, logFile, spawnImpl = spawn }) {
  const args = ['/S', '--updated', ...(relaunch ? ['--force-run'] : [])]
  try {
    fs.mkdirSync(path.dirname(logFile), { recursive: true })
    fs.appendFileSync(logFile, `${new Date().toISOString()}: running ${installer} ${args.join(' ')}\n`)
  } catch {
    // The log is only for troubleshooting.
  }
  const child = spawnImpl(installer, args, { detached: true, stdio: 'ignore', windowsHide: true })
  child.unref()
  return child
}

/** Removes update downloads left in `tmpDir` by earlier runs (on Windows the installer stays). */
function removeOldDownloads(tmpDir) {
  try {
    for (const name of fs.readdirSync(tmpDir)) {
      if (name.startsWith('wallet-update-')) fs.rmSync(path.join(tmpDir, name), { recursive: true, force: true })
    }
  } catch {
    // Nothing to tidy.
  }
}

module.exports = { findChecksum, downloadVerified, appBundlePath, cannotReplace, prepareUpdate, launchInstaller, launchWindowsInstaller, removeOldDownloads, INSTALL_SCRIPT }
