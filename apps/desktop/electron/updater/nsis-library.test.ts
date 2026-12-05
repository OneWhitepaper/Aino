import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'

import electronUpdater from 'electron-updater'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createNsisStrategy } from './nsis-client'
import { NSIS_MANIFEST_DOMAIN } from './nsis-protocol'

// Exercise the locked library's real provider, cache and install paths. Only
// Electron's host adapter, network transport and process launch are replaced.
const require = createRequire(import.meta.url)
const { BaseUpdater } = require('electron-updater/out/BaseUpdater')
const { ElectronAppAdapter } = require('electron-updater/out/ElectronAppAdapter')
const { ElectronHttpExecutor } = require('electron-updater/out/electronHttpExecutor')
const directories: string[] = []

afterEach(async () => {
  vi.restoreAllMocks()
  await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

async function fixture(history?: unknown) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'aino-nsis-library-'))
  directories.push(directory)
  const config = path.join(directory, 'app-update.yml')
  await writeFile(config, 'updaterCacheDirName: aino-nsis-test\n')
  const adapter = ElectronAppAdapter.prototype

  for (const [name, value] of Object.entries({ version: '0.1.6', name: 'Aino fixture', isPackaged: true,
    userDataPath: directory, baseCachePath: directory, appUpdateConfigPath: config })) {
    vi.spyOn(adapter, name, 'get').mockReturnValue(value)
  }

  vi.spyOn(adapter, 'whenReady').mockResolvedValue(undefined)
  let updater: any
  const original = electronUpdater.NsisUpdater.prototype.setFeedURL
  vi.spyOn(electronUpdater.NsisUpdater.prototype, 'setFeedURL').mockImplementation(function (...args) {
    updater = this
    this.logger = null

    return original.apply(this, args)
  })
  const pair = generateKeyPairSync('ed25519')
  const bytes = Buffer.from('MZsynthetic offline installer')
  const now = Date.now()

  const payload = Buffer.from(JSON.stringify({ schema: 1, repository: 'OneWhitepaper/Aino', appId: 'fixture',
    platform: 'win32', arch: 'x64', format: 'nsis', version: '0.1.7', sourceCommit: 'a'.repeat(40),
    claimTag: 'rc.1-v0.1.7', claimObject: 'b'.repeat(40), acceptanceSha256: 'c'.repeat(64),
    issuedAt: now, expiresAt: now + 86_400_000,
    artifact: { url: 'https://updates.example/releases/tag/rc.1-v0.1.7/AinoBundled-0.1.7-win-x64-nsis.exe',
      size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
      sha512: createHash('sha512').update(bytes).digest('base64') } }))

  const envelope = JSON.stringify({ schema: 1, keyId: 'fixture', payload: payload.toString('base64'),
    signature: sign(null, Buffer.concat([Buffer.from(NSIS_MANIFEST_DOMAIN), payload]), pair.privateKey).toString('base64') })

  const transport = vi.spyOn(ElectronHttpExecutor.prototype, 'download').mockImplementation(async (_url, file) => {
    if (typeof file !== 'string') { throw new Error('Expected a native download file path') }
    await writeFile(file, bytes)

    return file
  })

  const spawn = vi.spyOn(BaseUpdater.prototype, 'spawnLog').mockResolvedValue(true)

  const deps = { appVersion: '0.1.6', appId: 'fixture', publicBase: 'https://updates.example',
    keys: { fixture: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString() },
    stateFile: path.join(directory, 'highwater.json'), fetch: vi.fn(async () => new Response(envelope)),
    log: vi.fn(), beforeInstall: vi.fn(), onInstallFailure: vi.fn(), emitProgress: vi.fn(), quit: vi.fn() }

  if (history !== undefined) { await writeFile(deps.stateFile, JSON.stringify(history)) }

  const strategy = createNsisStrategy(deps)

  return { strategy, deps, updater, spawn, transport, bytes }
}

describe('locked NSIS library contract', () => {
  it('downloads through its real custom provider and hands off with native NSIS update arguments', async () => {
    const { strategy, deps, spawn, transport } = await fixture()
    await expect(strategy.check()).resolves.toMatchObject({ latestTag: 'v0.1.7', updateAvailable: true })
    await expect(strategy.apply()).resolves.toMatchObject({ handedOff: true })
    expect(transport).toHaveBeenCalledOnce()
    expect(spawn).toHaveBeenCalledWith(expect.stringMatching(/\.exe$/), ['--updated', '/S', '--force-run'], undefined, undefined)
    expect(deps.quit).toHaveBeenCalledOnce()
    expect(deps.onInstallFailure).not.toHaveBeenCalled()
  })

  it('rejects a corrupted same-process cache hit even when the upstream helper skips hashing', async () => {
    const { strategy, deps, updater, spawn, transport, bytes } = await fixture()
    await strategy.check()
    const [cached] = await updater.downloadUpdate()
    await writeFile(cached, Buffer.alloc(bytes.length))
    await expect(strategy.apply()).rejects.toThrow(/digest/)
    expect(transport).toHaveBeenCalledOnce()
    expect(deps.beforeInstall).not.toHaveBeenCalled()
    expect(spawn).not.toHaveBeenCalled()
  })

  it('restores after the real install path rejects EACCES without an elevated retry or app quit', async () => {
    const { strategy, deps, spawn } = await fixture()
    spawn.mockRejectedValueOnce(Object.assign(new Error('blocked by host'), { code: 'EACCES' }))
    await expect(strategy.apply()).rejects.toThrow(/blocked by host/)
    expect(spawn).toHaveBeenCalledOnce()
    expect(deps.quit).not.toHaveBeenCalled()
    expect(deps.onInstallFailure).toHaveBeenCalledOnce()
  })

  it('preserves replay protection across updater instances and rejects corrupt history', async () => {
    const { strategy, deps } = await fixture()
    await strategy.check()
    const restarted = createNsisStrategy(deps)
    await expect(restarted.check()).resolves.toMatchObject({ latestTag: 'v0.1.7' })
    await writeFile(deps.stateFile, JSON.stringify({ version: '0.1.8', sha256: 'f'.repeat(64) }))
    await expect(createNsisStrategy(deps).check()).rejects.toThrow(/replay/)

    for (const corrupt of [null, false, 0, [], {}]) {
      await writeFile(deps.stateFile, JSON.stringify(corrupt))
      await expect(createNsisStrategy(deps).check()).rejects.toThrow(/history/)
    }
  })
})
