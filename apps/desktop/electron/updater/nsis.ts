import { gt } from 'semver'

import { type NsisManifest, sameNsisTarget } from './nsis-protocol'
import { applyPackagedHandoff } from './packaged-handoff'

import type { UpdaterApplyResultWire, UpdaterStatusWire, UpdaterStrategy } from './index'

export interface NsisStrategyDeps {
  appVersion: string
  updater: {
    checkForUpdates(): Promise<{ isUpdateAvailable?: boolean; updateInfo: { version: string } } | null>
    downloadUpdate(): Promise<string[]>
    quitAndInstall(silent: boolean, forceRun: boolean): void | Promise<void>
    on(event: 'download-progress', listener: (progress: { percent: number }) => void): unknown
    removeListener(event: 'download-progress', listener: (progress: { percent: number }) => void): unknown
  }
  target(): NsisManifest
  verify(files: string[], target: NsisManifest): Promise<void>
  revalidate(target: NsisManifest): Promise<void>
  beforeInstall(): Promise<void>
  onInstallFailure(): Promise<void>
  emitProgress(progress: { stage: string; message: string; percent: number | null }): void
}

export class NsisStrategy implements UpdaterStrategy {
  readonly mechanism = 'electron-updater' as const
  private busy = false
  private displayedTarget?: NsisManifest

  constructor(private readonly deps: NsisStrategyDeps) {}

  async check(): Promise<UpdaterStatusWire> {
    if (this.busy) {throw new Error('An update is already in progress.')}
    this.busy = true

    try {
      const status = await this.checkRelease()
      this.displayedTarget = this.deps.target()

      return status
    } finally { this.busy = false }
  }

  private async checkRelease(): Promise<UpdaterStatusWire> {
    const result = await this.deps.updater.checkForUpdates()

    if (!result) {throw new Error('The Windows NSIS updater is not active for this app.')}
    const target = this.deps.target()

    if (result.updateInfo.version !== target.version) {throw new Error('NSIS feed version does not match authenticated target')}

    return { supported: true, mechanism: this.mechanism, currentVersion: this.deps.appVersion, channel: 'stable',
      latestTag: `v${target.version}`, updateAvailable: gt(target.version, this.deps.appVersion) && result.isUpdateAvailable === true,
      fetchedAt: Date.now() }
  }

  async apply(): Promise<UpdaterApplyResultWire> {
    if (this.busy) {throw new Error('An update is already in progress.')}
    this.busy = true
    let handedOff = false

    const progress = ({ percent }: { percent: number }): void => {
      this.deps.emitProgress({ stage: 'fetch', message: 'Downloading the Aino update.', percent })
    }

    this.deps.updater.on('download-progress', progress)

    try {
      const result = await applyPackagedHandoff({ teardown: this.deps.beforeInstall, restore: this.deps.onInstallFailure,
        emitProgress: this.deps.emitProgress }, async stop => {
        const status = await this.checkRelease()
        const target = this.deps.target()

        if (this.displayedTarget && !sameNsisTarget(this.displayedTarget, target)) {
          throw new Error('The authenticated NSIS update target changed; check for updates again')
        }

        if (!status.updateAvailable) {return { ok: true, mechanism: this.mechanism }}
        const files = await this.deps.updater.downloadUpdate()
        this.deps.emitProgress({ stage: 'prepare', message: 'Verifying the Aino Windows update.', percent: null })
        await this.deps.verify(files, target)
        await this.deps.revalidate(target)
        await stop()
        await this.deps.verify(files, target)
        await this.deps.revalidate(target)
        this.deps.emitProgress({ stage: 'restart', message: 'Restarting Aino to install the update.', percent: 100 })
        await this.deps.updater.quitAndInstall(true, true)

        return { ok: true, bundled: true, handedOff: true, mechanism: this.mechanism }
      })

      handedOff = result.handedOff === true

      return result
    } finally {
      this.deps.updater.removeListener('download-progress', progress)

      if (!handedOff) {this.busy = false}
    }
  }
}
