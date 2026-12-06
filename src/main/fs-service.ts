import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'fs'
import { basename, dirname, extname, join, relative, sep } from 'path'
import { dialog, shell } from 'electron'
import type { FileSearchResult, FsEntry, OpenDocument, SearchMatch } from '../shared/types'
import { getCurrentProject } from './project-service'
import { getCachedContent, upsertSearchCache } from './db'
import {
  docxBufferToHtml,
  htmlToDocxBuffer,
  looksLikeHtmlDocx,
  looksLikeZipDocx
} from './docx-service'
import { createBlankXlsxBuffer, csvToXlsxBuffer, xlsxBufferToCsv } from './xlsx-service'
import { createBlankPptxBuffer, pptxBufferToPlainText } from './pptx-service'

const HIDDEN = new Set(['.docspace', '.git', 'node_modules', '.DS_Store'])

function ensureProject(): string {
  const project = getCurrentProject()
  if (!project) throw new Error('No project open')
  return project.path
}

function assertInsideProject(targetPath: string): void {
  const root = ensureProject()
  const rel = relative(root, targetPath)
  if (rel.startsWith('..') || rel === '') {
    // empty relative means same path which is ok for root ops; block escape
  }
  if (rel.startsWith('..')) {
    throw new Error('Path escapes project root')
  }
}

function detectKind(filePath: string): OpenDocument['kind'] {
  const ext = extname(filePath).toLowerCase()
  if (ext === '.md' || ext === '.markdown') return 'markdown'
  if (ext === '.docx') return 'docx'
  if (ext === '.xlsx') return 'xlsx'
  if (ext === '.csv' || ext === '.sheet') return 'csv'
  if (ext === '.pptx') return 'pptx'
  if (ext === '.pdf') return 'pdf'
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'].includes(ext)) return 'image'
  if (
    [
      '.txt',
      '.json',
      '.yaml',
      '.yml',
      '.xml',
      '.html',
      '.css',
      '.js',
      '.ts',
      '.tsx',
      '.jsx',
      '.py',
      '.rs',
      '.go'
    ].includes(ext)
  ) {
    return 'text'
  }
  return 'unknown'
}

export function buildTree(dirPath: string, rootPath: string): FsEntry[] {
  if (!existsSync(dirPath)) return []
  const entries = readdirSync(dirPath, { withFileTypes: true })
    .filter((e) => !HIDDEN.has(e.name) && !e.name.startsWith('.'))
    .sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1
      return a.name.localeCompare(b.name)
    })

  return entries.map((entry) => {
    const full = join(dirPath, entry.name)
    const item: FsEntry = {
      name: entry.name,
      path: full,
      relativePath: relative(rootPath, full).split(sep).join('/'),
      isDirectory: entry.isDirectory()
    }
    if (entry.isDirectory()) {
      item.children = buildTree(full, rootPath)
    }
    return item
  })
}

export function listTree(rootPath?: string): FsEntry[] {
  const root = rootPath ?? ensureProject()
  return buildTree(root, root)
}

