import { existsSync, readdirSync, statSync } from 'fs'
import { join, relative, sep } from 'path'
import { v4 as uuid } from 'uuid'
import type {
  ChatMessage,
  ChatRequest,
  ChatResponse,
  ChatStreamEvent,
  ChatStreamStartResult,
  Conversation,
  FileChange
} from '../../shared/types'
import { getCurrentProject } from '../project-service'
import { readTextIfExists } from '../fs-service'
import { activeRulesForTask } from './rules'
import { formatRulesForPrompt } from './rule-utils'
import {
  completeChat,
  providerSupportsNativeTools,
  runChatTurn,
  type ProviderChatMessage
} from './providers'
import { createConversation, getConversation, saveConversation } from './conversations'
import { createChangeSet } from './changesets'
import { toolsForMode, toOpenAiTools } from './tools/definitions'
import { executeToolCall } from './tools/execute'
import { extractUrls, fetchUrlText, webSearch } from './tools/web'
import { extractFileOperationBlocks } from '../../shared/file-operation-fence'
import { replaceOnce } from '../../shared/text-replace'

const activeControllers = new Map<string, AbortController>()
const MAX_TOOL_ROUNDS = 8
const HIDDEN = new Set(['.docspace', '.git', 'node_modules', '.DS_Store'])

function collectFiles(dir: string, root: string, acc: string[] = [], limit = 40): string[] {
  if (acc.length >= limit) return acc
  for (const name of readdirSync(dir)) {
    if (name === '.docspace' || name === '.git' || name.startsWith('.')) continue
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) collectFiles(full, root, acc, limit)
    else if (/\.(md|txt|csv|json|yml|yaml|docx)$/i.test(name)) {
      acc.push(full)
      if (acc.length >= limit) break
    }
  }
  return acc
}

function listProjectTree(root: string, limit = 180): string[] {
  const out: string[] = []
  const walk = (dir: string): void => {
    if (out.length >= limit) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (HIDDEN.has(entry.name) || entry.name.startsWith('.')) continue
      const full = join(dir, entry.name)
      const rel = relative(root, full).split(sep).join('/')
      if (entry.isDirectory()) {
        out.push(`${rel}/`)
        walk(full)
      } else {
        out.push(rel)
      }
      if (out.length >= limit) return
    }
  }
  walk(root)
  return out
}

function gatherContext(request: ChatRequest): {
  text: string
  paths: string[]
  mentionedPaths: string[]
} {
  const project = getCurrentProject()
  if (!project) throw new Error('No project open')
  const paths = new Set<string>()
  const attachedFiles = new Set<string>()
  const originalMentions: string[] = []

  const addFile = (p?: string): void => {
    if (!p) return
    if (existsSync(p) && statSync(p).isFile()) paths.add(p)
  }

  const addMention = (p?: string): void => {
    if (!p || !existsSync(p)) return
    const st = statSync(p)
    originalMentions.push(p)
    if (st.isDirectory()) {
      collectFiles(p, project.path).forEach((file) => {
        paths.add(file)
        attachedFiles.add(file)
      })
      return
    }
    if (st.isFile()) {
      paths.add(p)
      attachedFiles.add(p)
    }
  }

  addFile(request.currentDocumentPath)
  ;(request.selectedPaths ?? []).forEach(addMention)

  const toRel = (p: string): string => relative(project.path, p).split(sep).join('/')
  const attachedRels = new Set([...attachedFiles].map(toRel))
  const chunks: string[] = []

  const tree = listProjectTree(project.path)
  chunks.push(
    `Project file tree (use search_files / read_file / list_dir for details):\n${tree
      .map((p) => `- ${p}`)
      .join('\n')}${tree.length >= 180 ? '\n- …' : ''}`
  )

  if (originalMentions.length > 0) {
    chunks.push(
      `User explicitly attached:\n${originalMentions
        .map((p) => {
          const rel = toRel(p)
          const kind = existsSync(p) && statSync(p).isDirectory() ? 'folder' : 'file'
          return `- ${kind}: ${rel}`
        })
        .join('\n')}`
    )
  }

  for (const p of paths) {
    const content = readTextIfExists(p)
    if (!content) continue
    const rel = toRel(p)
    const truncated = content.length > 8000 ? `${content.slice(0, 8000)}\n\n[truncated]` : content
    const tag = attachedRels.has(rel) ? '### ATTACHED FILE' : '### OPEN FILE'
    chunks.push(`${tag}: ${rel}\n\`\`\`\n${truncated}\n\`\`\``)
  }

  return {
    text: chunks.join('\n\n'),
    paths: [...paths],
    mentionedPaths: originalMentions.map((p) => {
      const rel = toRel(p)
      return existsSync(p) && statSync(p).isDirectory() ? `${rel}/` : rel
    })
  }
}

