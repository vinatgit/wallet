import { execFileSync } from 'node:child_process'
import os from 'node:os'

// The addresses a phone on the same Wi-Fi can open Wallet at, when phone access is on
// (WALLET_PHONE_ACCESS=on, set by the desktop app's menu): this computer's .local name and its
// IPv4 addresses, on Wallet's port. The server must also listen on the network (HOSTNAME=0.0.0.0).
// Logged once at startup so you know which address to open.
export function phoneAddresses(): string[] {
  return phoneAccessEnabled() ? localNetworkOrigins() : []
}

function phoneAccessEnabled(): boolean {
  return ['on', '1', 'true', 'yes'].includes((process.env.WALLET_PHONE_ACCESS || '').toLowerCase())
}

let loggedAddress = false

// http://<name>.local:<port> and http://<ip>:<port> for each IPv4 address on the network.
function localNetworkOrigins(): string[] {
  const port = process.env.WALLET_PORT || process.env.PORT || '3000'
  const portSuffix = port === '80' ? '' : `:${port}`
  const hosts = [localHostName(), ...ipv4Addresses()].filter((host): host is string => Boolean(host))
  const origins = hosts.map((host) => `http://${host}${portSuffix}`)
  if (origins.length && !loggedAddress) {
    loggedAddress = true
    console.log(`Phone access is on. On a phone on the same Wi-Fi, open ${origins[0]}`)
  }
  return origins
}

// The name other devices on the network resolve over Bonjour, e.g. "Vinayaks-MacBook.local".
// On macOS this is the "Local hostname" in System Settings > General > Sharing.
function localHostName(): string | undefined {
  if (process.platform === 'darwin') {
    try {
      const name = execFileSync('scutil', ['--get', 'LocalHostName'], { encoding: 'utf8', timeout: 2000 }).trim()
      // Lowercase, as browsers show it (e.g. vinayaks-macbook.local).
      if (name) return `${name.toLowerCase()}.local`
    } catch {
      // Fall back to the OS hostname below.
    }
  }
  const hostname = os.hostname()
  if (!hostname) return undefined
  const lower = hostname.toLowerCase()
  return lower.includes('.') ? lower : `${lower}.local`
}

function ipv4Addresses(): string[] {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((address) => address && address.family === 'IPv4' && !address.internal)
    .map((address) => address!.address)
}