export async function readFileDoc(filePath: string): Promise<OpenDocument> {
  assertInsideProject(filePath)
  const kind = detectKind(filePath)
  const stat = statSync(filePath)
  const base = {
    path: filePath,
    relativePath: relative(ensureProject(), filePath).split(sep).join('/'),
    name: basename(filePath),
    kind,
    mtimeMs: stat.mtimeMs
  }

  if (kind === 'docx') {
    const existing = readFileSync(filePath)

    // Migrate empty / HTML-as-.docx files (from early create/save bugs) into real OOXML.
    if (existing.length === 0 || !looksLikeZipDocx(existing)) {
      const seedHtml = looksLikeHtmlDocx(existing)
        ? existing.toString('utf8').trim() || '<p></p>'
        : '<p></p>'
      const repaired = await htmlToDocxBuffer(seedHtml)
      const tmp = `${filePath}.docspace-tmp`
      writeFileSync(tmp, repaired)
      renameSync(tmp, filePath)
      upsertSearchCache(ensureProject(), filePath, seedHtml)
      return { ...base, content: seedHtml, mtimeMs: statSync(filePath).mtimeMs }
    }

    try {
      const content = await docxBufferToHtml(existing)
      upsertSearchCache(ensureProject(), filePath, content)
      return { ...base, content }
    } catch (error) {
      if (error instanceof Error && error.message === 'INVALID_DOCX') {
        throw new Error(
          'This Word file is damaged or not a valid .docx. Create a new document or re-save it in Word.'
        )
      }
      throw error
    }
  }

  if (kind === 'xlsx') {
    const buffer = readFileSync(filePath)
    const content =
      buffer.length === 0 ? '' : await xlsxBufferToCsv(buffer).catch(() => '')
    upsertSearchCache(ensureProject(), filePath, content)
    return { ...base, content }
  }

  if (kind === 'pptx') {
    const buffer = readFileSync(filePath)
    if (buffer.length === 0) {
      const repaired = await createBlankPptxBuffer(basename(filePath, '.pptx') || 'Untitled')
      const tmp = `${filePath}.docspace-tmp`
      writeFileSync(tmp, repaired)
      renameSync(tmp, filePath)
      upsertSearchCache(ensureProject(), filePath, '')
      return { ...base, content: '', mtimeMs: statSync(filePath).mtimeMs }
    }
    const content = await pptxBufferToPlainText(buffer).catch(() => '')
    upsertSearchCache(ensureProject(), filePath, content)
    return { ...base, content: '' }
  }

  if (kind === 'image' || kind === 'pdf') {
    // Binary / special formats: path marker; renderer uses specialized viewers
    return { ...base, content: '' }
  }

  const content = readFileSync(filePath, 'utf8')
  upsertSearchCache(ensureProject(), filePath, content)
  return { ...base, content }
}

export function readBinary(filePath: string): Buffer {
  assertInsideProject(filePath)
  return readFileSync(filePath)
}

export async function writeBinary(filePath: string, data: Buffer | Uint8Array): Promise<void> {
  assertInsideProject(filePath)
  const dir = dirname(filePath)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const tmp = `${filePath}.docspace-tmp`
  writeFileSync(tmp, data)
  renameSync(tmp, filePath)
  const kind = detectKind(filePath)
  if (kind === 'docx') {
    try {
      const html = await docxBufferToHtml(Buffer.from(data))
      upsertSearchCache(ensureProject(), filePath, html)
    } catch {
      // Cache refresh is best-effort after native Word saves.
    }
  } else if (kind === 'xlsx') {
    try {
      const csv = await xlsxBufferToCsv(Buffer.from(data))
      upsertSearchCache(ensureProject(), filePath, csv)
    } catch {
      // best-effort
    }
  } else if (kind === 'pptx') {
    try {
      const text = await pptxBufferToPlainText(Buffer.from(data))
      upsertSearchCache(ensureProject(), filePath, text)
    } catch {
      // best-effort
    }
  }
}

export async function atomicWrite(filePath: string, content: string): Promise<void> {
  assertInsideProject(filePath)
  const dir = dirname(filePath)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const tmp = `${filePath}.docspace-tmp`
  const kind = detectKind(filePath)

  if (kind === 'docx') {
    const buffer = await htmlToDocxBuffer(content || '<p></p>')
    writeFileSync(tmp, buffer)
    renameSync(tmp, filePath)
    upsertSearchCache(ensureProject(), filePath, content || '<p></p>')
    return
  }

  if (kind === 'xlsx') {
    const buffer = content.trim()
      ? await csvToXlsxBuffer(content)
      : await createBlankXlsxBuffer()
    writeFileSync(tmp, buffer)
    renameSync(tmp, filePath)
    const csv = content.trim() || (await xlsxBufferToCsv(buffer).catch(() => ''))
    upsertSearchCache(ensureProject(), filePath, csv)
    return
  }

  if (kind === 'pptx') {
    const buffer = await createBlankPptxBuffer(basename(filePath, '.pptx') || 'Untitled')
    writeFileSync(tmp, buffer)
    renameSync(tmp, filePath)
    upsertSearchCache(ensureProject(), filePath, '')
    return
  }

  writeFileSync(tmp, content, 'utf8')
  renameSync(tmp, filePath)
  upsertSearchCache(ensureProject(), filePath, content)
}