function normalizeOperation(raw: string): FileChange['operation'] | null {
  const key = raw.trim().toLowerCase().replace(/_/g, '-')
  switch (key) {
    case 'create':
    case 'add':
    case 'write':
      return 'create'
    case 'update':
    case 'edit':
    case 'modify':
    case 'patch':
    case 'replace':
      return 'update'
    case 'mkdir':
    case 'create-folder':
    case 'createfolder':
    case 'folder':
      return 'mkdir'
    case 'delete':
    case 'remove':
      return 'delete'
    case 'rename':
      return 'rename'
    case 'move':
      return 'move'
    default:
      return null
  }
}

function normalizeRelPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '')
}

/** Fallback for models that still emit fenced file-operation blocks. */
function parseFileOps(assistantText: string): FileChange[] {
  const changes: FileChange[] = []
  for (const block of extractFileOperationBlocks(assistantText)) {
    try {
      const raw = JSON.parse(block.json) as {
        operation: string
        path: string
        content?: string
        search?: string
        replace?: string
        replacement?: string
        fromPath?: string
        toPath?: string
      }
      const operation = normalizeOperation(raw.operation ?? '')
      const path = normalizeRelPath(raw.path ?? '')
      if (!operation || !path) continue
      const search = typeof raw.search === 'string' ? raw.search : undefined
      const replacement =
        typeof raw.replace === 'string'
          ? raw.replace
          : typeof raw.replacement === 'string'
            ? raw.replacement
            : undefined
      const partialEdit =
        raw.operation.trim().toLowerCase() === 'replace' ||
        (operation === 'update' && search !== undefined)
      if (partialEdit && (search === undefined || replacement === undefined)) continue
      if (
        !partialEdit &&
        (operation === 'create' || operation === 'update') &&
        typeof raw.content !== 'string'
      ) {
        continue
      }

      const project = getCurrentProject()!
      const absolute = join(project.path, path)
      const existingContent = readTextIfExists(absolute) ?? undefined
      let after = raw.content
      if (partialEdit) {
        if (existingContent == null) continue
        after = replaceOnce(existingContent, search!, replacement!)
      }
      const effectiveOp =
        operation === 'create' && existsSync(absolute) ? 'update' : operation
      const before =
        effectiveOp === 'update' || effectiveOp === 'delete' ? existingContent : undefined

      changes.push({
        path,
        operation: effectiveOp,
        before,
        after: effectiveOp === 'mkdir' ? undefined : after,
        fromPath: raw.fromPath ? normalizeRelPath(raw.fromPath) : undefined,
        toPath: raw.toPath ? normalizeRelPath(raw.toPath) : undefined
      })
    } catch {
      // ignore malformed blocks
    }
  }
  return changes
}

