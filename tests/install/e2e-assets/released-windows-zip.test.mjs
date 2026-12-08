import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import childProcess from 'node:child_process'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { extractReleasedWindowsZip, stageReleasedWindowsZip } from './released-windows-zip.mjs'

const python = process.env.HERMES_PYTHON || 'python3'
const commit = '22a472fcbca8775f56c0f89374027b8e4c68ab5b'
const runtime = { repoDir: 'app', toolsDir: 'tools', storePython: 'tools/python/python.exe',
  sitePackages: 'venv/Lib/site-packages', commands: { hermes: 'bin/aino.exe' } }

function pe(arch = 'x64') {
  const bytes = Buffer.alloc(128)
  bytes.write('MZ'); bytes.writeUInt32LE(64, 60); bytes.write('PE\0\0', 64)
  bytes.writeUInt16LE(arch === 'arm64' ? 0xaa64 : 0x8664, 68)
  return bytes
}

function fixture(extra = [], overrides = {}, arch = 'x64') {
  const stamp = { schemaVersion: 1, commit, tag: 'v0.1.5', baseVersion: '0.1.5', displayVersion: '0.1.5',
    payload: 'bundled', updateMechanism: 'external', distribution: 'desktop-app', runtime, ...overrides }
  const root = 'Aino/resources/'
  const files = [
    ['Aino/Aino Agent.exe', pe(arch)], [root + 'install-stamp.json', JSON.stringify(stamp)],
    [root + 'agent-payload/app/install-stamp.json', JSON.stringify(stamp)],
    [root + 'agent-payload/manifest.json', JSON.stringify({ schema: 1, target: `win32-${arch}`, runtime })],
    [root + 'agent-payload/tools/python/python.exe', pe(arch)],
    [root + 'agent-payload/bin/aino.exe', pe(arch)],
    [root + 'agent-payload/venv/Lib/site-packages/fixture.txt', 'dependency'],
  ]
  return [...files, ...extra].map(([name, data, mode]) => ({ name, data: Buffer.from(data).toString('base64'), mode }))
}

function archive(directory, rows) {
  const filename = path.join(directory, 'release.zip')
  execFileSync(python, ['-W', 'ignore::UserWarning', '-c', `import base64,json,stat,sys,zipfile
with zipfile.ZipFile(sys.argv[1], 'w', compression=zipfile.ZIP_DEFLATED) as z:
 for row in json.load(sys.stdin):
  info=zipfile.ZipInfo(row['name']); info.create_system=3
  info.external_attr=(row.get('mode') or (stat.S_IFREG | 0o644)) << 16
  z.writestr(info, base64.b64decode(row['data']))
`, filename], { input: JSON.stringify(rows) })
  return filename
}

async function temporary(work) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'released-windows-zip-'))
  try { return await work(directory) } finally { fs.rmSync(directory, { recursive: true, force: true }) }
}

function digest(filename) {
  return { size: fs.statSync(filename).size, sha256: createHash('sha256').update(fs.readFileSync(filename)).digest('hex') }
}

test('a pinned GitHub wrapper admits only its verified inner release ZIP before the existing provenance checks', async () => {
  for (const arch of ['x64', 'arm64']) await temporary(async directory => {
    const inner = archive(directory, fixture([], {}, arch))
    const pin = digest(inner)
    const wrapperRoot = path.join(directory, 'wrapper')
    fs.mkdirSync(wrapperRoot)
    const outer = archive(wrapperRoot, [{ name: `AinoBundled-0.1.5-win-${arch}.zip`, data: fs.readFileSync(inner).toString('base64') }])
    fs.rmSync(inner)
    const wrapper = digest(outer)
    const result = await extractReleasedWindowsZip({ archive: outer, ...pin, wrapper, out: path.join(directory, 'app'), arch, python })
    assert.equal(result.stamp.commit, commit)
    assert.deepEqual(result.artifactWrapper.outer, wrapper)
    assert.deepEqual(result.artifactWrapper.inner, pin)
    assert.equal(result.artifactWrapper.entry, `AinoBundled-0.1.5-win-${arch}.zip`)
    assert.equal(fs.existsSync(result.exe), true)
    assert.deepEqual(fs.readdirSync(wrapperRoot), [])
  })
})

