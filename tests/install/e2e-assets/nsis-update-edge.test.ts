import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import fs from 'node:fs/promises'
import http from 'node:http'
import { setImmediate } from 'node:timers/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { NSIS_FEED_PATH, verifyNsisManifest } from '../../../apps/desktop/electron/updater/nsis-protocol.ts'
import { makeNsisUpdateFixture, NSIS_FIXTURE_KEY, NSIS_FIXTURE_ORIGIN } from './nsis-update-edge.ts'

test('the isolated feed really sends invalid signatures and same-length corrupted executable bytes', async () => {
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'nsis-update-fixture-'))
  const binary = path.join(work, 'fixture.exe')
  const bytes = Buffer.from('MZ inert executable fixture')
  await fs.writeFile(binary, bytes)
  const pair = generateKeyPairSync('ed25519')
  const version = '9900.0.2'
  const appId = 'com.ablankpaper.aino-bundled'
  const fixture = await makeNsisUpdateFixture({ installer: binary, newVersion: version, newCommit: 'a'.repeat(40),
    claimObject: 'b'.repeat(40), privatePem: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), appId })
  const server = http.createServer(fixture.handler)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected a loopback listener')
  try {
    const loopback = `http://127.0.0.1:${address.port}`
    const read = () => fetch(`${loopback}/${NSIS_FEED_PATH}`).then(res => res.text())
    const trust = { keys: { [NSIS_FIXTURE_KEY]: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString() },
      publicBase: NSIS_FIXTURE_ORIGIN, appId, now: Date.now() }
    const valid = verifyNsisManifest(await read(), trust)
    const download = () => fetch(`${loopback}${new URL(valid.artifact.url).pathname}`).then(res => res.arrayBuffer()).then(Buffer.from)
    fixture.select('bad-signature')
    const invalid = await read()
    assert.throws(() => verifyNsisManifest(invalid, trust), /Invalid NSIS update signature/)
    fixture.select('bad-exe')
    const corrupted = await download()
    assert.equal(corrupted.length, bytes.length)
    assert.notDeepEqual(corrupted, bytes)
    fixture.select('valid')
    assert.deepEqual(await download(), bytes)
    for (let attempt = 0; attempt < 20 && fixture.hits.fullDownload === 0; attempt++) await setImmediate()
    assert.deepEqual({ ...fixture.hits }, { metadata: 2, invalidMetadata: 1, corruptedArtifact: 1, validArtifact: 1, fullDownload: 1 })
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    await fs.rm(work, { recursive: true, force: true })
  }
})
