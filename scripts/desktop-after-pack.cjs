// electron-builder hook: copies the server gathered by desktop-prepare.mjs into the packaged
// app's Resources/server. (electron-builder's extraResources always leaves out node_modules
// folders, which the server needs.) Runs before the app is signed.
const fs = require('node:fs')
const path = require('node:path')
const { Arch } = require('electron-builder')

/** Removes packages (and links to them) whose name ends in `suffix`, like @libsql/darwin-x64. */
function removePackages(dir, suffix) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    // pnpm's own folders have the version after the name: @libsql+darwin-x64@0.4.7.
    if (entry.name.replace(/(?<=.)@.*$/, '').endsWith(suffix)) fs.rmSync(full, { recursive: true, force: true })
    else if (entry.isDirectory()) removePackages(full, suffix)
  }
}

exports.default = async function afterPack(context) {
  const source = path.join(context.packager.projectDir, 'build', 'desktop-server')
  const resources =
    context.electronPlatformName === 'darwin'
      ? path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
      : path.join(context.appOutDir, 'resources')
  const target = path.join(resources, 'server')
  fs.rmSync(target, { recursive: true, force: true })
  // verbatimSymlinks keeps pnpm's package links relative, so they still resolve inside the app.
  fs.cpSync(source, target, { recursive: true, verbatimSymlinks: true })
  // The release workflow builds the Apple silicon app on an Intel Mac, with native packages
  // installed for both. The app only needs its own.
  if (context.electronPlatformName === 'darwin') {
    const other = { [Arch.arm64]: 'darwin-x64', [Arch.x64]: 'darwin-arm64' }[context.arch]
    const modules = path.join(target, 'node_modules')
    if (other && fs.existsSync(modules)) removePackages(modules, other)
  }
}
