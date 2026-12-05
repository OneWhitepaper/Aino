import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from 'vitest'

const desktop = fileURLToPath(new URL('..', import.meta.url))

test('NSIS has per-user retained-data defaults with a stable app identity', () => {
  const config = JSON.parse(execFileSync(process.execPath, ['-e',
    "const c=require('./electron-builder.config.cjs'); console.log(JSON.stringify({nsis:c.nsis,toolsets:c.toolsets,win:c.win,appId:c.appId}))"
  ], { cwd: desktop, encoding: 'utf8', env: { ...process.env,
    HERMES_DESKTOP_VARIANT: 'bundled', HERMES_BUILD_COMMIT: '', HERMES_PAYLOAD_TAG: 'v1.2.3',
    _HERMES_CHANNEL_REQUEST_JSON: '', AZURE_SIGN_PUBLISHER: '' } }))
  assert.equal(config.nsis.oneClick, true)
  assert.equal(config.nsis.perMachine, false)
  assert.equal(config.nsis.allowElevation, false)
  assert.equal(config.nsis.packElevateHelper, false)
  assert.equal(config.nsis.deleteAppDataOnUninstall, false)
  // Full-download updates don't need the builder's low-density differential archive.
  assert.equal(config.nsis.differentialPackage, false)
  assert.equal(config.nsis.artifactName, 'AinoBundled-${version}-win-${arch}-nsis.${ext}')
  assert.equal(config.toolsets.nsis, '1.2.1')
  assert.ok(config.appId)
  assert.deepEqual(config.win.target, ['msix'])
})

test('the installable Windows distribution admits Windows 10 22H2 and retains shared state access', () => {
  const config = JSON.parse(execFileSync(process.execPath, ['-e',
    "const c=require('./electron-builder.config.cjs'); console.log(JSON.stringify({win:c.win,msix:c.msix}))"
  ], { cwd: desktop, encoding: 'utf8', env: { ...process.env,
    HERMES_DESKTOP_VARIANT: 'bundled', HERMES_BUILD_COMMIT: '', HERMES_PAYLOAD_TAG: '',
    _HERMES_CHANNEL_REQUEST_JSON: '', AZURE_SIGN_PUBLISHER: 'CN=Aino Compatibility Fixture' } }))
  assert.ok(config.win.target.includes('msix'))
  assert.equal(config.msix.minVersion, '10.0.19045.0')
  assert.ok(config.msix.capabilities.includes('unvirtualizedResources'))
  assert.equal(config.msix.customExtensionsPath, 'build/msix-extensions.xml')
})
