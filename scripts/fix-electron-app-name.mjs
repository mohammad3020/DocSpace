/**
 * macOS menu bar title comes from Electron.app Info.plist in development,
 * not from app.setName(). Patch CFBundleName so "npm run dev" shows DocSpace.
 * Packaged builds already use productName from electron-builder.
 */
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const APP_NAME = 'DocSpace'
const require = createRequire(import.meta.url)

function electronDistRoot() {
  try {
    return join(require.resolve('electron/package.json'), '..', 'dist')
  } catch {
    return null
  }
}

function patchPlist(plistPath) {
  if (!existsSync(plistPath)) return false
  for (const key of ['CFBundleName', 'CFBundleDisplayName']) {
    execFileSync('plutil', ['-replace', key, '-string', APP_NAME, plistPath])
  }
  return true
}

if (process.platform !== 'darwin') {
  process.exit(0)
}

const dist = electronDistRoot()
if (!dist) {
  console.warn('[fix-electron-app-name] electron package not found; skip')
  process.exit(0)
}

const targets = [
  join(dist, 'Electron.app', 'Contents', 'Info.plist'),
  // Helper apps also expose names in Activity Monitor / some menus
  join(dist, 'Electron.app', 'Contents', 'Frameworks', 'Electron Helper.app', 'Contents', 'Info.plist'),
  join(dist, 'Electron.app', 'Contents', 'Frameworks', 'Electron Helper (GPU).app', 'Contents', 'Info.plist'),
  join(dist, 'Electron.app', 'Contents', 'Frameworks', 'Electron Helper (Plugin).app', 'Contents', 'Info.plist'),
  join(dist, 'Electron.app', 'Contents', 'Frameworks', 'Electron Helper (Renderer).app', 'Contents', 'Info.plist')
]

let patched = 0
for (const plist of targets) {
  if (patchPlist(plist)) patched += 1
}

if (patched === 0) {
  console.warn('[fix-electron-app-name] no Info.plist found under', dist)
  process.exit(0)
}

console.log(`[fix-electron-app-name] set CFBundleName to ${APP_NAME} (${patched} plist${patched === 1 ? '' : 's'})`)
