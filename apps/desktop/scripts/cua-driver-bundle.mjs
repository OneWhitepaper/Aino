import path from 'node:path'

/**
 * The PM-staged CuaDriver.app is shipped with the vendor's seal and identity.
 * Treat its root and descendants as one unit, not other bundles with the same name.
 * @param {string} payload @param {string} file
 */
export function isCuaDriverBundlePath(payload, file) {
  const [tools, entry, bundle] = path.relative(payload, file).split(path.sep)
  return tools === 'tools' && bundle === 'CuaDriver.app' && /^cua-driver-.+-darwin-(arm64|x64)$/.test(entry)
}
