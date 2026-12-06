import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'fs'
import { dirname, join, relative } from 'path'
import { v4 as uuid } from 'uuid'
import type { ChangeSet, FileChange } from '../../shared/types'
import { getCurrentProject } from '../project-service'
import { atomicWrite, deletePath, movePath, renamePath } from '../fs-service'

function absoluteInsideProject(projectPath: string, relativePath: string): string {
  const cleaned = relativePath.replace(/^[/\\]+/, '').replace(/[/\\]+$/, '')
  const absolute = join(projectPath, cleaned)
  const rel = relative(projectPath, absolute)
  if (!cleaned || rel.startsWith('..')) {
    throw new Error('Path escapes project root')
  }
  return absolute
}

function historyDir(): string {
  const project = getCurrentProject()
  if (!project) throw new Error('No project open')
  const dir = join(project.path, '.docspace', 'history')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

export function listChangeSets(): ChangeSet[] {
  return readdirSync(historyDir())
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(historyDir(), f), 'utf8')) as ChangeSet)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export function saveChangeSet(changeSet: ChangeSet): ChangeSet {
  writeFileSync(join(historyDir(), `${changeSet.id}.json`), JSON.stringify(changeSet, null, 2))
  return changeSet
}

async function applyChangesToDisk(changes: FileChange[]): Promise<void> {
  const project = getCurrentProject()
  if (!project) throw new Error('No project open')

  for (const change of changes) {
    const absolute = absoluteInsideProject(project.path, change.path)
    switch (change.operation) {
      case 'mkdir':
        mkdirSync(absolute, { recursive: true })
        break
      case 'create':
      case 'update':
        if (change.after != null) {
          mkdirSync(dirname(absolute), { recursive: true })
          await atomicWrite(absolute, change.after)
        }
        break
      case 'delete':
        if (existsSync(absolute)) deletePath(absolute)
        break
      case 'rename':
        if (change.toPath) {
          renamePath(absolute, change.toPath.split('/').pop()!)
        }
        break
      case 'move':
        if (change.toPath) {
          movePath(absolute, join(project.path, dirname(change.toPath)))
        }
        break
      default:
        break
    }
  }
}

async function revertChangesOnDisk(changes: FileChange[]): Promise<void> {
  const project = getCurrentProject()
  if (!project) throw new Error('No project open')

  // Reverse order so rename/move/create/mkdir undo cleanly.
  for (const change of [...changes].reverse()) {
    const absolute = absoluteInsideProject(project.path, change.path)
    switch (change.operation) {
      case 'mkdir':
        if (existsSync(absolute) && statSync(absolute).isDirectory()) {
          deletePath(absolute)
        }
        break
      case 'create':
        if (existsSync(absolute)) deletePath(absolute)
        break
      case 'update':
        if (change.before != null) {
          mkdirSync(dirname(absolute), { recursive: true })
          await atomicWrite(absolute, change.before)
        } else if (existsSync(absolute)) {
          deletePath(absolute)
        }
        break
      case 'delete':
        if (change.before != null) {
          mkdirSync(dirname(absolute), { recursive: true })
          await atomicWrite(absolute, change.before)
        }
        break
      case 'rename':
        if (change.toPath) {
          const renamed = join(dirname(absolute), change.toPath.split('/').pop()!)
          if (existsSync(renamed)) renamePath(renamed, change.path.split('/').pop()!)
        }
        break
      case 'move':
        if (change.toPath) {
          const moved = join(project.path, change.toPath)
          if (existsSync(moved)) movePath(moved, dirname(absolute))
        }
        break
      default:
        break
    }
  }
}

/** Create a change set, write it to disk immediately, and leave it pending review (proposed). */
export async function createChangeSet(input: {
  conversationId?: string
  summary: string
  changes: FileChange[]
}): Promise<ChangeSet> {
  const changeSet: ChangeSet = {
    id: uuid(),
    conversationId: input.conversationId,
    createdAt: new Date().toISOString(),
    summary: input.summary,
    changes: input.changes,
    status: 'proposed'
  }
  await applyChangesToDisk(changeSet.changes)
  return saveChangeSet(changeSet)
}

export function getChangeSet(id: string): ChangeSet | null {
  const file = join(historyDir(), `${id}.json`)
  if (!existsSync(file)) return null
  return JSON.parse(readFileSync(file, 'utf8')) as ChangeSet
}

/**
 * Finalize a pending change set (Cursor "Keep").
 * Files are already on disk from create; this only clears the review state.
 * Re-applies for legacy proposed sets that were never written.
 */
export async function applyChangeSet(id: string): Promise<ChangeSet> {
  const changeSet = getChangeSet(id)
  if (!changeSet) throw new Error('Change set not found')
  if (changeSet.status === 'accepted') return changeSet
  if (changeSet.status === 'proposed') {
    // Idempotent: ensure disk matches `after` (covers older unapplied proposals).
    await applyChangesToDisk(changeSet.changes)
  }
  changeSet.status = 'accepted'
  return saveChangeSet(changeSet)
}

/** Alias used by renderer for Cursor-style Keep. */
export async function keepChangeSet(id: string): Promise<ChangeSet> {
  return applyChangeSet(id)
}

/** Undo agent edits and mark rejected. */
export async function rejectChangeSet(id: string): Promise<ChangeSet> {
  const changeSet = getChangeSet(id)
  if (!changeSet) throw new Error('Change set not found')
  if (changeSet.status === 'proposed') {
    await revertChangesOnDisk(changeSet.changes)
  }
  changeSet.status = 'rejected'
  return saveChangeSet(changeSet)
}

/** Keep every proposed change set tied to a conversation (e.g. chat tab closed). */
export async function keepChangeSetsForConversation(conversationId: string): Promise<ChangeSet[]> {
  const pending = listChangeSets().filter(
    (cs) => cs.conversationId === conversationId && cs.status === 'proposed'
  )
  const kept: ChangeSet[] = []
  for (const cs of pending) {
    kept.push(await applyChangeSet(cs.id))
  }
  return kept
}

// silence unused import if tree-shaken oddly
void renameSync
