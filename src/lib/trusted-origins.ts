import { execFileSync } from 'node:child_process'

// Extra addresses (besides the app's own local address) that may use the login cookie.
// Payload rejects a logged-in request whose Origin isn't on its csrf list, so the phone's
// Tailscale address (https://<mac>.<tailnet>.ts.net) has to be listed here.
//
// - WALLET_TRUSTED_ORIGINS: comma-separated origins, e.g. "https://my-mac.tail1234.ts.net".
// - The Tailscale address of this computer is added automatically when the Tailscale CLI
//   answers. Set WALLET_TAILSCALE=off to skip that.
export function extraTrustedOrigins(): string[] {
  const fromEnv = (process.env.WALLET_TRUSTED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean)
  const tailscale = process.env.WALLET_TAILSCALE === 'off' ? undefined : tailscaleOrigin()
  return tailscale ? [...fromEnv, tailscale] : fromEnv
}

// The Mac App Store and standalone Tailscale apps don't put the CLI on PATH.
const TAILSCALE_CLIS = ['tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale']

// https://<this machine's MagicDNS name>, as served by `tailscale serve`, or undefined if
// Tailscale isn't installed, isn't running, or has no MagicDNS name.
function tailscaleOrigin(): string | undefined {
  for (const cli of TAILSCALE_CLIS) {
    try {
      const out = execFileSync(cli, ['status', '--json', '--peers=false'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 2000,
      })
      const dnsName = JSON.parse(out)?.Self?.DNSName
      if (typeof dnsName === 'string' && dnsName.length > 1) return `https://${dnsName.replace(/\.$/, '')}`
    } catch {
      // Not installed or not running: try the next location.
    }
  }
  return undefined
}
