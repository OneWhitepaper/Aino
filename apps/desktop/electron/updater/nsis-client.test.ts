import { EventEmitter } from 'node:events'

import { beforeEach, describe, expect, it, vi } from 'vitest'

const native = vi.hoisted(() => ({ instances: [] as any[], spawn: vi.fn(), quit: vi.fn() }))
vi.mock('electron-updater', () => ({ default: {
  Provider: class { constructor(_runtime: unknown) {} },
  NsisUpdater: class extends EventEmitter {
    quitAndInstallCalled = false
    installerPath = 'update.exe'
    config: any
    constructor() { super(); native.instances.push(this) }
    setFeedURL(value: any) { this.config = value }
    async spawnLog(...args: unknown[]) { return native.spawn(...args) }
    install() { this.quitAndInstallCalled = true; this.spawnLog('update.exe', []).catch(error => this.emit('error', error));

 return true }
  }
} }))

import { createNsisStrategy } from './nsis-client'

beforeEach(() => { native.instances.length = 0; native.spawn.mockReset(); native.quit.mockReset() })

describe('NSIS native updater factory', () => {
  const deps = () => ({ appVersion: '0.1.6', appId: 'test', publicBase: 'https://updates.example', keys: {},
    stateFile: '', fetch, beforeInstall: vi.fn(), onInstallFailure: vi.fn(), emitProgress: vi.fn(), log: vi.fn(), quit: native.quit })

  it('selects only a verified custom provider and prevents background installs, web packages and downgrades', () => {
    createNsisStrategy(deps())
    const instance = native.instances[0]
    expect(instance.config.provider).toBe('custom')
    expect(instance.autoDownload).toBe(false)
    expect(instance.autoInstallOnAppQuit).toBe(false)
    expect(instance.allowDowngrade).toBe(false)
    expect(instance.disableWebInstaller).toBe(true)
    expect(instance.forceDevUpdateConfig).not.toBe(true)
  })

  it('quits only after the installer process was successfully started', async () => {
    createNsisStrategy(deps())
    const instance = native.instances[0]
    let resolve: (ok: boolean) => void
    native.spawn.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const pending = instance.installAndWait()
    await Promise.resolve()
    expect(native.quit).not.toHaveBeenCalled()
    resolve!(true)
    await pending
    expect(native.quit).toHaveBeenCalledOnce()
  })

  it('reports process launch failure without quitting or automatically retrying with elevation', async () => {
    createNsisStrategy(deps())
    const instance = native.instances[0]
    native.spawn.mockRejectedValueOnce(Object.assign(new Error('blocked'), { code: 'EACCES' }))
    await expect(instance.installAndWait()).rejects.toThrow(/blocked/)
    expect(instance.quitAndInstallCalled).toBe(false)
    expect(native.spawn).toHaveBeenCalledOnce()
    expect(native.quit).not.toHaveBeenCalled()
  })
})