export async function createFile(
  parentPath: string,
  name: string,
  content = ''
): Promise<string> {
  assertInsideProject(parentPath)
  const full = join(parentPath, name)
  if (existsSync(full)) throw new Error('File already exists')
  const kind = detectKind(full)
  const seed =
    kind === 'docx' && !content.trim()
      ? '<p></p>'
      : kind === 'xlsx' && !content.trim()
        ? ''
        : kind === 'pptx' && !content.trim()
          ? ''
          : kind === 'csv' && !content.trim()
            ? 'Column1,Column2\n'
            : content
  await atomicWrite(full, seed)
  return full
}

export function createFolder(parentPath: string, name: string): string {
  assertInsideProject(parentPath)
  const safeName = basename(name.trim())
  if (!safeName || safeName === '.' || safeName === '..') {
    throw new Error('Invalid folder name')
  }
  const full = join(parentPath, safeName)
  const rel = relative(ensureProject(), full)
  if (!rel || rel.startsWith('..')) {
    throw new Error('Path escapes project root')
  }
  if (existsSync(full)) {
    throw new Error('Folder already exists')
  }
  mkdirSync(full, { recursive: false })
  return full
}

export function renamePath(targetPath: string, newName: string): string {
  assertInsideProject(targetPath)
  const safeName = basename(newName.trim())
  if (!safeName || safeName === '.' || safeName === '..') {
    throw new Error('Invalid name')
  }
  const dest = join(dirname(targetPath), safeName)
  if (dest === targetPath) return dest
  if (existsSync(dest)) throw new Error('A file or folder with that name already exists')
  const rel = relative(ensureProject(), dest)
  if (!rel || rel.startsWith('..')) throw new Error('Path escapes project root')
  renameSync(targetPath, dest)
  return dest
}

export function deletePath(targetPath: string): void {
  assertInsideProject(targetPath)
  const root = ensureProject()
  if (targetPath === root) throw new Error('Cannot delete project root')
  rmSync(targetPath, { recursive: true, force: true })
}

export function movePath(fromPath: string, toDir: string): string {
  assertInsideProject(fromPath)
  assertInsideProject(toDir)
  const root = ensureProject()
  if (fromPath === root) throw new Error('Cannot move project root')
  if (!existsSync(toDir) || !statSync(toDir).isDirectory()) {
    throw new Error('Destination is not a folder')
  }
  // Prevent moving a folder into itself or a descendant
  const normalizedFrom = fromPath.endsWith(sep) ? fromPath.slice(0, -1) : fromPath
  if (toDir === normalizedFrom || toDir.startsWith(normalizedFrom + sep)) {
    throw new Error('Cannot move a folder into itself')
  }
  if (dirname(fromPath) === toDir) {
    return fromPath
  }
  const dest = join(toDir, basename(fromPath))
  if (existsSync(dest)) {
    throw new Error('An item with that name already exists in the destination')
  }
  const rel = relative(root, dest)
  if (!rel || rel.startsWith('..')) throw new Error('Path escapes project root')
  renameSync(fromPath, dest)
  return dest
}

export function revealInFolder(targetPath: string): void {
  assertInsideProject(targetPath)
  shell.showItemInFolder(targetPath)
}

export function duplicatePath(targetPath: string): string {
  assertInsideProject(targetPath)
  const dir = dirname(targetPath)
  const base = basename(targetPath)
  const ext = extname(base)
  const stem = ext ? base.slice(0, -ext.length) : base
  let candidate = join(dir, `${stem} copy${ext}`)
  let n = 2
  while (existsSync(candidate)) {
    candidate = join(dir, `${stem} copy ${n}${ext}`)
    n += 1
  }
  const rel = relative(ensureProject(), candidate)
  if (!rel || rel.startsWith('..')) throw new Error('Path escapes project root')
  if (statSync(targetPath).isDirectory()) {
    cpSync(targetPath, candidate, { recursive: true })
  } else {
    copyFileSync(targetPath, candidate)
  }
  return candidate
}

