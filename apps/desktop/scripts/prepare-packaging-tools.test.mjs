import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterEach, test } from 'vitest'
import { markIconsToolsetCommonJS } from './prepare-packaging-tools.mjs'
import * as preparation from './prepare-packaging-tools.mjs'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

/** @type {string[]} */
const roots = []
afterEach(() => roots.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })))

/**
 * Mirrors the packaged layout that breaks without the fix: an `icons` toolset
 * whose nearest enclosing package.json declares "type":"module" (the desktop
 * app's), so Node treats a .js script in it as a module.
 * @returns {{ out: string, icons: string }}
 */
function iconsFixture() {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'packager-icons-'))
  roots.push(out)
  fs.writeFileSync(path.join(out, 'package.json'), '{"type":"module"}')
  const icons = path.join(out, 'icons')
  fs.mkdirSync(icons)
  fs.writeFileSync(path.join(icons, 'icon-tool.js'),
    'const fs = require("node:fs"); process.stdout.write("commonjs ran")\n')
  return { out, icons }
}

test('icons toolset is marked CommonJS so Node can run the bundled icon-tool.js', () => {
  const { out, icons } = iconsFixture()

  // Red on the base: without the marker the script is treated as ESM, so
  // require is undefined and the run fails (the #132172 failure).
  const before = spawnSync(process.execPath, [path.join(icons, 'icon-tool.js')], { encoding: 'utf8' })
  assert.notEqual(before.status, 0)
  assert.match(before.stderr, /require is not defined|ES module/i)

  markIconsToolsetCommonJS(out)

  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(icons, 'package.json'), 'utf8')), { type: 'commonjs' })
  const after = spawnSync(process.execPath, [path.join(icons, 'icon-tool.js')], { encoding: 'utf8' })
  assert.equal(after.status, 0)
  assert.match(after.stdout, /commonjs ran/)
})

test('NSIS preparation copies the complete supplier bundle and its selected resources for offline consumption', async () => {
  assert.equal(typeof preparation.prepareNsisTools, 'function')
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'prepared-nsis-'))
  roots.push(out)
  const supplierRoot = path.join(out, 'supplier')
  fs.mkdirSync(path.join(supplierRoot, 'plugins/x86-unicode'), { recursive: true })
  const entry = process.platform === 'win32' ? 'makensis.cmd' : 'makensis'
  fs.writeFileSync(path.join(supplierRoot, entry), 'compiler fixture')
  fs.writeFileSync(path.join(supplierRoot, 'plugins/x86-unicode/plugin.dll'), 'resource fixture')
  const require = createRequire(import.meta.url)
  const builder = path.dirname(require.resolve('app-builder-lib'))
  const supplier = await import(pathToFileURL(path.join(builder, 'toolsets/nsis.js')).href)
  const tools = await preparation.prepareNsisTools({ out,
    selection: { url: `file://${supplierRoot}` }, resourcesDir: out }, supplier)
  assert.equal(fs.readFileSync(path.join(tools.nsis, entry), 'utf8'), 'compiler fixture')
  assert.equal(fs.readFileSync(path.join(tools.nsisResources, 'x86-unicode/plugin.dll'), 'utf8'), 'resource fixture')
  fs.rmSync(supplierRoot, { recursive: true })
  const copied = { url: `file://${tools.nsis}` }
  assert.equal((await supplier.getMakeNsisPath(copied, out)).path, path.join(tools.nsis, entry))
  assert.equal(await supplier.getNsisPluginsPath(copied, out), tools.nsisResources)
})

test('marking the icons toolset CommonJS is idempotent', () => {
  const { out, icons } = iconsFixture()
  markIconsToolsetCommonJS(out)
  markIconsToolsetCommonJS(out)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(icons, 'package.json'), 'utf8')), { type: 'commonjs' })
})
