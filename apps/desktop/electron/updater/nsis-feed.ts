import { gt, lt, valid } from 'semver'

import { NSIS_FEED_PATH, nsisPublicBase, sameNsisTarget, verifyNsisManifest } from './nsis-protocol'
import type { NsisManifest, NsisTrust } from './nsis-protocol'

export interface NsisHighWater {
  version: string
  sha256: string
}

export interface NsisFeedDeps extends Omit<NsisTrust, 'now'> {
  now(): number
  fetch: typeof fetch
  readState(): Promise<NsisHighWater | null>
  writeState(state: NsisHighWater): Promise<void>
}

/** One authenticated target feeds both electron-updater and final file admission. */
export class NsisFeed {
  private selected?: NsisManifest
  private highest?: NsisHighWater | null
  readonly url: string

  constructor(private readonly deps: NsisFeedDeps) {
    this.url = `${nsisPublicBase(deps.publicBase)}/${NSIS_FEED_PATH}`
  }

  target(): NsisManifest {
    if (!this.selected) {throw new Error('No authenticated NSIS target selected')}

    return this.selected
  }

  async read(): Promise<NsisManifest> {
    const response = await this.deps.fetch(this.url, { redirect: 'error', credentials: 'omit',
      signal: AbortSignal.timeout(30_000), cache: 'no-store' })

    if (!response.ok || !response.body) {throw new Error(`NSIS manifest request failed (${response.status})`)}
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let length = 0

    try {
      for (;;) {
        const { done, value } = await reader.read()

        if (done) {break}
        length += value.byteLength

        if (length > 32_768) {throw new Error('NSIS manifest is too large')}
        chunks.push(value)
      }
    } finally { await reader.cancel() }

    const target = verifyNsisManifest(Buffer.concat(chunks).toString('utf8'), { ...this.deps, now: this.deps.now() })
    this.highest ??= await this.deps.readState()

    if (this.highest) {
      if (!valid(this.highest.version) || !/^[a-f0-9]{64}$/.test(this.highest.sha256)) {throw new Error('Invalid NSIS update history')}

      if (lt(target.version, this.highest.version)
        || (target.version === this.highest.version && target.artifact.sha256 !== this.highest.sha256)) {
        throw new Error('Refusing a replayed or replaced NSIS update')
      }
    }

    if (!this.highest || gt(target.version, this.highest.version)) {
      const state = { version: target.version, sha256: target.artifact.sha256 }
      await this.deps.writeState(state)
      this.highest = state
    }

    this.selected = target

    return target
  }

  async revalidate(target: NsisManifest): Promise<void> {
    const fresh = await this.read()

    if (!sameNsisTarget(fresh, target)) {
      throw new Error('The authenticated NSIS update target changed; check for updates again')
    }
  }
}