test('bad wrapper or inner pins and any extra, unsafe, duplicate or linked wrapper member expose no application', async () => {
  for (const fault of ['outer-size', 'outer-hash', 'inner-size', 'inner-hash', 'extra', 'unsafe', 'duplicate', 'link']) {
    await temporary(async directory => {
      const inner = archive(directory, fixture())
      const pin = digest(inner)
      const name = 'AinoBundled-0.1.5-win-x64.zip'
      const row = { name, data: fs.readFileSync(inner).toString('base64') }
      const rows = [fault === 'unsafe' ? { ...row, name: `../${name}` } :
        fault === 'link' ? { ...row, mode: 0o120777 } : row]
      if (fault === 'extra') rows.push({ ...row, name: 'extra.zip' })
      if (fault === 'duplicate') rows.push(row)
      const wrapperRoot = path.join(directory, 'wrapper')
      fs.mkdirSync(wrapperRoot)
      const outer = archive(wrapperRoot, rows)
      const wrapper = digest(outer)
      if (fault === 'outer-size') wrapper.size++
      if (fault === 'outer-hash') wrapper.sha256 = 'f'.repeat(64)
      if (fault === 'inner-size') pin.size++
      if (fault === 'inner-hash') pin.sha256 = 'f'.repeat(64)
      const out = path.join(directory, 'app')
      const diagnostic = fault.endsWith('hash') ? /SHA-256 mismatch/ :
        fault.endsWith('size') ? /size mismatch/ : /wrapper|Unsafe ZIP|duplicate/i
      await assert.rejects(extractReleasedWindowsZip({ archive: outer, ...pin, wrapper, out, arch: 'x64', python }),
        diagnostic, fault)
      assert.equal(fs.existsSync(out), false, fault)
      assert.deepEqual(fs.readdirSync(wrapperRoot), [], fault)
    })
  }
})

test('a release ZIP pairs the desktop stamp with its executable and validates the separate runtime stamp', async () => {
  for (const arch of ['x64', 'arm64']) await temporary(async directory => {
    const zip = archive(directory, fixture([], {}, arch))
    const result = await extractReleasedWindowsZip({ archive: zip, size: fs.statSync(zip).size, out: path.join(directory, 'app'), arch, python })
    assert.equal(result.exe, path.join(directory, 'app/Aino/Aino Agent.exe'))
    assert.equal(result.payloadRoot, path.join(directory, 'app/Aino/resources/agent-payload'))
    assert.equal(result.stamp.commit, commit)
    assert.equal(result.archiveRemoved, true)
    assert.equal(fs.existsSync(zip), false)
    assert.ok(result.expandedSize > 0)
  })
})

test('unsafe archive paths, links and Windows case aliases never create an extraction tree', async () => {
  const cases = [
    ['../escape', 'bad'], ['/absolute', 'bad'], ['C:/drive', 'bad'], ['C:relative', 'bad'],
    ['\\\\server\\share', 'bad'], ['safe\\..\\escape', 'bad'], ['Aino/alias:stream', 'bad'],
    ['Aino/file.', 'bad'], ['Aino/link', 'target', 0o120777],
    ['aino/other.txt', 'case alias'], ['Aino/Resources/other.txt', 'parent case alias'],
    ['Aino/Aino Agent.exe', 'duplicate'],
  ]
  for (const entry of cases) await temporary(async directory => {
    const zip = archive(directory, fixture([entry]))
    const out = path.join(directory, 'app')
    await assert.rejects(extractReleasedWindowsZip({ archive: zip, size: fs.statSync(zip).size, out, arch: 'x64', python }), /Unsafe ZIP|collision|duplicate/i, entry[0])
    assert.equal(fs.existsSync(out), false, entry[0])
    assert.equal(fs.existsSync(zip), false, entry[0])
  })
})

