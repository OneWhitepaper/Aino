import * as fs from 'node:fs'
import * as path from 'node:path'

import { runDesktopChatSmoke } from '../../../tests-js/scripts/desktop-chat-smoke'
import { writeEnvFile, writeMockProviderConfig } from '../../../tests-js/scripts/mock-provider-config'
import { startMockServer } from '../../../tests-js/scripts/mock-server'
import { resolveDesktopHermesHome } from '../electron/data-paths.mjs'

import { ACCOUNT_FIXTURES, startAccountWorkspacePlatform } from './account-workspace-fixture'
import { buildAppEnv, createSandbox, waitForAppReady } from './fixtures'
import { seedFixtureMetadata } from './platform-account-home'
import {
  fixtureEnvironment,
  guardedPlatformPython,
  installLoopbackNodeGuard,
  installLoopbackPythonGuard,
  launchGuardedDesktop
} from './platform-real-api'
import { stopFixtureGateway } from './platform-workspace-proof'
import { expect, installErrorBannerGuard, test } from './test'

interface AccountWindow {
  hermesDesktop: {
    platformAccount: {
      loginExisting(input: { email: string; password: string; remember: boolean }): Promise<unknown>
    }
  }
}

test('keeps the single Hermes workspace usable without Code navigation', async () => {
  test.setTimeout(300_000)
  const sandbox = createSandbox('code-retirement')
  const inference = await startMockServer()
  const platform = await startAccountWorkspacePlatform()
  const python = process.env.HERMES_DESKTOP_PYTHON || path.resolve(import.meta.dirname, '../../../.venv/bin/python')

  const home = resolveDesktopHermesHome({
    home: sandbox.root,
    env: { HERMES_HOME: sandbox.hermesHome },
    accountWorkspace: { userData: sandbox.userDataDir, origin: platform.origin, userId: ACCOUNT_FIXTURES[0].id }
  })

  let launched: Awaited<ReturnType<typeof launchGuardedDesktop>> | null = null
  const errors: string[] = []

  try {
    for (const target of [sandbox.hermesHome, home]) {
      writeMockProviderConfig(
        target,
        inference.url,
        '  language: en',
        'desktop:\n  repo_scan_enabled: false\nupdates:\n  check: false'
      )
      writeEnvFile(target, 'e2e-mock-key', inference.url)
      seedFixtureMetadata(target)
    }

    fs.writeFileSync(
      path.join(sandbox.userDataDir, 'platform-development.json'),
      JSON.stringify({ enabled: true, origin: platform.origin })
    )
    const inherited = buildAppEnv(sandbox, { HERMES_DESKTOP_ISOLATED_BACKEND: '0' })
    const env: Record<string, string> = { ...fixtureEnvironment(), HOME: sandbox.root, HERMES_HOME: sandbox.hermesHome }

    for (const key of [
      'HERMES_DESKTOP_USER_DATA_DIR',
      'HERMES_DESKTOP_IGNORE_EXISTING',
      'HERMES_DESKTOP_HERMES_ROOT',
      'HERMES_DESKTOP_APP_NAME',
      'HERMES_DESKTOP_SKIP_QUIT_CONFIRM',
      'HERMES_DESKTOP_SKIP_PROTOCOL_REGISTRATION',
      'HERMES_DESKTOP_ISOLATED_BACKEND'
    ]) {
      env[key] = inherited[key]!
    }

    env.HERMES_DESKTOP_PYTHON = guardedPlatformPython(sandbox.root, installLoopbackPythonGuard(sandbox.root), python)
    launched = await launchGuardedDesktop(env, installLoopbackNodeGuard(sandbox.root))
    const { app } = launched
    let page = launched.page
    await expect(page.getByRole('textbox', { name: 'Phone number', exact: true })).toBeVisible({ timeout: 60_000 })
    const replacement = app.waitForEvent('window', { timeout: 120_000 })
    await page
      .evaluate(async email => {
        await (window as unknown as AccountWindow).hermesDesktop.platformAccount.loginExisting({
          email,
          password: 'inert-fixture-password',
          remember: false
        })
      }, ACCOUNT_FIXTURES[0].email)
      .catch(error => {
        // Account handoff destroys the old renderer before its IPC reply lands.
        if (!page.isClosed()) {
          throw error
        }
      })
    page = await replacement
    installErrorBannerGuard(page)
    page.on('pageerror', error => errors.push(error.message))
    await waitForAppReady({ app, page } as Parameters<typeof waitForAppReady>[0], 120_000)
    await expect(page.locator('[data-aino-sidebar]')).toBeVisible()
    await expect(page.getByRole('button', { name: /Switch Aino mode/ })).toHaveCount(0)
    await expect(page.locator('.aino-sidebar-mode-static, .aino-sidebar-mode-trigger').first()).toHaveText('Aino')
    await expect(page.getByText('Continue in Code', { exact: true })).toHaveCount(0)
    await runDesktopChatSmoke(page, {
      mockUrl: inference.url,
      phase: 'installed',
      outDir: test.info().outputPath('hermes-work')
    })
    await page.reload()
    await waitForAppReady({ app, page } as Parameters<typeof waitForAppReady>[0], 120_000)
    await expect(page.locator('.aino-sidebar-mode-static, .aino-sidebar-mode-trigger').first()).toHaveText('Aino')
    await expect(page.locator('vite-error-overlay')).toHaveCount(0)
    expect(errors).toEqual([])
    await page.screenshot({ path: test.info().outputPath('aino-hermes-only.png') })
  } finally {
    if (launched && !launched.page.isClosed()) {
      await test
        .info()
        .attach('retirement-dom', { body: await launched.page.locator('body').innerText(), contentType: 'text/plain' })
    }

    await launched?.app.close().catch(() => undefined)
    stopFixtureGateway(sandbox)

    for (const [index, target] of [sandbox.hermesHome, home].entries()) {
      if (fs.existsSync(path.join(target, 'logs'))) {
        fs.cpSync(path.join(target, 'logs'), test.info().outputPath(`backend-${index}-logs`), { recursive: true })
      }
    }

    await inference.close()
    await platform.close()
    sandbox.cleanup()
  }
})