const TEXT_EXTS = new Set([
  '.md',
  '.markdown',
  '.txt',
  '.json',
  '.yaml',
  '.yml',
  '.xml',
  '.html',
  '.css',
  '.js',
  '.ts',
  '.tsx',
  '.jsx',
  '.csv',
  '.py',
  '.rs',
  '.go',
  '.java',
  '.kt',
  '.swift',
  '.rb',
  '.php',
  '.sh',
  '.toml',
  '.ini',
  '.env',
  '.gitignore',
  '.doc',
  '.sheet'
])

function isSearchableText(filePath: string): boolean {
  const ext = extname(filePath).toLowerCase()
  if (TEXT_EXTS.has(ext)) return true
  const kind = detectKind(filePath)
  return kind === 'markdown' || kind === 'text' || kind === 'csv'
}

function collectLineMatches(content: string, query: string): SearchMatch[] {
  const needle = query.toLowerCase()
  const lines = content.split(/\r?\n/)
  const matches: SearchMatch[] = []
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const lower = raw.toLowerCase()
    let from = 0
    while (from < lower.length) {
      const idx = lower.indexOf(needle, from)
      if (idx === -1) break
      const contextStart = Math.max(0, idx - 40)
      const contextEnd = Math.min(raw.length, idx + needle.length + 80)
      const preview = raw.slice(contextStart, contextEnd)
      matches.push({
        line: i + 1,
        column: idx + 1,
        preview,
        matchStart: idx - contextStart,
        matchLength: needle.length
      })
      if (matches.length >= 50) return matches
      from = idx + Math.max(needle.length, 1)
    }
  }
  return matches
}

function readSearchableContent(root: string, filePath: string): string | null {
  const cached = getCachedContent(root, filePath)
  if (cached != null) return cached
  if (!isSearchableText(filePath)) return null
  try {
    const content = readFileSync(filePath, 'utf8')
    if (content.length > 1_500_000) return null
    upsertSearchCache(root, filePath, content)
    return content
  } catch {
    return null
  }
}

export function searchFiles(query: string): FileSearchResult[] {
  const root = ensureProject()
  const q = query.trim()
  if (!q) return []
  const lower = q.toLowerCase()
  const results = new Map<string, FileSearchResult>()

  const ensureResult = (full: string): FileSearchResult => {
    let entry = results.get(full)
    if (!entry) {
      entry = {
        name: basename(full),
        path: full,
        relativePath: relative(root, full).split(sep).join('/'),
        filenameMatch: false,
        matches: []
      }
      results.set(full, entry)
    }
    return entry
  }

  const walk = (dir: string): void => {
    if (results.size >= 200) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (HIDDEN.has(entry.name) || entry.name.startsWith('.')) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
        continue
      }
      const filenameMatch = entry.name.toLowerCase().includes(lower)
      const content = readSearchableContent(root, full)
      const lineMatches = content ? collectLineMatches(content, q) : []
      if (!filenameMatch && lineMatches.length === 0) continue
      const result = ensureResult(full)
      result.filenameMatch = filenameMatch
      result.matches = lineMatches.slice(0, 20)
      if (results.size >= 200) return
    }
  }

  walk(root)
  return [...results.values()].slice(0, 100)
}

export async function selectFolder(): Promise<string | null> {
  const result = await dialog.showOpenDialog({
    properties: ['openDirectory', 'createDirectory']
  })
  if (result.canceled || !result.filePaths[0]) return null
  return result.filePaths[0]
}

export function readTextIfExists(filePath: string): string | null {
  if (!existsSync(filePath)) return null
  const kind = detectKind(filePath)
  if (kind === 'markdown' || kind === 'text' || kind === 'csv') {
    return readFileSync(filePath, 'utf8')
  }
  // DOCX / PPTX: prefer search-cache text populated on open/save.
  if (kind === 'docx' || kind === 'pptx') {
    return getCachedContent(ensureProject(), filePath) ?? null
  }
  return null
}