test('wrong provenance, architecture and ambiguous desktop roots are rejected and cleaned', async () => {
  const wrongInner = fixture()
  const inner = wrongInner.find(row => row.name.endsWith('app/install-stamp.json'))
  inner.data = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(inner.data, 'base64')), commit: 'f'.repeat(40) })).toString('base64')
  const wrongPe = fixture()
  wrongPe.find(row => row.name.endsWith('python.exe')).data = pe('arm64').toString('base64')
  const cases = [
    { rows: fixture([], { commit: 'f'.repeat(40) }), arch: 'x64' },
    { rows: fixture([], { updateMechanism: 'app-installer' }), arch: 'x64' },
    { rows: fixture(), arch: 'arm64' },
    { rows: wrongInner, arch: 'x64' },
    { rows: wrongPe, arch: 'x64' },
    { rows: fixture(fixture().map(row => [row.name.replace(/^Aino\//, 'Other/'), Buffer.from(row.data, 'base64')])), arch: 'x64' },
  ]
  for (const item of cases) await temporary(async directory => {
    const zip = archive(directory, item.rows), out = path.join(directory, 'app')
    await assert.rejects(extractReleasedWindowsZip({ archive: zip, size: fs.statSync(zip).size, out, arch: item.arch, python }), /provenance|architecture|unique desktop/i)
    assert.equal(fs.existsSync(out), false)
    assert.equal(fs.existsSync(zip), false)
  })
})

test('the complete archive size must match before the extractor writes files', async () => {
  await temporary(async directory => {
    const zip = archive(directory, fixture()), out = path.join(directory, 'app')
    await assert.rejects(extractReleasedWindowsZip({ archive: zip, size: fs.statSync(zip).size + 1, out, arch: 'x64', python }), /size mismatch/i)
    assert.equal(fs.existsSync(out), false)
    assert.equal(fs.existsSync(zip), false)
  })
})

test('disk admission reports insufficient capacity before any archive extraction', async () => {
  await temporary(async directory => {
    const helper = fileURLToPath(new URL('./safe-windows-zip.py', import.meta.url))
    const result = spawnSync(python, [helper, 'space', directory, String(10n ** 25n)], { encoding: 'utf8' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /Insufficient disk space.*available/i)
    assert.deepEqual(fs.readdirSync(directory), [])
  })
})

test('an invalid download response removes the archive without exposing an executable', async context => {
  await temporary(async directory => {
    const disk = fs.statfsSync(directory)
    if (disk.bavail * disk.bsize < 2_100_000_000) return context.skip('Digest fixture requires production download disk admission')
    const original = globalThis.fetch
    globalThis.fetch = async () => new Response('wrong release bytes')
    try {
      await assert.rejects(stageReleasedWindowsZip({ arch: 'arm64', out: directory, python }), /Range response/)
      assert.deepEqual(fs.readdirSync(directory), [])
    } finally { globalThis.fetch = original }
  })
})

const historical = {
  x64: { id: 13944292349, size: 2614689755, sha256: 'e700e23e1c1b866278dd80a2c0addecc9bf0633eb84970a318adee4ae30178ad', publicSize: 2614689583 },
  arm64: { id: 13945078091, size: 1730269559, sha256: '0f51548ac47c3a1a1552f0ba4418dd0e53bd3113a970c2276779a401c4098343', publicSize: 1730269383 },
}

// Keep Python, disk admission and the public range downloader real; replace only gh and the network.
async function githubTransport(arch, scenario, work) {
  const pin = historical[arch]
  const original = { execFile: childProcess.execFile, spawn: childProcess.spawn, fetch: globalThis.fetch,
    candidate: process.env.AINO_PRIVATE_CANDIDATE, token: process.env.GH_TOKEN }
  const run = promisify(original.execFile)
  const requests = [], commands = []
  const failure = () => Object.assign(new Error('GitHub request failed'), {
    code: 1, stdout: '', stderr: scenario.stderr ?? `gh: Request failed (HTTP ${scenario.status})\n`,
  })
  const metadata = { id: pin.id, name: `aino-unverified-windows-${arch}-${commit}`, expired: false,
    size_in_bytes: pin.size, digest: `sha256:${pin.sha256}`, workflow_run: { id: 43212669445, head_sha: commit },
    ...scenario.metadata }
  childProcess.execFile = (...args) => original.execFile(...args)
  childProcess.execFile[promisify.custom] = async (file, args, options) => {
    if (file !== 'gh') return run(file, args, options)
    const route = args.at(-1)
    commands.push(route)
    if (route === `repos/OneWhitepaper/Aino/actions/artifacts/${pin.id}`) {
      if (scenario.phase === 'metadata') throw failure()
      return { stdout: JSON.stringify(metadata), stderr: '' }
    }
    assert.equal(route, 'repos/OneWhitepaper/Aino/actions/runs/43212669445')
    if (scenario.phase === 'run') throw failure()
    return { stdout: JSON.stringify({ id: 43212669445, head_sha: commit, status: 'completed' }), stderr: '' }
  }
  childProcess.spawn = (file, args) => {
    assert.equal(file, 'gh')
    const route = args.at(-1)
    assert.equal(route, `repos/OneWhitepaper/Aino/actions/artifacts/${pin.id}/zip`)
    commands.push(route)
    const child = new EventEmitter()
    child.stdout = new PassThrough()
    child.stderr = new PassThrough()
    child.kill = () => true
    queueMicrotask(() => {
      child.stderr.end(scenario.phase === 'download' ? failure().stderr : '')
      child.stdout.end('not the pinned wrapper')
      setImmediate(() => child.emit('close', scenario.phase === 'download' ? 1 : 0))
    })
    return child
  }
  globalThis.fetch = async (url, options) => {
    const headers = new Headers(options.headers)
    assert.equal(headers.has('authorization'), false)
    assert.equal(headers.has('proxy-authorization'), false)
    assert.equal(String(url).includes('synthetic-test-token'), false)
    requests.push(String(url))
    const range = options.headers.Range.replace('=', ' ')
    // A correct production size reaches Content-Length validation; a changed pin fails earlier.
    return new Response('', { status: 206, headers: {
      'Content-Range': `${range}/${pin.publicSize}`, 'Content-Length': '0',
    } })
  }
  process.env.AINO_PRIVATE_CANDIDATE = scenario.ordinary ? 'false' : 'true'
  process.env.GH_TOKEN = 'synthetic-test-token'
  syncBuiltinESMExports()
  try {
    const module = await import(`./released-windows-zip.mjs?transport=${crypto.randomUUID()}`)
    await work(module.stageReleasedWindowsZip, requests, commands)
  } finally {
    childProcess.execFile = original.execFile
    childProcess.spawn = original.spawn
    globalThis.fetch = original.fetch
    for (const [key, value] of [['AINO_PRIVATE_CANDIDATE', original.candidate], ['GH_TOKEN', original.token]]) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    syncBuiltinESMExports()
  }
}

for (const arch of ['x64', 'arm64']) {
  for (const scenario of [
    { phase: 'metadata', status: 404 }, { phase: 'metadata', status: 410 },
    { metadata: { expired: true } },
    { phase: 'download', status: 404 }, { phase: 'download', status: 410 },
  ]) {
    test(`${arch} candidate uses the pinned public ZIP when GitHub ${scenario.phase ?? 'metadata'} is ${scenario.status ?? 'expired'}`, async () => {
      await temporary(directory => githubTransport(arch, scenario, async (stage, requests) => {
        await assert.rejects(stage({ arch, out: directory, python }), /Range Content-Length does not match/)
        assert.ok(requests.length > 0)
        assert.ok(requests.every(url => url === `https://petoi.cn/releases/tag/v0.1.5/AinoBundled-0.1.5-win-${arch}.zip`))
        assert.deepEqual(fs.readdirSync(directory), [])
      }))
    })
  }
}

for (const phase of ['metadata', 'run', 'download']) {
  for (const status of [401, 403, 500, undefined]) {
    test(`candidate keeps ${phase} ${status ?? 'unknown network failure'} fatal without a public fallback`, async () => {
      await temporary(directory => githubTransport('x64', { phase, status,
        ...(status === undefined ? { stderr: 'gh: dial tcp: connection reset\n' } : {}) }, async (stage, requests) => {
        await assert.rejects(stage({ arch: 'x64', out: directory, python }), /GitHub request failed|GitHub artifact download failed/)
        assert.deepEqual(requests, [])
        assert.deepEqual(fs.readdirSync(directory), [])
      }))
    })
  }
}

test('a missing workflow run cannot authorize an artifact fallback', async () => {
  await temporary(directory => githubTransport('x64', { phase: 'run', status: 404 }, async (stage, requests) => {
    await assert.rejects(stage({ arch: 'x64', out: directory, python }), /GitHub request failed/)
    assert.deepEqual(requests, [])
    assert.deepEqual(fs.readdirSync(directory), [])
  }))
})

test('changed artifact provenance and bad wrapper bytes never downgrade to the public ZIP', async () => {
  for (const metadata of [{ id: 1 }, { name: 'foreign' }, { digest: 'sha256:' + 'f'.repeat(64) },
    { size_in_bytes: 1 }, { expired: 'true' }, { expired: true, name: 'foreign' }]) {
    await temporary(directory => githubTransport('x64', { metadata }, async (stage, requests) => {
      await assert.rejects(stage({ arch: 'x64', out: directory, python }), /metadata differs/)
      assert.deepEqual(requests, [])
      assert.deepEqual(fs.readdirSync(directory), [])
    }))
  }
  await temporary(directory => githubTransport('x64', {}, async (stage, requests) => {
    await assert.rejects(stage({ arch: 'x64', out: directory, python }), /size or SHA-256 mismatch/)
    assert.deepEqual(requests, [])
    assert.deepEqual(fs.readdirSync(directory), [])
  }))
})

test('ordinary staging still goes straight to the pinned public ZIP without GitHub requests', async () => {
  await temporary(directory => githubTransport('arm64', { ordinary: true }, async (stage, requests, commands) => {
    await assert.rejects(stage({ arch: 'arm64', out: directory, python }), /Range Content-Length does not match/)
    assert.deepEqual(commands, [])
    assert.ok(requests.length > 0)
    assert.ok(requests.every(url => url === 'https://petoi.cn/releases/tag/v0.1.5/AinoBundled-0.1.5-win-arm64.zip'))
    assert.deepEqual(fs.readdirSync(directory), [])
  }))
})
