import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import { v4 as uuid } from 'uuid'
import type { Conversation } from '../../shared/types'
import { getCurrentProject } from '../project-service'

/** Soft cap so project chat history stays lean. */
export const MAX_STORED_CONVERSATIONS = 40

function conversationsDir(): string {
  const project = getCurrentProject()
  if (!project) throw new Error('No project open')
  const dir = join(project.path, '.docspace', 'conversations')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

function readAll(): Conversation[] {
  return readdirSync(conversationsDir())
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      try {
        return JSON.parse(readFileSync(join(conversationsDir(), f), 'utf8')) as Conversation
      } catch {
        return null
      }
    })
    .filter((c): c is Conversation => Boolean(c?.id))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

function pruneConversations(keepIds: string[] = []): void {
  const all = readAll()
  if (all.length <= MAX_STORED_CONVERSATIONS) return
  const keep = new Set(keepIds)
  const removable = all.filter((c) => !keep.has(c.id))
  const overflow = all.length - MAX_STORED_CONVERSATIONS
  for (const conversation of removable.slice(-overflow)) {
    const file = join(conversationsDir(), `${conversation.id}.json`)
    if (existsSync(file)) unlinkSync(file)
  }
}

export function listConversations(): Conversation[] {
  pruneConversations()
  return readAll().slice(0, MAX_STORED_CONVERSATIONS)
}

export function getConversation(id: string): Conversation | null {
  const file = join(conversationsDir(), `${id}.json`)
  if (!existsSync(file)) return null
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Conversation
  } catch {
    return null
  }
}

export function saveConversation(conversation: Conversation): Conversation {
  writeFileSync(
    join(conversationsDir(), `${conversation.id}.json`),
    JSON.stringify(conversation, null, 2)
  )
  pruneConversations([conversation.id])
  return conversation
}

export function deleteConversation(id: string): boolean {
  const file = join(conversationsDir(), `${id}.json`)
  if (!existsSync(file)) return false
  unlinkSync(file)
  return true
}

export function createConversation(
  partial: Pick<Conversation, 'providerId' | 'model' | 'title'>
): Conversation {
  const now = new Date().toISOString()
  const conversation: Conversation = {
    id: uuid(),
    title: partial.title,
    providerId: partial.providerId,
    model: partial.model,
    createdAt: now,
    updatedAt: now,
    messages: []
  }
  return saveConversation(conversation)
}
