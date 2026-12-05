import { execFileSync } from 'node:child_process'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { verifyNsisDownload, verifyNsisManifest } from './nsis-protocol'

const pair = generateKeyPairSync('ed25519')
const key = pair.publicKey.export({ format: 'pem', type: 'spki' }).toString()
const now = Date.parse('2026-12-05T00:00:00Z')
const bytes = Buffer.from('synthetic Windows installer')
const options = { keys: { fixture: key }, publicBase: 'https://updates.example', appId: 'com.ablankpaper.aino-bundled', now }

function payload() {
  return {
    schema: 1, repository: 'OneWhitepaper/Aino', appId: options.appId,
    platform: 'win32', arch: 'x64', format: 'nsis', version: '0.1.7',
    sourceCommit: 'a'.repeat(40), claimTag: 'rc.1-v0.1.7', claimObject: 'b'.repeat(40),
    acceptanceSha256: 'c'.repeat(64), issuedAt: now, expiresAt: now + 86_400_000,
    artifact: { url: 'https://updates.example/releases/tag/rc.1-v0.1.7/AinoBundled-0.1.7-win-x64-nsis.exe',
      size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
      sha512: createHash('sha512').update(bytes).digest('base64') }
  }
}

function envelope(value = payload(), raw = JSON.stringify(value)) {
  return JSON.stringify({ schema: 1, keyId: 'fixture', payload: Buffer.from(raw).toString('base64'),
    signature: sign(null, Buffer.concat([Buffer.from('aino-nsis-update-v1\0'), Buffer.from(raw)]), pair.privateKey).toString('base64') })
}

describe('authenticated Windows NSIS manifest', () => {
  it('authenticates exact bytes and pins immutable source, architecture and installer facts', () => {
    expect(verifyNsisManifest(envelope(), options)).toEqual(payload())
  })

  it('accepts the actual Python release signer wire format with a disposable key', () => {
    const python = process.env.HERMES_PYTHON

    if (!python) { throw new Error('The configured Hermes test interpreter is required') }

    const script = `import json,sys,tempfile
from pathlib import Path
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from scripts.releases import nsis_sign as signer
p=json.load(sys.stdin)
key=Ed25519PrivateKey.generate()
public=key.public_key().public_bytes(serialization.Encoding.PEM,serialization.PublicFormat.SubjectPublicKeyInfo).decode()
# Claim and receipt admission are covered by the Python signer contracts. This
# cross-language test uses its real serializer, key loader and signature path.
signer.load_trust=lambda: signer.Trust('https://updates.example',p['appId'],{'fixture':key.public_key()})
signer._admit=lambda request,trust: {'packages':[{'version':p['version'],'artifact':p['artifact']}], 'acceptanceSha256':p['acceptanceSha256']}
with tempfile.TemporaryDirectory() as directory:
 root=Path(directory); secret=root/'fixture.pem'; out=root/'manifest.json'
 secret.write_bytes(key.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))
 secret.chmod(0o600)
 signer.sign(signer.SignRequest(root/'candidate.json',root,p['claimTag'],p['claimObject'],p['sourceCommit'],secret,out,30))
 print(json.dumps({'public':public,'envelope':out.read_text(encoding='utf-8-sig')}))`

    const result = JSON.parse(execFileSync(python, ['-c', script], {
      cwd: path.resolve(import.meta.dirname, '../../../..'), encoding: 'utf8', input: JSON.stringify(payload())
    }))

    const verified = verifyNsisManifest(result.envelope, { ...options, now: Date.now(), keys: { fixture: result.public } })
    expect(verified).toMatchObject({ ...payload(), issuedAt: expect.any(Number), expiresAt: expect.any(Number) })
  })

  it('rejects tampering, unknown keys and duplicate or noncanonical payload JSON', () => {
    const message = JSON.parse(envelope())
    message.payload = Buffer.from(JSON.stringify({ ...payload(), version: '99.0.0' })).toString('base64')
    expect(() => verifyNsisManifest(JSON.stringify(message), options)).toThrow(/signature/)
    expect(() => verifyNsisManifest(envelope(), { ...options, keys: {} })).toThrow(/key/)
    expect(() => verifyNsisManifest(envelope(payload(), JSON.stringify(payload(), null, 2)), options)).toThrow(/canonical/)
    const duplicate = JSON.stringify(payload()).replace('"schema":1', '"schema":1,"schema":1')
    expect(() => verifyNsisManifest(envelope(payload(), duplicate), options)).toThrow(/canonical/)
    expect(() => verifyNsisManifest(' '.repeat(32_769), options)).toThrow(/large/)
  })

  it('rejects foreign scope, expired metadata and any mutable or foreign artifact URL', () => {
    const cases = [
      { repository: 'foreign/repo' }, { appId: 'another-app' }, { platform: 'darwin' }, { arch: 'arm64' }, { format: 'zip' },
      { version: '0.1.7-preview' }, { sourceCommit: 'bad' }, { acceptanceSha256: '' }, { claimObject: 'bad' },
      { expiresAt: now }, { issuedAt: now + 600_000 }, { expiresAt: now + 367 * 86_400_000 },
      { claimTag: 'rc.1-v0.1.6' }, { extra: true },
      ...['http://updates.example/p.exe', 'https://foreign.example/p.exe',
        'https://updates.example/releases/win32/stable/p.exe',
        payload().artifact.url + '?token=secret', payload().artifact.url.replace('win-x64', 'win-arm64'),
        payload().artifact.url.replace('/tag/', '/tag/%2e%2e/')].map(url => ({ artifact: { ...payload().artifact, url } })),
      { artifact: { ...payload().artifact, size: -1 } }, { artifact: { ...payload().artifact, sha512: 'wrong' } }
    ]

    for (const patch of cases) {
      expect(() => verifyNsisManifest(envelope({ ...payload(), ...patch }), options), JSON.stringify(patch)).toThrow()
    }
  })

  it('rejects corrupt cached installers, extra files, links and changed bytes', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'aino-nsis-hash-'))

    try {
      const file = path.join(directory, 'update.exe')
      const manifest = verifyNsisManifest(envelope(), options)
      await writeFile(file, bytes)
      await expect(verifyNsisDownload([file], manifest.artifact)).resolves.toBeUndefined()
      await expect(verifyNsisDownload([file, file], manifest.artifact)).rejects.toThrow(/one/)
      await writeFile(file, Buffer.alloc(bytes.length))
      await expect(verifyNsisDownload([file], manifest.artifact)).rejects.toThrow(/digest/)
      await writeFile(file, 'short')
      await expect(verifyNsisDownload([file], manifest.artifact)).rejects.toThrow(/size/)

      if (process.platform !== 'win32') {
        const link = path.join(directory, 'link.exe')
        await symlink(file, link)
        await expect(verifyNsisDownload([link], manifest.artifact)).rejects.toThrow(/type|size/)
      }
    } finally { await rm(directory, { recursive: true, force: true }) }
  })
})
