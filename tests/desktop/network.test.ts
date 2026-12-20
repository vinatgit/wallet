import { createRequire } from 'node:module'
import { afterEach, describe, expect, it } from 'vitest'

// desktop/network.cjs (identifying the home network) and desktop/tray-icon.cjs.

const require = createRequire(import.meta.url)
const network = require('../../desktop/network.cjs') as {
  normalizeMac: (text: string) => string | null
  currentNetwork: (options: { runCommand: (command: string, args: string[]) => Promise<string>; interfaces: Record<string, Array<{ family: string; internal: boolean; address: string }>> }) => Promise<{ router: string | null; address: string | null }>
}
const { trayIconPNG } = require('../../desktop/tray-icon.cjs') as { trayIconPNG: () => Buffer }

const realPlatform = process.platform
const setPlatform = (value: string) => Object.defineProperty(process, 'platform', { value, configurable: true })
afterEach(() => setPlatform(realPlatform))

const interfaces = {
  lo0: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }],
  en0: [
    { family: 'IPv6', internal: false, address: 'fe80::1' },
    { family: 'IPv4', internal: false, address: '192.168.1.23' },
  ],
}

describe('normalizeMac', () => {
  it('pads macOS\'s short form and rejects non-addresses', () => {
    expect(network.normalizeMac('a4:2b:b0:1:2:3')).toBe('a4:2b:b0:01:02:03')
    expect(network.normalizeMac('A4-2B-B0-01-02-03')).toBe('a4:2b:b0:01:02:03')
    expect(network.normalizeMac('(incomplete)')).toBeNull()
    expect(network.normalizeMac('ff:ff:ff:ff:ff:ff')).toBeNull()
    expect(network.normalizeMac('')).toBeNull()
  })
})

describe('currentNetwork', () => {
  it('on macOS, reads the default gateway with route and its address with arp', async () => {
    setPlatform('darwin')
    const runCommand = async (command: string, args: string[]) => {
      if (command === 'route') return '   route to: default\ndestination: default\n    gateway: 192.168.1.1\n  interface: en0\n'
      if (command === 'arp' && args.includes('192.168.1.1')) return '? (192.168.1.1) at a4:2b:b0:1:2:3 on en0 ifscope [ethernet]\n'
      return ''
    }
    expect(await network.currentNetwork({ runCommand, interfaces })).toEqual({ router: 'a4:2b:b0:01:02:03', address: '192.168.1.23' })
  })

  it('on Linux, uses ip route and ip neigh', async () => {
    setPlatform('linux')
    const runCommand = async (command: string, args: string[]) => {
      if (args.includes('route')) return 'default via 192.168.1.1 dev en0 proto dhcp metric 600\n'
      if (args.includes('neigh')) return '192.168.1.1 dev en0 lladdr a4:2b:b0:01:02:03 REACHABLE\n'
      return ''
    }
    expect(await network.currentNetwork({ runCommand, interfaces })).toEqual({ router: 'a4:2b:b0:01:02:03', address: '192.168.1.23' })
  })

  it('on Windows, asks PowerShell for the default route and arp for the router', async () => {
    setPlatform('win32')
    const wifi = { 'Wi-Fi': [{ family: 'IPv4', internal: false, address: '192.168.1.23' }] }
    const runCommand = async (command: string, args: string[]) => {
      if (command === 'powershell.exe') return '192.168.1.1|Wi-Fi\r\n'
      if (command === 'arp' && args.includes('192.168.1.1'))
        return '\r\nInterface: 192.168.1.23 --- 0x5\r\n  Internet Address      Physical Address      Type\r\n  192.168.1.10          11-22-33-44-55-66     dynamic\r\n  192.168.1.1           a4-2b-b0-01-02-03     dynamic\r\n'
      return ''
    }
    expect(await network.currentNetwork({ runCommand, interfaces: wifi })).toEqual({ router: 'a4:2b:b0:01:02:03', address: '192.168.1.23' })
    expect(await network.currentNetwork({ runCommand: async () => '', interfaces: wifi })).toEqual({ router: null, address: null })
  })

  it('reports nothing without a network, or before the router has answered', async () => {
    setPlatform('darwin')
    expect(await network.currentNetwork({ runCommand: async () => '', interfaces })).toEqual({ router: null, address: null })
    const incomplete = async (command: string) =>
      command === 'route' ? 'gateway: 192.168.1.1\ninterface: en0\n' : '? (192.168.1.1) at (incomplete) on en0 ifscope [ethernet]\n'
    expect(await network.currentNetwork({ runCommand: incomplete, interfaces })).toEqual({ router: null, address: '192.168.1.23' })
  })
})

describe('the menu bar icon', () => {
  it('is a 32×32 RGBA PNG with something drawn', () => {
    const png = trayIconPNG()
    expect(png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true)
    expect(png.subarray(12, 16).toString()).toBe('IHDR')
    expect(png.readUInt32BE(16)).toBe(32)
    expect(png.readUInt32BE(20)).toBe(32)
    expect(png[25]).toBe(6) // RGBA
    expect(png.length).toBeGreaterThan(100)
  })
})
