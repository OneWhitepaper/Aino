import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

/** @param {string} file @param {string} expected @param {string} stage */
function checkedTemplate(file, expected, stage) {
  const text = fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
  if (createHash('sha256').update(text).digest('hex') !== expected) {
    throw new Error(`electron-builder NSIS ${stage} template changed; revalidate the long-path installer`)
  }
  return text
}

/** Stage the locked builder templates without mutating node_modules. Keep its
 * installer lifecycle; replace only the old extractor and Win32 path operands.
 * @param {string} templates @param {string} tools The relocated, verified toolsets.
 */
export function prepareNsisTemplates(templates, tools) {
  const extractFile = 'include/extractAppPackage.nsh'
  const uninstallFile = 'uninstaller.nsh'
  const extract = checkedTemplate(path.join(templates, extractFile),
    'e4174388a0f7a1df0b85a0742aa1ea7a4b2b18f9f29dccd6ef10a66212f68148', 'extraction')
  const uninstall = checkedTemplate(path.join(templates, uninstallFile),
    '9ee2dac4593478083e8aa6f8487287ce9401006ccd50ecc538871d133ea4a42c', 'uninstall')
  for (const file of ['bin/7za.exe', 'LICENSE.txt', 'COPYING']) {
    const asset = path.join(tools, 'sevenZip', file)
    if (!fs.statSync(asset, { throwIfNoEntry: false })?.isFile()) throw new Error(`Prepared NSIS extractor is missing: ${asset}`)
  }
  const staged = path.join(tools, 'nsis-templates')
  fs.rmSync(staged, { recursive: true, force: true })
  fs.cpSync(templates, staged, { recursive: true })
  fs.copyFileSync(path.join(import.meta.dirname, 'nsis-extract.nsh'), path.join(staged, 'include/aino-extract.nsh'))
  fs.writeFileSync(path.join(staged, extractFile), extract.slice(0, extract.indexOf('!macro extractUsing7za FILE')) +
    '!include "aino-extract.nsh"\n')
  // Preserve the upstream move/restore sequence; \? paths work without registry
  // changes, including when old-install in the temp directory is deeper than INSTDIR.
  const longPaths = uninstall.replace('Function un.checkAppRunning',
    'Var ainoLongInstall\nVar ainoLongBackup\n\nFunction un.checkAppRunning')
    .replace('  # delete the installed files', String.raw`  StrCpy $ainoLongInstall "\\?\$INSTDIR"
  StrCpy $ainoLongBackup "\\?\$PLUGINSDIR\old-install"

  # delete the installed files`)
    .replaceAll(String.raw`$INSTDIR$R0`, '$ainoLongInstall$R0')
    .replaceAll(String.raw`$PLUGINSDIR\old-install$R0`, '$ainoLongBackup$R0')
    .replace('RMDir /r $INSTDIR', 'RMDir /r $ainoLongInstall')
  fs.writeFileSync(path.join(staged, uninstallFile), longPaths)
  return staged
}
