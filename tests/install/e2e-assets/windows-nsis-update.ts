import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

import { readChatIdentity, runDesktopChatSmoke } from '../../../tests-js/scripts/desktop-chat-smoke.ts'
import { expect, type ElectronApplication, type Page, z } from '../../../tests-js/scripts/e2e-driver-deps.ts'
import { startMockServer } from '../../../tests-js/scripts/mock-server.ts'

import { collectAutomaticNewWorkspace, runInstalledDesktopSmoke } from './desktop-smoke.ts'
import { makeNsisUpdateFixture, NSIS_FIXTURE_HOST } from './nsis-update-edge.ts'
import { fixtureAccountForHome, seedUserState, snapshotUserState, verifyUserState } from './windows-user-state.mjs'

const require = createRequire(import.meta.url)
interface AboutHooks {
  prepare(): Promise<void>
  log(message: string): void
  shot(page: Page, name: string): Promise<Buffer>
}
const { openAbout, waitForUpdate }: {
  openAbout(page: Page, hooks: AboutHooks): Promise<void>
  waitForUpdate(page: Page, hooks: Omit<AboutHooks, 'prepare'>): Promise<ReturnType<Page['getByRole']>>
} = require('./update-ui.cjs')
const { prepareWindowForInput }: { prepareWindowForInput(app: ElectronApplication, page: Page): Promise<void> } = require('./window-input.cjs')

const absolute = z.string().refine(path.isAbsolute)
const version = z.enum(['9900.0.1', '9900.0.2'])
const sha = z.string().regex(/^[0-9a-f]{40}$/)
const spec = z.object({ exe: absolute, installer: absolute, home: absolute, userData: absolute, work: absolute,
  python: absolute, privateKeyFile: absolute, oldVersion: version, newVersion: version, oldCommit: sha, newCommit: sha,
  claimObject: sha, appId: z.string().min(1) })
type Spec = z.infer<typeof spec>

function record(out: string, name: string, payload: unknown): void {
  const file = path.join(out, name)
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(payload) + '\n', { mode: 0o600 })
  fs.renameSync(`${file}.tmp`, file)
}

function readStamp(options: Spec) {
  return z.object({ commit: sha, displayVersion: version, updateMechanism: z.literal('electron-updater'),
    windowsInstaller: z.literal('nsis') }).parse(JSON.parse(fs.readFileSync(path.join(path.dirname(options.exe), 'resources/install-stamp.json'), 'utf8')))
}

async function applyExpectingFailure(page: Page, error: RegExp) {
  const result = await page.evaluate(async () => {
    const bridge = (window as unknown as { hermesDesktop: { updates: { apply: () => Promise<unknown> } } }).hermesDesktop
    try { return await bridge.updates.apply() } catch (failure) { return { ok: false, error: String(failure) } }
  })
  const failure = z.object({ ok: z.literal(false) }).passthrough().parse(result)
  expect(JSON.stringify(failure)).toMatch(error)
}

function awaitEnvironment(out: string, app: ElectronApplication, page: Page, options: Spec): Promise<void> {
  return (async () => {
    const env = await app.evaluate(() => Object.fromEntries([
      'HERMES_HOME', 'HERMES_DESKTOP_USER_DATA_DIR', 'HERMES_DESKTOP_SKIP_QUIT_CONFIRM',
      'NODE_USE_ENV_PROXY', 'NODE_EXTRA_CA_CERTS', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY',
    ].flatMap(key => process.env[key] ? [[key, process.env[key]]] : [])))
    const identity = await readChatIdentity(page)
    record(out, 'old-ready.json', { pid: app.process().pid, userData: options.userData, ...identity })
    record(out, 'relaunch-environment.json', env)
    await expect.poll(() => fs.existsSync(path.join(out, 'environment-ready')), { timeout: 180_000 }).toBe(true)
  })()
}

async function checkUpdate(page: Page, expected: Spec) {
  const result = await page.evaluate(() => (window as unknown as { hermesDesktop: { updates: {
    check: (opts: { force: boolean }) => Promise<unknown> } } }).hermesDesktop.updates.check({ force: true }))
  expect(result).toMatchObject({ supported: true, mechanism: 'electron-updater', currentVersion: expected.oldVersion,
    latestTag: `v${expected.newVersion}`, updateAvailable: true })
}

