import { createRequire } from 'node:module'
import path from 'node:path'
import { expect, it, vi } from 'vitest'

// desktop/preload.cjs: what Wallet's pages get as window.walletDesktop.

it('exposes only the Touch ID calls, each forwarded to the main process', async () => {
  const file = path.resolve(import.meta.dirname, '..', '..', 'desktop', 'preload.cjs')
  const require = createRequire(file)
  const exposed: Record<string, unknown> = {}
  const invoke = vi.fn(async () => 'answer')
  const electronPath = require.resolve('electron')
  require.cache[electronPath] = {
    id: electronPath, filename: electronPath, loaded: true,
    exports: { contextBridge: { exposeInMainWorld: (key: string, api: unknown) => { exposed[key] = api } }, ipcRenderer: { invoke } },
  } as NodeJS.Module
  try {
    require(file)
  } finally {
    delete require.cache[electronPath]
    delete require.cache[file]
  }

  expect(Object.keys(exposed)).toEqual(['walletDesktop'])
  const { touchId } = exposed.walletDesktop as { touchId: Record<string, (...args: unknown[]) => Promise<unknown>> }
  expect(Object.keys(touchId).sort()).toEqual(['commit', 'discard', 'forget', 'stage', 'status', 'unlock'])
  expect(await touchId.status()).toBe('answer')
  await touchId.stage('a@b.c', 12345)
  expect(invoke).toHaveBeenLastCalledWith('touch-id:stage', 'a@b.c', '12345')
  for (const name of ['unlock', 'commit', 'discard', 'forget']) {
    await touchId[name]()
    expect(invoke).toHaveBeenLastCalledWith(`touch-id:${name}`)
  }
})
