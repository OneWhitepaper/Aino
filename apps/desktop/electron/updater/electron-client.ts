import path from 'node:path'

import { packagedReleaseChannel } from '../app-version'
import type { InstallStamp } from '../install-stamp'

import type { ChannelTarget } from './channel'
import { createChannelMacStrategy, createMacStrategy, type MacClientDeps } from './mac-client'
import { createNsisStrategy, type NsisClientDeps } from './nsis-client'
import nsisTrust from './nsis-trust.json'

import type { UpdaterStrategy } from './index'

export interface ElectronClientDeps extends Pick<NsisClientDeps,
  'appVersion' | 'fetch' | 'log' | 'emitProgress' | 'beforeInstall' | 'onInstallFailure' | 'quit'> {
  platform: string
  arch: string
  stamp: InstallStamp | null
  userData: string
  feedBaseUrl: string
  target?: ChannelTarget
}

/** The immutable install format selects the native updater and its authority. */
export function createPackagedElectronStrategy(deps: ElectronClientDeps): UpdaterStrategy {
  if (deps.platform === 'win32') {
    if (deps.stamp?.windowsInstaller !== 'nsis' || deps.arch !== 'x64' || deps.target) {
      throw new Error('Windows electron updates require a Windows x64 NSIS installation')
    }

    return createNsisStrategy({ ...deps, ...nsisTrust,
      stateFile: path.join(deps.userData, 'updates', 'nsis-highest.json') })
  }

  if (deps.platform !== 'darwin') { throw new Error('Unsupported packaged electron updater platform') }

  const mac: MacClientDeps = { ...deps, channel: packagedReleaseChannel(deps.stamp) ?? 'stable',
    light: deps.stamp?.payload === 'light' }

  return deps.target ? createChannelMacStrategy(mac, deps.target) : createMacStrategy(mac)
}
