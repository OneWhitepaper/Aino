// The NSIS compiler looks up templates relative to app-builder-lib. Redirect
// that one consumer in this builder child, preserving upstream signing and
// the built-in installer script (nsis.script would bypass uninstaller creation).
import path from 'node:path'
import { createRequire, registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)
const dist = path.dirname(require.resolve('app-builder-lib'))
const target = pathToFileURL(path.join(dist, 'targets/win/nsis/nsisUtil.js')).href
const templates = path.join(import.meta.dirname, '../build/prepared-packaging-tools/nsis-templates')
const declaration = 'export const nsisTemplatesDir = getTemplatePath("nsis");'

registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context)
    if (url !== target) return loaded
    const source = loaded.source.toString()
    if (!source.includes(declaration)) throw new Error('electron-builder changed its NSIS template resolver')
    return { ...loaded, source: source.replace(declaration, () => `export const nsisTemplatesDir = ${JSON.stringify(templates)};`) }
  }
})
