import { createHash, createPrivateKey, sign } from 'node:crypto'
import fs from 'node:fs'
import { Transform } from 'node:stream'
import type { RequestListener } from 'node:http'

import { NSIS_FEED_PATH, NSIS_MANIFEST_DOMAIN } from '../../../apps/desktop/electron/updater/nsis-protocol.ts'

export const NSIS_FIXTURE_HOST = 'aino-nsis-update.invalid'
export const NSIS_FIXTURE_ORIGIN = `https://${NSIS_FIXTURE_HOST}`
export const NSIS_FIXTURE_KEY = 'ephemeral-ci-only'

interface FeedOptions {
  installer: string
  newVersion: string
  newCommit: string
  claimObject: string
  appId: string
  privatePem: string
}

export async function makeNsisUpdateFixture(options: FeedOptions) {
  const sha256 = createHash('sha256'), sha512 = createHash('sha512')
  for await (const bytes of fs.createReadStream(options.installer)) { sha256.update(bytes); sha512.update(bytes) }
  const claimTag = `rc.1-v${options.newVersion}`
  const artifact = { url: `${NSIS_FIXTURE_ORIGIN}/releases/tag/${claimTag}/AinoBundled-${options.newVersion}-win-x64-nsis.exe`,
    size: fs.statSync(options.installer).size, sha256: sha256.digest('hex'), sha512: sha512.digest('base64') }
  const now = Date.now()
  const bytes = Buffer.from(JSON.stringify({ schema: 1, repository: 'OneWhitepaper/Aino', appId: options.appId,
    platform: 'win32', arch: 'x64', format: 'nsis', version: options.newVersion, sourceCommit: options.newCommit,
    claimTag, claimObject: options.claimObject, acceptanceSha256: createHash('sha256').update('hosted fixture only').digest('hex'),
    issuedAt: now, expiresAt: now + 86_400_000, artifact }))
  const signature = sign(null, Buffer.concat([Buffer.from(NSIS_MANIFEST_DOMAIN), bytes]), createPrivateKey(options.privatePem))
  const envelope = (mac: Buffer) => JSON.stringify({ schema: 1, keyId: NSIS_FIXTURE_KEY,
    payload: bytes.toString('base64'), signature: mac.toString('base64') })
  const badSignature = Buffer.from(signature)
  badSignature[0] ^= 1
  const valid = envelope(signature)
  const invalid = envelope(badSignature)
  let mode: 'valid' | 'bad-signature' | 'bad-exe' = 'valid'
  const hits = { metadata: 0, invalidMetadata: 0, corruptedArtifact: 0, validArtifact: 0, fullDownload: 0 }
  const handler: RequestListener = (req, res) => {
    if (req.method === 'GET' && req.url === `/${NSIS_FEED_PATH}`) {
      hits.metadata++
      if (mode === 'bad-signature') hits.invalidMetadata++
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(mode === 'bad-signature' ? invalid : valid)
      return
    }
    if (req.method !== 'GET' || req.url !== new URL(artifact.url).pathname || req.headers.range) {
      res.writeHead(404).end()
      return
    }
    // A same-length substitute with a different digest. Stream bounded chunks
    // instead of buffering the full 1.9 GB executable anywhere in the test.
    const corrupt = mode === 'bad-exe'
    if (corrupt) hits.corruptedArtifact++
    else hits.validArtifact++
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': artifact.size })
    const payload = fs.createReadStream(options.installer)
    payload.on('error', () => res.destroy())
    res.on('close', () => payload.destroy())
    res.on('finish', () => { if (!corrupt) hits.fullDownload++ })
    if (corrupt) {
      let first = true
      payload.pipe(new Transform({ transform(chunk: Buffer, _encoding, callback) {
        if (first) { chunk[0] ^= 1; first = false }
        callback(null, chunk)
      } })).pipe(res)
    } else { payload.pipe(res) }
  }
  return { handler, hits, select: (next: typeof mode) => { mode = next } }
}
