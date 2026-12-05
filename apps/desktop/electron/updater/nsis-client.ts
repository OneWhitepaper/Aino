import type { StdioOptions } from 'node:child_process'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'

import electronUpdater, { type ResolvedUpdateFileInfo, type UpdateInfo } from 'electron-updater'
import type { ProviderRuntimeOptions } from 'electron-updater/out/providers/Provider'

import { NsisStrategy, type NsisStrategyDeps } from './nsis'
import { NsisFeed, type NsisHighWater } from './nsis-feed'
import { verifyNsisDownload } from './nsis-protocol'

export interface NsisClientDeps extends Pick<NsisStrategyDeps, 'appVersion' | 'beforeInstall' | 'onInstallFailure' | 'emitProgress'> {
  publicBase: string
  appId: string
  keys: Record<string, string>
  stateFile: string
  fetch: typeof fetch
  log(message: string): void
  quit(): void
}

/** BaseUpdater quits immediately after doInstall, before its asynchronous spawn
 * can fail. Await that same native spawn before quitting, with no elevated retry. */
class ConfirmedNsisUpdater extends electronUpdater.NsisUpdater {
  private started?: Promise<boolean>
  private installError?: Error

  constructor(private readonly quitApp: () => void) {
    super()
    this.on('error', (error: Error): void => { this.installError = error })
  }

  protected override spawnLog(cmd: string, args?: string[], env?: NodeJS.ProcessEnv, stdio?: StdioOptions): Promise<boolean> {
    this.started = super.spawnLog(cmd, args, env, stdio).catch((error: Error): never => {
      // The NSIS target is per-user. Permission failures must surface rather
      // than switching to a differently privileged installation implicitly.
      throw new Error(`Unable to start the Aino installer: ${error.message}`)
    })

    return this.started
  }

  async installAndWait(): Promise<void> {
    this.started = undefined
    this.installError = undefined

    try {
      if (!this.install(true, true) || !this.started) {throw this.installError ?? new Error('The NSIS installer was not started')}
      await this.started
      this.quitApp()
    } catch (error) {
      this.quitAndInstallCalled = false
      throw error
    }
  }
}

function updateInfo(feed: NsisFeed): UpdateInfo {
  const target = feed.target()

  return { version: target.version, releaseDate: new Date(target.issuedAt).toISOString(),
    files: [{ url: target.artifact.url, sha512: target.artifact.sha512, size: target.artifact.size }],
    path: target.artifact.url, sha512: target.artifact.sha512 }
}

async function readHighWater(file: string): Promise<NsisHighWater | null> {
  try {
    const value: unknown = JSON.parse(await readFile(file, 'utf8'))

    if (!value || typeof value !== 'object' || Array.isArray(value)
      || !('version' in value) || typeof value.version !== 'string'
      || !('sha256' in value) || typeof value.sha256 !== 'string'
      || Object.keys(value).length !== 2) { throw new Error('Invalid NSIS update history') }

    return { version: value.version, sha256: value.sha256 }
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {return null}
    throw error
  }
}

async function writeHighWater(file: string, state: NsisHighWater): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
  const temporary = `${file}.tmp`
  await writeFile(temporary, JSON.stringify(state), { mode: 0o600 })
  await rename(temporary, file)
}

export function createNsisStrategy(deps: NsisClientDeps): NsisStrategy {
  const feed = new NsisFeed({ ...deps, now: Date.now,
    readState: () => readHighWater(deps.stateFile), writeState: state => writeHighWater(deps.stateFile, state) })

  const updater = new ConfirmedNsisUpdater(deps.quit)
  updater.autoDownload = false
  updater.autoInstallOnAppQuit = false
  updater.autoRunAppAfterInstall = true
  updater.allowPrerelease = false
  updater.allowDowngrade = false
  updater.disableWebInstaller = true
  // The first implementation uses full-byte downloads; all bytes are pinned by
  // authenticated metadata. Enable differential transfers only after native proof.
  updater.disableDifferentialDownload = true
  updater.on('error', (error: Error): void => deps.log(`Windows NSIS updater: ${error.message}`))

  class AuthenticatedProvider extends electronUpdater.Provider<UpdateInfo> {
    constructor(_configuration: unknown, _updater: unknown, runtime: ProviderRuntimeOptions) {
      super(runtime)
    }

    async getLatestVersion(): Promise<UpdateInfo> {
      await feed.read()

      return updateInfo(feed)
    }

    resolveFiles(info: UpdateInfo): ResolvedUpdateFileInfo[] {
      if (JSON.stringify(info) !== JSON.stringify(updateInfo(feed))) {throw new Error('Unauthenticated NSIS update metadata')}

      return [{ url: new URL(feed.target().artifact.url), info: info.files[0] }]
    }
  }

  updater.setFeedURL({ provider: 'custom', updateProvider: AuthenticatedProvider })

  return new NsisStrategy({ ...deps, updater: {
    checkForUpdates: () => updater.checkForUpdates(), downloadUpdate: () => updater.downloadUpdate(),
    on: (event, listener) => updater.on(event, listener), removeListener: (event, listener) => updater.removeListener(event, listener),
    quitAndInstall: () => updater.installAndWait()
  }, target: () => feed.target(), verify: (files, target) => verifyNsisDownload(files, target.artifact),
    revalidate: target => feed.revalidate(target) })
}
