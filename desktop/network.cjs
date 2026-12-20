// Phone access, home network only.
//
// When you turn phone access on, Wallet remembers your router: the hardware (MAC) address of the
// network's default gateway, which macOS and Windows give any app without asking for Location
// access (the Wi-Fi name needs it). From then on Wallet's server stays on 127.0.0.1, and a small relay passes
// connections from the Wi-Fi address to it, only while this computer is on the network with that
// router. On any other network the relay closes, and it opens again when you're back home.
//
// A router address can be faked by someone who sets out to, so this is a guard against leaving
// phone access on when you join another network, not a lock.
const { execFile } = require('node:child_process')
const net = require('node:net')
const os = require('node:os')

function run(command, args) {
  return new Promise(resolve => {
    // PowerShell can take a few seconds to start on Windows.
    const timeout = command === 'powershell.exe' ? 15000 : 3000
    execFile(command, args, { timeout, windowsHide: true }, (error, stdout) => resolve(error ? '' : String(stdout)))
  })
}

// Windows: the IPv4 default route with the lowest total metric, as "gateway|interface name". The
// interface name (such as "Wi-Fi") is the one Node's os.networkInterfaces() uses.
const WINDOWS_ROUTE = [
  'Get-NetRoute -AddressFamily IPv4 -DestinationPrefix 0.0.0.0/0',
  'Sort-Object { $_.RouteMetric + $_.InterfaceMetric }',
  'Select-Object -First 1',
  "ForEach-Object { $_.NextHop + '|' + $_.InterfaceAlias }",
].join(' | ')

/** "a4:2b:b0:1:2:3" -> "a4:2b:b0:01:02:03"; null if it isn't a MAC address. */
function normalizeMac(text) {
  const parts = String(text ?? '').trim().toLowerCase().split(/[:-]/)
  if (parts.length !== 6 || !parts.every(part => /^[0-9a-f]{1,2}$/.test(part))) return null
  const mac = parts.map(part => part.padStart(2, '0')).join(':')
  return mac === '00:00:00:00:00:00' || mac === 'ff:ff:ff:ff:ff:ff' ? null : mac
}

/** The default route's gateway IP and network interface. */
async function defaultRoute(runCommand) {
  if (process.platform === 'darwin') {
    const out = await runCommand('route', ['-n', 'get', 'default'])
    const gateway = /^\s*gateway:\s*(\S+)/m.exec(out)?.[1]
    const iface = /^\s*interface:\s*(\S+)/m.exec(out)?.[1]
    return gateway && iface ? { gateway, iface } : null
  }
  if (process.platform === 'win32') {
    const out = await runCommand('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_ROUTE])
    const [gateway, iface] = out.trim().split('|')
    return gateway && gateway !== '0.0.0.0' && iface ? { gateway, iface } : null
  }
  const out = await runCommand('ip', ['-4', 'route', 'show', 'default'])
  const match = /default via (\S+) dev (\S+)/.exec(out)
  return match ? { gateway: match[1], iface: match[2] } : null
}

/** The gateway's MAC address, from the ARP table. */
async function gatewayMac(gateway, runCommand) {
  if (process.platform === 'darwin') {
    // "? (192.168.1.1) at a4:2b:b0:1:2:3 on en0 ifscope [ethernet]"
    return normalizeMac(/ at ([0-9a-f:]+) /i.exec(await runCommand('arp', ['-n', gateway]))?.[1])
  }
  if (process.platform === 'win32') {
    // "  192.168.1.1           a4-2b-b0-01-02-03     dynamic"
    const out = await runCommand('arp', ['-a', gateway])
    const line = out.split(/\r?\n/).find(text => text.trim().split(/\s+/)[0] === gateway)
    return normalizeMac(line?.trim().split(/\s+/)[1])
  }
  // "192.168.1.1 dev eth0 lladdr a4:2b:b0:01:02:03 REACHABLE"
  return normalizeMac(/lladdr (\S+)/.exec(await runCommand('ip', ['neigh', 'show', gateway]))?.[1])
}

/**
 * The network this computer is on now: its router's MAC address and this computer's IPv4
 * address on that network. Either is null when it can't be found (no network, or not yet).
 */
async function currentNetwork({ runCommand = run, interfaces = os.networkInterfaces() } = {}) {
  const route = await defaultRoute(runCommand)
  if (!route) return { router: null, address: null }
  const address = (interfaces[route.iface] ?? []).find(item => item.family === 'IPv4' && !item.internal)?.address ?? null
  return { router: await gatewayMac(route.gateway, runCommand), address }
}

/**
 * A relay from `address:port` on the network to Wallet's server on 127.0.0.1:`targetPort`.
 * Bytes pass through unchanged, so the server sees the phone's own Host and Origin headers.
 */
function startRelay({ address, port, targetPort }) {
  const sockets = new Set()
  const server = net.createServer(socket => {
    const upstream = net.connect(targetPort, '127.0.0.1')
    for (const side of [socket, upstream]) {
      sockets.add(side)
      side.on('close', () => sockets.delete(side))
      side.on('error', () => {
        socket.destroy()
        upstream.destroy()
      })
    }
    socket.pipe(upstream).pipe(socket)
  })
  const ready = new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, address, () => {
      server.off('error', reject)
      resolve()
    })
  })
  return {
    address,
    ready,
    /** Stops listening and drops open connections, so leaving the network cuts the phone off. */
    close: () =>
      new Promise(resolve => {
        server.close(() => resolve())
        for (const socket of sockets) socket.destroy()
      }),
  }
}

module.exports = { normalizeMac, currentNetwork, startRelay }
