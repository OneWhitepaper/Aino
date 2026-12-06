import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { test } from 'vitest'
import { prepareNsisTemplates } from './prepare-nsis-templates.mjs'

const require = createRequire(import.meta.url)
const library = path.resolve(path.dirname(require.resolve('app-builder-lib')), '..')
const templates = path.join(library, 'templates/nsis')

function fixture(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aino-nsis-templates-'))
  try {
    const resources = path.join(directory, 'prepared-packaging-tools')
    fs.mkdirSync(path.join(resources, 'sevenZip/bin'), { recursive: true })
    for (const name of ['bin/7za.exe', 'LICENSE.txt', 'COPYING']) {
      fs.writeFileSync(path.join(resources, 'sevenZip', name), name)
    }
    run(resources)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

test('stages the offline extraction and long-path uninstall without changing the installed builder', () => {
  const extract = 'include/extractAppPackage.nsh'
  const original = fs.readFileSync(path.join(templates, extract), 'utf8')
  fixture(resources => {
    const staged = prepareNsisTemplates(templates, resources)
    const install = fs.readFileSync(path.join(staged, extract), 'utf8')
    assert.match(install, /!include "aino-extract.nsh"/)
    const macro = fs.readFileSync(path.join(staged, 'include/aino-extract.nsh'), 'utf8')
    assert.match(macro, /File \/oname=\$PLUGINSDIR\\7za\.exe/)
    assert.match(macro, /nsExec::ExecToLog .*7za\.exe.*-o\$OUTDIR/)
    assert.match(macro, /SetErrorLevel 2\s+Quit/)
    assert.doesNotMatch(install, /Nsis7z::Extract|CopyFiles/)
    const uninstall = fs.readFileSync(path.join(staged, 'uninstaller.nsh'), 'utf8')
    assert.match(uninstall, /Rename "\$ainoLongInstall\$R0\\\$R2" "\$ainoLongBackup\$R0\\\$R2"/)
    assert.match(uninstall, /Rename "\$ainoLongBackup\$R0\\\$R2" "\$ainoLongInstall\$R0\\\$R2"/)
    assert.match(uninstall, /RMDir \/r \$ainoLongInstall/)
    assert.equal(fs.readFileSync(path.join(staged, 'installer.nsi'), 'utf8'),
      fs.readFileSync(path.join(templates, 'installer.nsi'), 'utf8'))
  })
  assert.equal(fs.readFileSync(path.join(templates, extract), 'utf8'), original)
})

test('refuses to compile if the prepared extractor or the known upstream hooks are missing', () => {
  fixture(resources => {
    const foreign = path.join(resources, 'foreign')
    fs.cpSync(templates, foreign, { recursive: true })
    fs.appendFileSync(path.join(foreign, 'include/extractAppPackage.nsh'), '\n!macro changed_upstream\n!macroend\n')
    assert.throws(() => prepareNsisTemplates(foreign, resources), /extraction template changed/)
    fs.rmSync(path.join(resources, 'sevenZip/bin/7za.exe'))
    assert.throws(() => prepareNsisTemplates(templates, resources), /7za\.exe/)
  })
})