function summarizeFileChanges(fileChanges: FileChange[]): string {
  if (fileChanges.length === 1) {
    const c = fileChanges[0]
    switch (c.operation) {
      case 'mkdir':
        return `Created folder ${c.path}`
      case 'create':
        return `Created ${c.path}`
      case 'update':
        return `Edited ${c.path}`
      case 'delete':
        return `Deleted ${c.path}`
      case 'rename':
        return `Renamed ${c.path}`
      case 'move':
        return `Moved ${c.path}`
      default:
        return `Changed ${c.path}`
    }
  }
  const folders = fileChanges.filter((c) => c.operation === 'mkdir').length
  const files = fileChanges.length - folders
  if (folders > 0 && files === 0) {
    return `Created ${folders} folders`
  }
  if (folders > 0) {
    return `Changed ${files} files and ${folders} folders`
  }
  return `Edited ${fileChanges.length} files`
}

function buildSystemPrompt(
  request: ChatRequest,
  rulesText: string,
  contextText: string,
  toolsSupported: boolean
): string {
  const mode = request.mode === 'ask' ? 'ask' : 'agent'
  const toolGuide = toolsSupported
    ? [
        'You have live tools: web_search, fetch_url, search_files, read_file, list_dir' +
          (mode === 'agent' ? ', and apply_file_change.' : '.'),
        'You CAN access the internet through web_search and fetch_url. Never say you cannot browse or search the web.',
        'If the user pastes a URL or asks what a site/page is about: call fetch_url on that URL (or use prefetched URL context if already present), then answer from the fetched text.',
        'If the user asks to search, look up, or find current information: call web_search first. Use fetch_url on the best result when you need more detail.',
        'Use search_files / read_file / list_dir before inventing project paths.',
        'Cite file paths and source URLs you used.',
        mode === 'agent'
          ? 'When the user asks to edit an existing file, call apply_file_change with operation "replace": search is the exact current text (unique in the file) and replace is only the new text for that span. Do not resend the rest of the file. Use operation "create" with full content only for a new file. Do not only describe the plan.'
          : 'Do not modify files. If the user wants edits, explain them and suggest Agent mode.'
      ]
    : [
        'Native tools are unavailable on this provider auth path.',
        mode === 'agent'
          ? [
              'When editing an existing file, change only the requested span. Do not resend the file.',
              '```file-operation',
              '{"operation":"replace","path":"notes/fa.md","search":"# Old title","replace":"# New title"}',
              '```',
              'search is copied verbatim from the file and must occur once. replace is only the new text for that span. Every other line stays as it is.',
              'Use {"operation":"create","path":"relative/path.md","content":"full new file"} only when the file does not exist yet.',
              'mkdir, delete, rename, and move still use operation plus path and optional toPath.'
            ].join('\n')
          : 'Do NOT propose file-operation blocks. Answer using project context only.'
      ]

  return [
    'You are DocSpace, an AI assistant inside a local-first document workspace.',
    'Prefer explicitly attached files/folders when the user mentions them.',
    'Cite file paths and source URLs you used.',
    `Mode: ${mode === 'ask' ? 'Ask (read-only).' : 'Agent (can change project files).'}`,
    ...toolGuide,
    rulesText ? `Workspace rules:\n${rulesText}` : '',
    contextText ? `Project context:\n${contextText}` : 'No file context attached.'
  ]
    .filter(Boolean)
    .join('\n\n')
}

function ensureConversation(request: ChatRequest): Conversation {
  let conversation = request.conversationId ? getConversation(request.conversationId) : null
  if (!conversation) {
    conversation = createConversation({
      providerId: request.providerId,
      model: request.model,
      title: request.message.slice(0, 60) || 'New conversation'
    })
  } else {
    conversation.providerId = request.providerId
    conversation.model = request.model
  }
  return conversation
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const name = 'name' in err ? String((err as { name?: unknown }).name) : ''
  return name === 'AbortError'
}

export function abortChatStream(requestId: string): boolean {
  const controller = activeControllers.get(requestId)
  if (!controller) return false
  controller.abort()
  return true
}

