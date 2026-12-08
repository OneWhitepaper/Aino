import { describe, expect, it, vi } from 'vitest'

const factories = vi.hoisted(() => ({ mac: vi.fn(), channelMac: vi.fn(), nsis: vi.fn() }))
vi.mock('./mac-client', () => ({ createMacStrategy: factories.mac, createChannelMacStrategy: factories.channelMac }))
vi.mock('./nsis-client', () => ({ createNsisStrategy: factories.nsis }))

import type { InstallStamp } from '../install-stamp'

import { createPackagedElectronStrategy, type ElectronClientDeps } from './electron-client'

function fixture(platform: string): ElectronClientDeps {
  return { platform, arch: 'x64', stamp: { windowsInstaller: 'nsis', payload: 'bundled' } as InstallStamp,
    appVersion: '0.1.7', userData: '/fixture', feedBaseUrl: 'https://custom.example', fetch,
    log: vi.fn(), emitProgress: vi.fn(), beforeInstall: vi.fn(), onInstallFailure: vi.fn(), quit: vi.fn() }
}

describe('packaged Electron updater routing', () => {
  it('requires the exact Windows NSIS format and architecture', () => {
    const deps = fixture('win32')
    createPackagedElectronStrategy(deps)
    expect(factories.nsis).toHaveBeenCalledWith(expect.objectContaining({ appVersion: '0.1.7',
      publicBase: 'https://cdn.petoi.cn', appId: 'com.ablankpaper.aino-bundled' }))
    expect(() => createPackagedElectronStrategy({ ...deps, arch: 'arm64' })).toThrow(/x64/)
    expect(() => createPackagedElectronStrategy({ ...deps, stamp: null })).toThrow(/NSIS/)
    expect(() => createPackagedElectronStrategy({ ...deps, target: {} as ElectronClientDeps['target'] })).toThrow(/NSIS/)
    expect(() => createPackagedElectronStrategy(fixture('linux'))).toThrow(/Unsupported/)
  })

  it('preserves the existing Mac feed and channel factories', () => {
    const deps = fixture('darwin')
    createPackagedElectronStrategy(deps)
    expect(factories.mac).toHaveBeenCalledWith(expect.objectContaining({ feedBaseUrl: deps.feedBaseUrl, light: false, channel: 'stable' }))
    const target = {} as NonNullable<ElectronClientDeps['target']>
    createPackagedElectronStrategy({ ...deps, target })
    expect(factories.channelMac).toHaveBeenCalledWith(expect.objectContaining({ feedBaseUrl: deps.feedBaseUrl }), target)
  })
})
