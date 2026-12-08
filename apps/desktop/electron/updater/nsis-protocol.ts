/* Untrusted signed JSON enters here; only verified, narrowly scoped values leave. */
import { createHash, createPublicKey, verify } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat } from 'node:fs/promises'
import path from 'node:path'

export interface NsisArtifact {
  url: string
  size: number
  sha256: string
  sha512: string
}

export interface NsisManifest {
  schema: 1
  repository: 'OneWhitepaper/Aino'
  appId: string
  platform: 'win32'
  arch: 'x64'
  format: 'nsis'
  version: string
  sourceCommit: string
  claimTag: string
  claimObject: string
  acceptanceSha256: string
  issuedAt: number
  expiresAt: number
  artifact: NsisArtifact
}

export interface NsisTrust {
  keys: Record<string, string>
  publicBase: string
  appId: string
  now: number
}

export const NSIS_MANIFEST_DOMAIN = 'aino-nsis-update-v1\0'
export const NSIS_FEED_PATH = 'releases/win32/nsis/x64/stable/manifest.json'

/** Issuance may renew, but the reviewed source and executable cannot change. */
export function sameNsisTarget(left: NsisManifest, right: NsisManifest): boolean {
  return left.version === right.version && left.sourceCommit === right.sourceCommit
    && left.claimTag === right.claimTag && left.claimObject === right.claimObject
    && left.acceptanceSha256 === right.acceptanceSha256
    && JSON.stringify(left.artifact) === JSON.stringify(right.artifact)
}

function object(value: unknown, names: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).sort().join(',') !== [...names].sort().join(',')) {
    throw new Error('Invalid NSIS manifest fields')
  }

  return value as Record<string, unknown>
}

function text(value: unknown, pattern: RegExp): string {
  if (typeof value !== 'string' || !pattern.test(value)) {throw new Error('Invalid NSIS manifest value')}

  return value
}

function integer(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {throw new Error('Invalid NSIS manifest number')}

  return value
}

function base64(value: unknown, length?: number): Buffer {
  const encoded = text(value, /^[A-Za-z0-9+/]+={0,2}$/)
  const bytes = Buffer.from(encoded, 'base64')

  if (bytes.toString('base64') !== encoded || (length !== undefined && bytes.length !== length)) {
    throw new Error('Invalid NSIS signature encoding')
  }

  return bytes
}

export function nsisPublicBase(value: string): string {
  const url = new URL(value)
  const canonical = url.origin + url.pathname.replace(/\/+$/, '')

  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash
    || canonical !== value.replace(/\/+$/, '') || /%|\\/.test(value)) {throw new Error('NSIS updates require a canonical HTTPS authority')}

  return canonical
}

/** Signature verification precedes payload parsing or trusting any download target. */
export function verifyNsisManifest(body: string, trust: NsisTrust): NsisManifest {
  if (Buffer.byteLength(body, 'utf8') > 32_768) {throw new Error('NSIS manifest is too large')}
  const envelope = object(JSON.parse(body), ['schema', 'keyId', 'payload', 'signature'])
  const keyId = text(envelope.keyId, /^[a-zA-Z0-9_-]{1,64}$/)

  if (envelope.schema !== 1 || !Object.hasOwn(trust.keys, keyId)) {throw new Error('Unknown NSIS manifest key')}
  const publicKey = createPublicKey(trust.keys[keyId])
  const bytes = base64(envelope.payload)

  if (publicKey.asymmetricKeyType !== 'ed25519'
    || !verify(null, Buffer.concat([Buffer.from(NSIS_MANIFEST_DOMAIN), bytes]), publicKey, base64(envelope.signature, 64))) {
    throw new Error('Invalid NSIS update signature')
  }

  const raw = bytes.toString('utf8')
  const parsed: unknown = JSON.parse(raw)

  if (!Buffer.from(raw).equals(bytes) || JSON.stringify(parsed) !== raw) {throw new Error('NSIS payload JSON must be canonical')}

  const fields = object(parsed, ['schema', 'repository', 'appId', 'platform', 'arch', 'format', 'version',
    'sourceCommit', 'claimTag', 'claimObject', 'acceptanceSha256', 'issuedAt', 'expiresAt', 'artifact'])

  if (fields.schema !== 1 || fields.repository !== 'OneWhitepaper/Aino' || fields.appId !== trust.appId
    || fields.platform !== 'win32' || fields.arch !== 'x64' || fields.format !== 'nsis') {throw new Error('Foreign NSIS update scope')}

  const version = text(fields.version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/)
  const claimTag = text(fields.claimTag, /^rc\.[1-9]\d*-v\d+\.\d+\.\d+$/)

  if (!claimTag.endsWith(`-v${version}`)) {throw new Error('NSIS claim version mismatch')}
  const issuedAt = integer(fields.issuedAt), expiresAt = integer(fields.expiresAt)

  if (issuedAt > trust.now + 300_000 || expiresAt <= trust.now || expiresAt <= issuedAt
    || expiresAt - issuedAt > 366 * 86_400_000) {throw new Error('Expired or invalid NSIS manifest lifetime')}

  const artifact = object(fields.artifact, ['url', 'size', 'sha256', 'sha512'])
  const publicBase = nsisPublicBase(trust.publicBase)
  const artifactUrl = `${publicBase}/releases/tag/${claimTag}/AinoBundled-${version}-win-x64-nsis.exe`

  if (artifact.url !== artifactUrl) {throw new Error('NSIS artifact must match its immutable archive and authority')}

  const result: NsisManifest = {
    schema: 1, repository: 'OneWhitepaper/Aino', appId: trust.appId, platform: 'win32', arch: 'x64', format: 'nsis', version,
    sourceCommit: text(fields.sourceCommit, /^[a-f0-9]{40}$/), claimTag,
    claimObject: text(fields.claimObject, /^[a-f0-9]{40}$/),
    acceptanceSha256: text(fields.acceptanceSha256, /^[a-f0-9]{64}$/), issuedAt, expiresAt,
    artifact: { url: artifactUrl, size: integer(artifact.size), sha256: text(artifact.sha256, /^[a-f0-9]{64}$/),
      sha512: base64(artifact.sha512, 64).toString('base64') }
  }

  Object.freeze(result.artifact)

  return Object.freeze(result)
}

/** Also runs for updater cache hits, which bypass the download task's verifier. */
export async function verifyNsisDownload(files: string[], artifact: NsisArtifact): Promise<void> {
  if (files.length !== 1 || path.extname(files[0]).toLowerCase() !== '.exe') {throw new Error('Expected one NSIS executable')}
  const info = await lstat(files[0])

  if (!info.isFile() || info.isSymbolicLink() || info.size !== artifact.size) {throw new Error('NSIS artifact size or type mismatch')}
  const sha256 = createHash('sha256'), sha512 = createHash('sha512')

  for await (const chunk of createReadStream(files[0])) { sha256.update(chunk); sha512.update(chunk) }

  if (sha256.digest('hex') !== artifact.sha256 || sha512.digest('base64') !== artifact.sha512) {throw new Error('NSIS artifact digest mismatch')}
}