export async function startChatStream(
  request: ChatRequest,
  emit: (event: ChatStreamEvent) => void
): Promise<ChatStreamStartResult> {
  const project = getCurrentProject()
  if (!project) throw new Error('No project open')

  const requestId = uuid()
  const controller = new AbortController()
  activeControllers.set(requestId, controller)

  const conversation = ensureConversation(request)
  const userMessage: ChatMessage = {
    id: uuid(),
    role: 'user',
    content: request.message,
    createdAt: new Date().toISOString()
  }
  const assistantMessage: ChatMessage = {
    id: uuid(),
    role: 'assistant',
    content: '',
    createdAt: new Date().toISOString()
  }

  conversation.messages.push(userMessage)
  conversation.messages.push(assistantMessage)
  conversation.updatedAt = new Date().toISOString()
  if (conversation.title === 'New conversation') {
    conversation.title = request.message.slice(0, 60)
  }
  saveConversation(conversation)

  const base = { requestId, conversationId: conversation.id }

  emit({ ...base, type: 'started', phase: 'started', conversation })
  emit({ ...base, type: 'user_message', message: userMessage })
  emit({
    ...base,
    type: 'assistant_start',
    message: assistantMessage,
    phase: 'reading',
    statusLabel: 'Reading your workspace…'
  })
  emit({
    ...base,
    type: 'status',
    phase: 'reading',
    statusLabel: 'Reading your workspace…'
  })

  void (async () => {
    try {
      const mode = request.mode === 'ask' ? 'ask' : 'agent'
      const rules = activeRulesForTask('chat')
      emit({
        ...base,
        type: 'status',
        phase: 'reading',
        statusLabel: 'Gathering relevant files…'
      })
      const gathered = gatherContext(request)
      let contextText = gathered.text
      const { paths, mentionedPaths } = gathered

      // Prefetch web context even if the model forgets to call tools.
      const urls = extractUrls(request.message).slice(0, 3)
      const asksWebSearch =
        urls.length === 0 &&
        /\b(search|google|look\s*up|find\s+online|web\s+search|internet|سرچ|جستجو|اینترنت|گوگل)\b/i.test(
          request.message
        )

      if (urls.length > 0) {
        emit({
          ...base,
          type: 'status',
          phase: 'tool',
          toolName: 'fetch_url',
          statusLabel:
            urls.length === 1
              ? `Fetching ${urls[0].slice(0, 80)}…`
              : `Fetching ${urls.length} links…`
        })
        const fetchedChunks: string[] = []
        for (const url of urls) {
          if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError')
          try {
            const page = await fetchUrlText(url, 12000, controller.signal)
            fetchedChunks.push(
              `### FETCHED URL: ${page.url}${page.title ? `\nTitle: ${page.title}` : ''}\n\`\`\`\n${page.text}\n\`\`\``
            )
          } catch (err) {
            fetchedChunks.push(
              `### FETCHED URL FAILED: ${url}\n${err instanceof Error ? err.message : 'Fetch failed'}`
            )
          }
        }
        if (fetchedChunks.length) {
          contextText = `${contextText}\n\nPrefetched web pages for this question:\n\n${fetchedChunks.join('\n\n')}`
        }
      } else if (asksWebSearch) {
        const query = request.message.replace(/\s+/g, ' ').trim().slice(0, 180)
        emit({
          ...base,
          type: 'status',
          phase: 'tool',
          toolName: 'web_search',
          statusLabel: `Searching the web for “${query.slice(0, 60)}”…`
        })
        try {
          const hits = await webSearch(query, 5, controller.signal)
          contextText = `${contextText}\n\nPrefetched web search results:\n${JSON.stringify(
            { query, results: hits },
            null,
            2
          )}`
        } catch (err) {
          contextText = `${contextText}\n\nPrefetched web search failed: ${
            err instanceof Error ? err.message : 'search failed'
          }`
        }
      }

      if (mentionedPaths.length > 0) {
        userMessage.referencedPaths = mentionedPaths
        const userIdx = conversation.messages.findIndex((m) => m.id === userMessage.id)
        if (userIdx >= 0) conversation.messages[userIdx] = { ...userMessage }
        saveConversation(conversation)
        emit({ ...base, type: 'user_message', message: { ...userMessage } })
      }

      if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError')

      const toolDefs = toolsForMode(mode)
      const openAiTools = toOpenAiTools(toolDefs)
      const toolsEnabled = await providerSupportsNativeTools(request.providerId)
      const system = buildSystemPrompt(
        request,
        formatRulesForPrompt(rules),
        contextText,
        toolsEnabled
      )

      const history: ProviderChatMessage[] = conversation.messages
        .filter((m) => m.id !== assistantMessage.id)
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }))

      const pendingFileChanges: FileChange[] = []
      let fullText = ''
      let startedStreaming = false
      let round = 0

      emit({
        ...base,
        type: 'status',
        phase: 'thinking',
        statusLabel: 'Thinking…'
      })

      while (round < MAX_TOOL_ROUNDS) {
        round += 1
        if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError')

        const turnTextParts: string[] = []
        const turn = await runChatTurn({
          providerId: request.providerId,
          model: request.model,
          system,
          messages: history,
          tools: toolsEnabled ? openAiTools : undefined,
          signal: controller.signal,
          onText: (delta) => {
            if (!delta) return
            if (!startedStreaming) {
              startedStreaming = true
              emit({
                ...base,
                type: 'status',
                phase: 'streaming',
                statusLabel: 'Writing…'
              })
            }
            turnTextParts.push(delta)
            fullText += delta
            assistantMessage.content = fullText
            emit({ ...base, type: 'delta', delta, phase: 'streaming' })
          }
        })

        // If the model returned only tool calls with no streamed text this round,
        // keep fullText as accumulated prior text.
        if (turn.text && turnTextParts.length === 0) {
          fullText += turn.text
          assistantMessage.content = fullText
        }

        if (!turn.toolCalls.length) {
          break
        }

        history.push({
          role: 'assistant',
          content: turn.text || '',
          toolCalls: turn.toolCalls
        })

        for (const call of turn.toolCalls) {
          if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError')
          let args: Record<string, unknown> = {}
          try {
            args = JSON.parse(call.arguments || '{}') as Record<string, unknown>
          } catch {
            args = {}
          }
          emit({
            ...base,
            type: 'status',
            phase: 'tool',
            toolName: call.name,
            statusLabel:
              call.name === 'web_search'
                ? `Searching the web for “${String(args.query ?? '').slice(0, 60)}”…`
                : call.name === 'fetch_url'
                  ? `Fetching ${String(args.url ?? 'URL').slice(0, 80)}…`
                  : call.name === 'search_files'
                    ? `Searching project for “${String(args.query ?? '').slice(0, 60)}”…`
                    : call.name === 'read_file'
                      ? `Reading ${String(args.path ?? 'file')}…`
                      : call.name === 'list_dir'
                        ? `Listing ${String(args.path || '.').slice(0, 60)}…`
                        : call.name === 'apply_file_change'
                          ? `Applying ${String(args.operation ?? 'change')} → ${String(args.path ?? '')}…`
                          : `Running ${call.name}…`
          })

          const result = await executeToolCall(
            {
              id: call.id,
              name: call.name,
              argumentsJson: call.arguments
            },
            controller.signal
          )
          if (result.fileChange) pendingFileChanges.push(result.fileChange)
          history.push({
            role: 'tool',
            toolCallId: result.toolCallId,
            name: result.name,
            content: result.content
          })
        }

        emit({
          ...base,
          type: 'status',
          phase: 'thinking',
          statusLabel: 'Thinking with tool results…'
        })
        startedStreaming = false
      }

      assistantMessage.referencedPaths = paths.map((p) =>
        relative(project.path, p).split(sep).join('/')
      )
      assistantMessage.content = fullText
      const assistantIdx = conversation.messages.findIndex((m) => m.id === assistantMessage.id)
      if (assistantIdx >= 0) conversation.messages[assistantIdx] = { ...assistantMessage }
      conversation.updatedAt = new Date().toISOString()
      saveConversation(conversation)

      const fenceChanges = mode === 'agent' ? parseFileOps(fullText) : []
      const fileChanges = [...pendingFileChanges, ...fenceChanges]
      const changeSet =
        fileChanges.length > 0
          ? await createChangeSet({
              conversationId: conversation.id,
              summary: summarizeFileChanges(fileChanges),
              changes: fileChanges
            })
          : undefined

      emit({
        ...base,
        type: 'done',
        phase: 'done',
        conversation,
        message: assistantMessage,
        changeSet
      })
    } catch (err) {
      const aborted = controller.signal.aborted || isAbortError(err)
      const assistantIdx = conversation.messages.findIndex((m) => m.id === assistantMessage.id)
      if (aborted && !assistantMessage.content.trim()) {
        if (assistantIdx >= 0) conversation.messages.splice(assistantIdx, 1)
      } else if (assistantIdx >= 0) {
        conversation.messages[assistantIdx] = { ...assistantMessage }
      }
      conversation.updatedAt = new Date().toISOString()
      saveConversation(conversation)

      if (aborted) {
        emit({
          ...base,
          type: 'done',
          phase: 'stopped',
          conversation,
          message: assistantMessage.content.trim() ? { ...assistantMessage } : undefined
        })
      } else {
        emit({
          ...base,
          type: 'error',
          phase: 'error',
          error: err instanceof Error ? err.message : 'Chat failed',
          conversation,
          message: { ...assistantMessage }
        })
      }
    } finally {
      activeControllers.delete(requestId)
    }
  })()

  return { requestId, conversationId: conversation.id }
}