async function continueFromOld(app: ElectronApplication, page: Page, options: Spec, mockUrl: string,
  feed: Awaited<ReturnType<typeof makeNsisUpdateFixture>>, out: string) {
  await awaitEnvironment(out, app, page, options)
  const pid = app.process().pid
  await checkUpdate(page, options)
  const before = { ...feed.hits }
  feed.select('bad-signature')
  await applyExpectingFailure(page, /invalid nsis update signature/i)
  expect(feed.hits.invalidMetadata).toBeGreaterThan(before.invalidMetadata)
  expect(feed.hits.validArtifact + feed.hits.corruptedArtifact).toBe(0)
  feed.select('bad-exe')
  await applyExpectingFailure(page, /checksum|sha512|sha256|integrity|hash/i)
  expect(feed.hits.corruptedArtifact).toBeGreaterThan(0)
  expect(feed.hits.validArtifact).toBe(0)
  expect(await app.evaluate(() => process.pid)).toBe(pid)
  expect(readStamp(options)).toMatchObject({ commit: options.oldCommit, displayVersion: options.oldVersion })
  // The same rejected-update process must still complete another mock turn.
  await runDesktopChatSmoke(page, { mockUrl, phase: 'old', outDir: path.join(out, 'after-rejection'),
    expectCommit: options.oldCommit, provenanceCommit: options.oldCommit })
  const snapshotPath = path.join(out, 'old-state.json')
  snapshotUserState({ root: options.userData, snapshotPath, python: options.python })
  record(out, 'rejection.json', { badSignatureBlocked: true, badDownloadBlocked: true, sameOldPid: true, oldChatAfterRejection: true })
  feed.select('valid')
  await checkUpdate(page, options)
  const log = (message: string): void => { console.log(`[nsis-update] ${message}`) }
  const shot = (target: Page, name: string) => target.screenshot({ path: path.join(out, `${name}.png`) })
  await openAbout(page, { prepare: () => prepareWindowForInput(app, page), log, shot })
  const update = await waitForUpdate(page, { log, shot })
  const clickedAt = Date.now()
  record(out, 'update-click.json', { clickedAt, oldPid: pid })
  await update.click({ timeout: 30_000 }).catch((error: unknown) => { if (app.process().exitCode === null) {throw error} })
  return { status: 'click-dispatched' }
}

async function runOld(options: Spec) {
  if (options.oldVersion !== '9900.0.1' || options.newVersion !== '9900.0.2') { throw new Error('Fixture version pair required') }
  const out = path.join(options.work, 'proof')
  fs.mkdirSync(out, { recursive: true })
  const mock = await startMockServer()
  try {
    seedUserState({ root: options.userData, python: options.python, origin: 'https://api.agentera.com.cn', mockUrl: mock.url })
    const feed = await makeNsisUpdateFixture({ ...options, privatePem: fs.readFileSync(options.privateKeyFile, 'utf8') })
    fs.rmSync(options.privateKeyFile)
    await runInstalledDesktopSmoke({ exe: options.exe, root: path.join(path.dirname(options.exe), 'resources/agent-payload'),
      origin: 'bundled', home: options.home, 'user-data': options.userData, out, phase: 'old',
      'expect-commit': options.oldCommit, 'platform-account': true, 'keep-signed-in': true, 'native-handoff': true, 'mock-url': mock.url },
    undefined, (app, page) => continueFromOld(app, page, options, mock.url, feed, out), { [NSIS_FIXTURE_HOST]: feed.handler })
    if (feed.hits.fullDownload < 1) throw new Error('Successful update did not stream the exact full installer')
    record(out, 'download.json', { completed: true, usedIsolatedFeed: true, badCopiesOffered: feed.hits.corruptedArtifact })
  } finally { await mock.close() }
}

