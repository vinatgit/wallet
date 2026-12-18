// electron-builder hook: copies the server gathered by desktop-prepare.mjs into the packaged
// app's Resources/server. (electron-builder's extraResources always leaves out node_modules
// folders, which the server needs.) Runs before the app is signed.
const fs = require('node:fs')
const path = require('node:path')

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
}