export async function sendChat(request: ChatRequest): Promise<ChatResponse> {
  const project = getCurrentProject()
  if (!project) throw new Error('No project open')

  const conversation = ensureConversation(request)
  const rules = activeRulesForTask('chat')
  const { text: contextText, paths, mentionedPaths } = gatherContext(request)
  const system = buildSystemPrompt(request, formatRulesForPrompt(rules), contextText, false)

  const userMessage: ChatMessage = {
    id: uuid(),
    role: 'user',
    content: request.message,
    createdAt: new Date().toISOString(),
    referencedPaths: mentionedPaths.length > 0 ? mentionedPaths : undefined
  }
  conversation.messages.push(userMessage)

  const completion = await completeChat({
    providerId: request.providerId,
    model: request.model,
    system,
    messages: conversation.messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }))
  })

  const assistantMessage: ChatMessage = {
    id: uuid(),
    role: 'assistant',
    content: completion.text,
    createdAt: new Date().toISOString(),
    referencedPaths: paths.map((p) => relative(project.path, p).split(sep).join('/'))
  }
  conversation.messages.push(assistantMessage)
  conversation.updatedAt = new Date().toISOString()
  if (conversation.title === 'New conversation') {
    conversation.title = request.message.slice(0, 60)
  }
  saveConversation(conversation)

  const mode = request.mode === 'ask' ? 'ask' : 'agent'
  const fileChanges = mode === 'agent' ? parseFileOps(completion.text) : []
  const changeSet =
    fileChanges.length > 0
      ? await createChangeSet({
          conversationId: conversation.id,
          summary: summarizeFileChanges(fileChanges),
          changes: fileChanges
        })
      : undefined

  return {
    conversation,
    assistantMessage,
    changeSet,
    referencedPaths: paths.map((p) => relative(project.path, p).split(sep).join('/')),
    activeRuleIds: rules.map((r) => r.id)
  }
}
