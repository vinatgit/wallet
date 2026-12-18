import { execFileSync } from 'node:child_process'
import os from 'node:os'

// Extra addresses (besides the app's own local address) that may use the login cookie.
// Payload rejects a logged-in request whose Origin isn't on its csrf list, so the address a
// phone opens Wallet at has to be listed here.
//
// - WALLET_TRUSTED_ORIGINS: comma-separated origins, e.g. "http://my-mac.local:47321".
// - WALLET_PHONE_ACCESS=on: also trust this computer's own network addresses (its .local name
//   and its IPv4 addresses) on Wallet's port, so a phone on the same Wi-Fi can log in. The
//   server must also listen on the network (HOSTNAME=0.0.0.0) for the phone to reach it.
export function extraTrustedOrigins(): string[] {
  const fromEnv = (process.env.WALLET_TRUSTED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean)
  return phoneAccessEnabled() ? [...fromEnv, ...localNetworkOrigins()] : fromEnv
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
      if (name) return `${name}.local`
    } catch {
      // Fall back to the OS hostname below.
    }
  }
  const hostname = os.hostname()
  if (!hostname) return undefined
  return hostname.includes('.') ? hostname : `${hostname}.local`
}

function ipv4Addresses(): string[] {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((address) => address && address.family === 'IPv4' && !address.internal)
    .map((address) => address!.address)
}
