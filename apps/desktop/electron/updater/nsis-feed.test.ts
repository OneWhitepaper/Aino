import { generateKeyPairSync, sign } from 'node:crypto'

import { describe, expect, it, vi } from 'vitest'

import { NsisFeed } from './nsis-feed'
import { NSIS_MANIFEST_DOMAIN } from './nsis-protocol'

const pair = generateKeyPairSync('ed25519')
const now = Date.now()
const publicBase = 'https://updates.example'

function signed(version = '0.1.7', hash = 'a'.repeat(64), issuedAt = now) {
  const value = { schema: 1, repository: 'OneWhitepaper/Aino', appId: 'test-app', platform: 'win32', arch: 'x64', format: 'nsis', version,
    sourceCommit: 'd'.repeat(40), claimTag: `rc.1-v${version}`, claimObject: 'e'.repeat(40), acceptanceSha256: 'f'.repeat(64),
    issuedAt, expiresAt: issuedAt + 100_000,
    artifact: { url: `${publicBase}/releases/tag/rc.1-v${version}/AinoBundled-${version}-win-x64-nsis.exe`, size: 100,
      sha256: hash, sha512: Buffer.alloc(64).toString('base64') } }

  const payload = Buffer.from(JSON.stringify(value))

  return JSON.stringify({ schema: 1, keyId: 'test', payload: payload.toString('base64'),
    signature: sign(null, Buffer.concat([Buffer.from(NSIS_MANIFEST_DOMAIN), payload]), pair.privateKey).toString('base64') })
}

function fixture() {
  const fetch = vi.fn(async () => new Response(signed()))
  const remember = vi.fn(async () => undefined)
  const clock = vi.fn(() => now)

  const feed = new NsisFeed({ fetch, keys: { test: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString() },
    appId: 'test-app', publicBase, now: clock, readState: async () => null, writeState: remember })

  return { feed, fetch, remember, clock }
}

describe('NSIS authenticated feed and replay protection', () => {
  it('uses one fixed HTTPS metadata path without credentials and remembers its authenticated version', async () => {
    const { feed, fetch, remember } = fixture()
    await expect(feed.read()).resolves.toMatchObject({ version: '0.1.7' })
    expect(fetch).toHaveBeenCalledWith(`${publicBase}/releases/win32/nsis/x64/stable/manifest.json`, expect.objectContaining({ redirect: 'error', credentials: 'omit' }))
    expect(remember).toHaveBeenCalledWith({ version: '0.1.7', sha256: 'a'.repeat(64) })
    expect(feed.target().version).toBe('0.1.7')
  })

  it('rejects replay and replacement at the same version, and refuses failed persistent writes', async () => {
    const { feed, fetch, remember } = fixture()
    await feed.read()
    fetch.mockResolvedValueOnce(new Response(signed('0.1.6')))
    await expect(feed.read()).rejects.toThrow(/replay/)
    fetch.mockResolvedValueOnce(new Response(signed('0.1.7', 'b'.repeat(64))))
    await expect(feed.read()).rejects.toThrow(/replay/)
    fetch.mockResolvedValueOnce(new Response(signed('0.1.8')))
    remember.mockRejectedValueOnce(new Error('disk full'))
    await expect(feed.read()).rejects.toThrow('disk full')
    expect(feed.target().version).toBe('0.1.7')
  })

  it('revalidates the exact downloaded target and never falls back on malformed metadata or HTTP errors', async () => {
    const { feed, fetch } = fixture()
    const target = await feed.read()
    await expect(feed.revalidate(target)).resolves.toBeUndefined()
    fetch.mockResolvedValueOnce(new Response(signed('0.1.8')))
    await expect(feed.revalidate(target)).rejects.toThrow(/changed/)
    fetch.mockResolvedValueOnce(new Response('missing', { status: 404 }))
    await expect(feed.read()).rejects.toThrow(/404/)
    fetch.mockResolvedValueOnce(new Response('x'.repeat(32_769)))
    await expect(feed.read()).rejects.toThrow(/large/)
  })

  it('requires current authorization while allowing the same target to receive a signed renewal', async () => {
    const { feed, fetch, clock } = fixture()
    const target = await feed.read()
    clock.mockReturnValue(now + 100_001)
    await expect(feed.revalidate(target)).rejects.toThrow(/Expired/)
    fetch.mockResolvedValueOnce(new Response(signed('0.1.7', 'a'.repeat(64), now + 100_001)))
    await expect(feed.revalidate(target)).resolves.toBeUndefined()
    expect(feed.target().issuedAt).toBe(now + 100_001)
  })
})
