import { EventEmitter } from 'node:events'

import { describe, expect, it, vi } from 'vitest'

import { NsisStrategy } from './nsis'
import type { NsisManifest } from './nsis-protocol'

function fixture() {
  const events: string[] = []
  const emitter = new EventEmitter()
  const target = { version: '0.1.7', artifact: { sha256: 'a'.repeat(64) } } as NsisManifest

  const deps = {
    appVersion: '0.1.6',
    updater: Object.assign(emitter, {
      checkForUpdates: vi.fn(async () => ({ isUpdateAvailable: true, updateInfo: { version: '0.1.7' } })),
      downloadUpdate: vi.fn(async () => { events.push('download');

 return ['update.exe'] }),
      quitAndInstall: vi.fn(() => { events.push('install') })
    }),
    target: () => target,
    verify: vi.fn(async () => { events.push('verify') }),
    revalidate: vi.fn(async () => { events.push('fresh') }),
    beforeInstall: vi.fn(async () => { events.push('stop') }),
    onInstallFailure: vi.fn(async () => { events.push('restore') }),
    emitProgress: vi.fn()
  }

  return { deps, events, strategy: new NsisStrategy(deps) }
}

describe('Windows NSIS in-app update', () => {
  it('verifies downloaded and cached bytes and a fresh authenticated target before stopping the backend', async () => {
    const { deps, events, strategy } = fixture()
    await expect(strategy.check()).resolves.toMatchObject({ updateAvailable: true, mechanism: 'electron-updater', latestTag: 'v0.1.7' })
    await expect(strategy.apply()).resolves.toMatchObject({ ok: true, handedOff: true })
    expect(events).toEqual(['download', 'verify', 'fresh', 'stop', 'verify', 'fresh', 'install'])
    expect(deps.updater.quitAndInstall).toHaveBeenCalledWith(true, true)
    expect(deps.updater.listenerCount('download-progress')).toBe(0)
  })

  it('leaves OLD running when a download, digest or refreshed target fails', async () => {
    for (const stage of ['downloadUpdate', 'verify', 'revalidate']) {
      const { deps, strategy } = fixture()
      const operation = stage === 'downloadUpdate' ? deps.updater.downloadUpdate : deps[stage]
      operation.mockRejectedValueOnce(new Error(stage))
      await expect(strategy.apply()).rejects.toThrow(stage)
      expect(deps.beforeInstall).not.toHaveBeenCalled()
      expect(deps.updater.quitAndInstall).not.toHaveBeenCalled()
      expect(deps.updater.listenerCount('download-progress')).toBe(0)
    }
  })

  it('requires another check when the displayed target changes before apply', async () => {
    const { deps, strategy } = fixture()
    let target = deps.target()
    deps.target = () => target
    await strategy.check()
    target = { ...target, version: '0.1.8' }
    deps.updater.checkForUpdates.mockResolvedValue({ isUpdateAvailable: true, updateInfo: { version: '0.1.8' } })
    await expect(strategy.apply()).rejects.toThrow(/target changed/)
    expect(deps.updater.downloadUpdate).not.toHaveBeenCalled()
    expect(deps.beforeInstall).not.toHaveBeenCalled()
    await expect(strategy.check()).resolves.toMatchObject({ latestTag: 'v0.1.8' })
    await expect(strategy.apply()).resolves.toMatchObject({ handedOff: true })
  })

  it('restores OLD when authorization expires during teardown or final file validation', async () => {
    for (const stage of ['stop', 'verify']) {
      const { deps, strategy } = fixture()
      let expired = false

      if (stage === 'stop') {
        deps.beforeInstall.mockImplementation(async () => { expired = true })
      } else {
        deps.verify.mockImplementationOnce(async () => undefined)
          .mockImplementationOnce(async () => { expired = true })
      }

      deps.revalidate.mockImplementation(async () => {
        if (expired) { throw new Error('Expired NSIS manifest') }
      })
      await expect(strategy.apply()).rejects.toThrow(/Expired/)
      expect(deps.updater.quitAndInstall).not.toHaveBeenCalled()
      expect(deps.onInstallFailure).toHaveBeenCalledOnce()
    }
  })

  it('recovers the backend on an install error and never installs a mismatched or older version', async () => {
    const { deps, strategy } = fixture()
    deps.updater.quitAndInstall.mockImplementationOnce(() => { throw new Error('launch failed') })
    await expect(strategy.apply()).rejects.toThrow('launch failed')
    expect(deps.onInstallFailure).toHaveBeenCalledOnce()
    deps.updater.checkForUpdates.mockResolvedValueOnce({ isUpdateAvailable: true, updateInfo: { version: '0.1.5' } })
    await expect(strategy.apply()).rejects.toThrow(/version/)
    expect(deps.updater.downloadUpdate).toHaveBeenCalledTimes(1)
  })

  it('does not install when up to date and serializes check/apply while work is pending', async () => {
    const { deps, strategy } = fixture()
    deps.updater.checkForUpdates.mockResolvedValueOnce({ isUpdateAvailable: false, updateInfo: { version: '0.1.7' } })
    await expect(strategy.apply()).resolves.toMatchObject({ ok: true })
    expect(deps.beforeInstall).not.toHaveBeenCalled()
    let release: (files: string[]) => void
    deps.updater.downloadUpdate.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
    const pending = strategy.apply()
    await vi.waitFor(() => expect(deps.updater.downloadUpdate).toHaveBeenCalledOnce())
    await expect(strategy.apply()).rejects.toThrow(/progress/)
    await expect(strategy.check()).rejects.toThrow(/progress/)
    release!(['update.exe'])
    await pending
    await expect(strategy.apply()).rejects.toThrow(/progress/)
  })
})
