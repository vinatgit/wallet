import os from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The module remembers whether it has logged the phone address, so each test loads a fresh copy.
async function load() {
  vi.resetModules()
  return import('@/lib/trusted-origins')
}

describe('extraTrustedOrigins', () => {
  beforeEach(() => {
    vi.spyOn(os, 'hostname').mockReturnValue('test-laptop')
    vi.spyOn(os, 'networkInterfaces').mockReturnValue({
      lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true } as os.NetworkInterfaceInfo],
      en0: [
        { address: '192.168.1.20', family: 'IPv4', internal: false } as os.NetworkInterfaceInfo,
        { address: 'fe80::1', family: 'IPv6', internal: false } as os.NetworkInterfaceInfo,
      ],
    })
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('trusts nothing extra by default', async () => {
    vi.stubEnv('WALLET_TRUSTED_ORIGINS', '')
    vi.stubEnv('WALLET_PHONE_ACCESS', '')
    const { extraTrustedOrigins } = await load()
    expect(extraTrustedOrigins()).toEqual([])
  })

  it('reads WALLET_TRUSTED_ORIGINS, trimming spaces and trailing slashes', async () => {
    vi.stubEnv('WALLET_TRUSTED_ORIGINS', ' http://a.example:1/ , ,http://b.example// ')
    vi.stubEnv('WALLET_PHONE_ACCESS', 'off')
    const { extraTrustedOrigins } = await load()
    expect(extraTrustedOrigins()).toEqual(['http://a.example:1', 'http://b.example'])
  })

  it.runIf(process.platform !== 'darwin')('with phone access on, also trusts this computer\'s .local name and IPv4 addresses on Wallet\'s port', async () => {
    vi.stubEnv('WALLET_TRUSTED_ORIGINS', 'http://x.example')
    vi.stubEnv('WALLET_PHONE_ACCESS', 'ON')
    vi.stubEnv('WALLET_PORT', '47321')
    const { extraTrustedOrigins } = await load()
    expect(extraTrustedOrigins()).toEqual(['http://x.example', 'http://test-laptop.local:47321', 'http://192.168.1.20:47321'])
    // The address to open on the phone is logged once.
    extraTrustedOrigins()
    expect(console.log).toHaveBeenCalledTimes(1)
    expect(console.log).toHaveBeenCalledWith('Phone access is on. On a phone on the same Wi-Fi, open http://test-laptop.local:47321')
  })

  it.runIf(process.platform !== 'darwin')('leaves out port 80 and keeps hostnames that already have a domain', async () => {
    vi.mocked(os.hostname).mockReturnValue('laptop.home.arpa')
    vi.stubEnv('WALLET_PHONE_ACCESS', 'true')
    vi.stubEnv('WALLET_PORT', '80')
    const { extraTrustedOrigins } = await load()
    expect(extraTrustedOrigins()).toEqual(['http://laptop.home.arpa', 'http://192.168.1.20'])
  })

  it.runIf(process.platform !== 'darwin')('falls back to PORT, then 3000', async () => {
    vi.stubEnv('WALLET_PHONE_ACCESS', '1')
    vi.stubEnv('WALLET_PORT', '')
    vi.stubEnv('PORT', '')
    let { extraTrustedOrigins } = await load()
    expect(extraTrustedOrigins()).toContain('http://192.168.1.20:3000')
    vi.stubEnv('PORT', '4000')
    ;({ extraTrustedOrigins } = await load())
    expect(extraTrustedOrigins()).toContain('http://192.168.1.20:4000')
  })
})
