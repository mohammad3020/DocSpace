import { existsSync, readdirSync, statSync } from 'fs'
import { join, relative, sep } from 'path'
import type { FileChange } from '../../../shared/types'
import { replaceOnce } from '../../../shared/text-replace'
import { getCurrentProject } from '../../project-service'
import { readTextIfExists, searchFiles } from '../../fs-service'
import type { ToolName } from './definitions'
import { fetchUrlText, webSearch } from './web'

const HIDDEN = new Set(['.docspace', '.git', 'node_modules', '.DS_Store'])

export interface ToolCallRequest {
  id: string
  name: string
  argumentsJson: string
}

export interface ToolExecutionResult {
  toolCallId: string
  name: string
  content: string
  /** When apply_file_change succeeds, the normalized change for the changeset. */
  fileChange?: FileChange
  statusLabel: string
}

function normalizeRelPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '')
}

function resolveProjectPath(relPath: string): { absolute: string; relative: string } {
  const project = getCurrentProject()
  if (!project) throw new Error('No project open')
  const relativePath = normalizeRelPath(relPath || '.')
  const absolute =
    !relativePath || relativePath === '.' ? project.path : join(project.path, relativePath)
  const rel = relative(project.path, absolute).split(sep).join('/')
  if (rel.startsWith('..')) throw new Error('Path escapes project root')
  return { absolute, relative: rel === '' ? '.' : rel }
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

function truncate(text: string, max = 14000): string {
  if (text.length <= max) return text
  return `${text.slice(0, max)}\n\n[truncated]`
}

function parseArgs(json: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(json || '{}') as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return parsed as Record<string, unknown>
  } catch {
    throw new Error('Invalid tool arguments JSON')
  }
}

export function toolStatusLabel(name: string, args: Record<string, unknown>): string {
  switch (name as ToolName) {
    case 'web_search':
      return `Searching the web for “${String(args.query ?? '').slice(0, 60)}”…`
    case 'fetch_url': {
      try {
        return `Fetching ${new URL(String(args.url ?? '')).hostname}…`
      } catch {
        return 'Fetching URL…'
      }
    }
    case 'search_files':
      return `Searching project for “${String(args.query ?? '').slice(0, 60)}”…`
    case 'read_file':
      return `Reading ${String(args.path ?? 'file')}…`
    case 'list_dir':
      return `Listing ${String(args.path || '.').slice(0, 60)}…`
    case 'apply_file_change':
      return `Applying ${String(args.operation ?? 'change')} → ${String(args.path ?? '')}…`
    default:
      return `Running ${name}…`
  }
}

