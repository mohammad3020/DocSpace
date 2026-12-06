import { DatabaseSync } from 'node:sqlite'
import { app } from 'electron'
import { join } from 'path'
import { existsSync, mkdirSync } from 'fs'
import type { AppSettings, RecentProject } from '../shared/types'

let db: DatabaseSync | null = null

export function getDb(): DatabaseSync {
  if (db) return db
  const dir = join(app.getPath('userData'), 'data')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  db = new DatabaseSync(join(dir, 'docspace.sqlite'))
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS recent_projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      path TEXT NOT NULL UNIQUE,
      last_opened_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS search_cache (
      project_path TEXT NOT NULL,
      file_path TEXT NOT NULL,
      content TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (project_path, file_path)
    );
  `)
  return db
}

export function getAppSettings(): AppSettings {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get('app') as
    | { value: string }
    | undefined
  if (!row) {
    return { theme: 'system', locale: 'en' }
  }
  return JSON.parse(row.value) as AppSettings
}

export function setAppSettings(patch: Partial<AppSettings>): AppSettings {
  const current = getAppSettings()
  const next = { ...current, ...patch }
  getDb()
    .prepare(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    )
    .run('app', JSON.stringify(next))
  return next
}

export function listRecentProjects(): RecentProject[] {
  const rows = getDb()
    .prepare(
      'SELECT id, name, path, last_opened_at as lastOpenedAt FROM recent_projects ORDER BY last_opened_at DESC LIMIT 50'
    )
    .all() as Array<Record<string, string>>
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    path: r.path,
    lastOpenedAt: r.lastOpenedAt
  }))
}

export function upsertRecentProject(project: RecentProject): void {
  getDb()
    .prepare(
      `INSERT INTO recent_projects (id, name, path, last_opened_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(path) DO UPDATE SET
         name = excluded.name,
         id = excluded.id,
         last_opened_at = excluded.last_opened_at`
    )
    .run(project.id, project.name, project.path, project.lastOpenedAt)
}

export function upsertSearchCache(
  projectPath: string,
  filePath: string,
  content: string
): void {
  getDb()
    .prepare(
      `INSERT INTO search_cache (project_path, file_path, content, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(project_path, file_path) DO UPDATE SET
         content = excluded.content,
         updated_at = excluded.updated_at`
    )
    .run(projectPath, filePath, content, new Date().toISOString())
}

export function searchCache(projectPath: string, query: string): string[] {
  const q = `%${query.toLowerCase()}%`
  const rows = getDb()
    .prepare(
      `SELECT file_path FROM search_cache
       WHERE project_path = ? AND lower(content) LIKE ?
       LIMIT 100`
    )
    .all(projectPath, q) as Array<{ file_path: string }>
  return rows.map((r) => r.file_path)
}

export function getCachedContent(projectPath: string, filePath: string): string | null {
  const row = getDb()
    .prepare(
      `SELECT content FROM search_cache WHERE project_path = ? AND file_path = ?`
    )
    .get(projectPath, filePath) as { content: string } | undefined
  return row?.content ?? null
}
