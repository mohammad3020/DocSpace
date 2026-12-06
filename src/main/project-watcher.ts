import { watch, type FSWatcher } from 'chokidar'
import { BrowserWindow } from 'electron'
import { basename } from 'path'
import { IPC } from '../shared/ipc'

let watcher: FSWatcher | null = null
let watchedPath: string | null = null
let debounceTimer: NodeJS.Timeout | null = null
let suppressUntil = 0

const IGNORE_DIR_NAMES = new Set([
  'node_modules',
  '.git',
  '.docspace',
  '.DS_Store',
  'Thumbs.db',
  'desktop.ini'
])

function shouldIgnore(path: string): boolean {
  const name = basename(path)
  if (IGNORE_DIR_NAMES.has(name)) return true
  if (name.endsWith('.docspace-tmp')) return true
  if (name.startsWith('~$')) return true // Office lock files (Windows)
  // Ignore any path segment that matches ignored dirs
  const parts = path.split(/[/\\]/)
  return parts.some((p) => IGNORE_DIR_NAMES.has(p))
}

function broadcastTreeChanged(): void {
  if (Date.now() < suppressUntil) return
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send(IPC.fs.treeChanged)
    }
  }
}

function scheduleNotify(): void {
  if (Date.now() < suppressUntil) return
  if (debounceTimer) clearTimeout(debounceTimer)
  // Slightly longer on Windows where FS events can burst more.
  const delay = process.platform === 'win32' ? 450 : 300
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    broadcastTreeChanged()
  }, delay)
}

/** Ignore watcher-driven refreshes briefly after our own FS writes. */
export function suppressWatcher(ms?: number): void {
  // Windows often surfaces rename/temp events a bit later than the write call.
  const duration = ms ?? (process.platform === 'win32' ? 900 : 600)
  suppressUntil = Date.now() + duration
  if (debounceTimer) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
}

export async function stopProjectWatcher(): Promise<void> {
  if (debounceTimer) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
  const current = watcher
  watcher = null
  watchedPath = null
  if (current) {
    await current.close().catch(() => undefined)
  }
}

export async function startProjectWatcher(projectPath: string): Promise<void> {
  if (watchedPath === projectPath && watcher) return
  await stopProjectWatcher()

  const isWin = process.platform === 'win32'

  watcher = watch(projectPath, {
    ignoreInitial: true,
    persistent: true,
    // Native events on macOS/Windows when available; avoid constant polling.
    usePolling: false,
    // Windows can emit partial write events; wait briefly for stability.
    awaitWriteFinish: {
      stabilityThreshold: isWin ? 200 : 120,
      pollInterval: isWin ? 100 : 80
    },
    ignored: (path) => shouldIgnore(path),
    // Depth unlimited but ignored dirs cut cost
    followSymlinks: false,
    atomic: true
  })

  watchedPath = projectPath

  // Structural events only — content edits (`change`) don't alter the tree UI
  // and would thrash refresh on autosave / external editors.
  watcher.on('all', (event) => {
    if (event === 'add' || event === 'addDir' || event === 'unlink' || event === 'unlinkDir') {
      scheduleNotify()
    }
  })

  watcher.on('error', (err) => {
    console.warn('Project watcher error', err)
  })
}