async function verifyNew(options: Spec, pid: number, startedAt: number) {
  const out = path.join(options.work, 'proof')
  const marker = JSON.parse(fs.readFileSync(path.join(out, 'update-click.json'), 'utf8'))
  const old = JSON.parse(fs.readFileSync(path.join(out, 'old-ready.json'), 'utf8'))
  if (!Number.isSafeInteger(pid) || pid <= 0 || pid === marker.oldPid || !Number.isSafeInteger(startedAt) || startedAt < marker.clickedAt) {
    throw new Error('The NEW process was not launched after the explicit OLD update')
  }
  const state = path.join(out, 'old-state.json')
  const preserved = verifyUserState({ root: options.userData, snapshotPath: state, python: options.python })
  if (!preserved.ok) throw new Error(`Settings or stored history did not survive: ${JSON.stringify(preserved.changed)}`)
  const snapshot = z.object({ files: z.array(z.object({ path: z.string(), kind: z.string().optional(),
    sessions: z.array(z.object({ id: z.string(), profile_name: z.string().nullable() })).optional(),
    messages: z.array(z.object({ id: z.number(), session_id: z.string(), role: z.string(), content: z.string() })).optional() })) }).parse(
    JSON.parse(fs.readFileSync(state, 'utf8')))
  const account = fixtureAccountForHome({ root: options.userData, home: old.hermesHome })
  if (!account) throw new Error('No saved synthetic account in the authoritative OLD home')
  const scopes = snapshot.files.filter(file => file.kind === 'session-db' && file.path.startsWith(`${account.relativeHome}/`))
    .flatMap(file => (file.sessions ?? []).map(session => ({ profile: session.profile_name || 'default', sessionId: session.id,
      model: account.model, baseUrl: account.baseUrl,
      messages: (file.messages ?? []).filter(message => message.session_id === session.id).map(({ id, role, content }) => ({ id, role, content })) })))
  if (scopes.length < 2 || scopes.some(scope => scope.messages.length < 2)) throw new Error('Both historical conversation scopes are required')
  const expected = { commit: options.newCommit, home: old.hermesHome, scopes }
  const nonce = randomUUID()
  const specPath = path.join(out, 'new-window-spec.json')
  const observed = path.join(out, 'new-window.json')
  const expression = `copy(JSON.stringify({nonce:${JSON.stringify(nonce)},...await(async()=>{
    const deadline=Date.now()+45000;let error;
    do{try{return{status:'passed',workspace:await(${collectAutomaticNewWorkspace.toString()})(${JSON.stringify(expected)})}}
    catch(failure){error=String(failure);await new Promise(resolve=>setTimeout(resolve,350))}}while(Date.now()<deadline);
    return{status:'failed',error};
  })()}))`
  fs.writeFileSync(specPath, JSON.stringify({ pid, exe: options.exe, startedAt, nonce, expression }), { flag: 'wx', mode: 0o600 })
  execFileSync('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', path.join(import.meta.dirname,
    'observe-native-new.ps1'), '-SpecPath', specPath, '-OutputPath', observed], { stdio: 'inherit', timeout: 300_000, windowsHide: true })
  const witness = JSON.parse(fs.readFileSync(observed, 'utf8').replace(/^\uFEFF/, ''))
  expect(witness).toMatchObject({ nonce, pid, startedAt, status: 'passed', workspace: {
    identity: { appVersion: options.newVersion, commit: options.newCommit }, account: { phase: 'signed_in', userId: '17' },
    connection: { mode: 'local' } } })
  expect(readStamp(options)).toMatchObject({ commit: options.newCommit, displayVersion: options.newVersion })
  record(out, 'new-verified.json', { automaticNewWindow: true, currentVersion: options.newVersion,
    historiesRetained: scopes.length, stateChecksPassed: preserved.checked })
}

async function main() {
  if (process.platform !== 'win32' || process.arch !== 'x64' || process.env.GITHUB_ACTIONS !== 'true' ||
      process.env.RUNNER_ENVIRONMENT !== 'github-hosted') throw new Error('Disposable hosted Windows x64 required')
  const [command, file, pid, started] = process.argv.slice(2)
  const options = spec.parse(JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')))
  if (command === 'old') await runOld(options)
  else if (command === 'new') await verifyNew(options, Number(pid), Number(started))
  else throw new Error('Expected OLD driver or automatic NEW observation')
}

await main()