async function runTool(
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal
): Promise<{ content: string; fileChange?: FileChange }> {
  switch (name as ToolName) {
    case 'web_search': {
      const query = String(args.query ?? '').trim()
      if (!query) throw new Error('query is required')
      const count = typeof args.count === 'number' ? args.count : 5
      const results = await webSearch(query, count, signal)
      if (!results.length) {
        return { content: JSON.stringify({ query, results: [], note: 'No results found.' }) }
      }
      return {
        content: JSON.stringify({
          query,
          results: results.map((r) => ({
            title: r.title,
            url: r.url,
            snippet: r.snippet
          }))
        })
      }
    }
    case 'fetch_url': {
      const url = String(args.url ?? '').trim()
      if (!url) throw new Error('url is required')
      const maxChars = typeof args.maxChars === 'number' ? args.maxChars : 12000
      const page = await fetchUrlText(url, maxChars, signal)
      return {
        content: JSON.stringify({
          url: page.url,
          title: page.title,
          truncated: page.truncated,
          text: page.text
        })
      }
    }
    case 'search_files': {
      const query = String(args.query ?? '').trim()
      if (!query) throw new Error('query is required')
      const hits = searchFiles(query).slice(0, 25)
      return {
        content: JSON.stringify({
          query,
          results: hits.map((h) => ({
            path: h.relativePath,
            filenameMatch: h.filenameMatch,
            matches: h.matches.slice(0, 5).map((m) => ({
              line: m.line,
              preview: m.preview.slice(0, 200)
            }))
          }))
        })
      }
    }
    case 'read_file': {
      const path = String(args.path ?? '').trim()
      if (!path) throw new Error('path is required')
      const { absolute, relative: rel } = resolveProjectPath(path)
      if (!existsSync(absolute) || !statSync(absolute).isFile()) {
        throw new Error(`File not found: ${rel}`)
      }
      const content = readTextIfExists(absolute)
      if (content == null) {
        throw new Error(`Cannot read file as text: ${rel}`)
      }
      return {
        content: JSON.stringify({
          path: rel,
          truncated: content.length > 12000,
          content: truncate(content, 12000)
        })
      }
    }
    case 'list_dir': {
      const pathArg = String(args.path ?? '.').trim() || '.'
      const { absolute, relative: rel } = resolveProjectPath(pathArg)
      if (!existsSync(absolute) || !statSync(absolute).isDirectory()) {
        throw new Error(`Directory not found: ${rel}`)
      }
      const entries = readdirSync(absolute, { withFileTypes: true })
        .filter((e) => !HIDDEN.has(e.name) && !e.name.startsWith('.'))
        .slice(0, 200)
        .map((e) => ({
          name: e.name,
          path: rel === '.' ? e.name : `${rel}/${e.name}`,
          type: e.isDirectory() ? 'dir' : 'file'
        }))
      return { content: JSON.stringify({ path: rel, entries }) }
    }
    case 'apply_file_change': {
      const rawOperation = String(args.operation ?? '')
      const operation = normalizeOperation(rawOperation)
      const path = normalizeRelPath(String(args.path ?? ''))
      if (!operation || !path) throw new Error('operation and path are required')
      const search = typeof args.search === 'string' ? args.search : undefined
      const replacement =
        typeof args.replace === 'string'
          ? args.replace
          : typeof args.replacement === 'string'
            ? args.replacement
            : undefined
      const partialEdit =
        rawOperation.trim().toLowerCase() === 'replace' ||
        (operation === 'update' && search !== undefined)
      if (partialEdit && (search === undefined || replacement === undefined)) {
        throw new Error('search and replace strings are required when editing part of a file')
      }
      if (
        !partialEdit &&
        (operation === 'create' || operation === 'update') &&
        typeof args.content !== 'string'
      ) {
        throw new Error('content string is required for create/update')
      }
      if ((operation === 'rename' || operation === 'move') && typeof args.toPath !== 'string') {
        throw new Error('toPath is required for rename/move')
      }

      const project = getCurrentProject()
      if (!project) throw new Error('No project open')
      const absolute = join(project.path, path)
      const existingContent = readTextIfExists(absolute) ?? undefined
      let after = args.content as string | undefined
      if (partialEdit) {
        if (existingContent == null) throw new Error(`File not found: ${path}`)
        after = replaceOnce(existingContent, search!, replacement!)
      }
      const effectiveOp =
        operation === 'create' && existsSync(absolute) ? 'update' : operation
      const before =
        effectiveOp === 'update' || effectiveOp === 'delete' ? existingContent : undefined

      const fileChange: FileChange = {
        path,
        operation: effectiveOp,
        before,
        after: effectiveOp === 'mkdir' ? undefined : after,
        toPath: args.toPath ? normalizeRelPath(String(args.toPath)) : undefined
      }

      return {
        content: JSON.stringify({
          ok: true,
          operation: fileChange.operation,
          path: fileChange.path,
          toPath: fileChange.toPath,
          note: 'Queued for disk write with Keep/Undo review.'
        }),
        fileChange
      }
    }
    default:
      throw new Error(`Unknown tool: ${name}`)
  }
}

export async function executeToolCall(
  call: ToolCallRequest,
  signal?: AbortSignal
): Promise<ToolExecutionResult> {
  let args: Record<string, unknown> = {}
  try {
    args = parseArgs(call.argumentsJson)
  } catch (err) {
    return {
      toolCallId: call.id,
      name: call.name,
      content: JSON.stringify({
        error: err instanceof Error ? err.message : 'Invalid arguments'
      }),
      statusLabel: `Tool ${call.name} failed`
    }
  }

  const statusLabel = toolStatusLabel(call.name, args)
  try {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    const result = await runTool(call.name, args, signal)
    return {
      toolCallId: call.id,
      name: call.name,
      content: truncate(result.content),
      fileChange: result.fileChange,
      statusLabel
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    return {
      toolCallId: call.id,
      name: call.name,
      content: JSON.stringify({
        error: err instanceof Error ? err.message : 'Tool failed'
      }),
      statusLabel
    }
  }
}
