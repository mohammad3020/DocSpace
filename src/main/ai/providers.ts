import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { app } from 'electron'
import type { AiProviderId, ProviderConfig, ProviderModelInfo } from '../../shared/types'
import { isProviderConfigured } from '../../shared/types'
import { getSecret, hasSecret, setSecret } from '../secure-storage'
import {
  getChatGptConnectionInfo,
  getValidAccessToken,
  signInWithChatGpt,
  signOutChatGpt
} from './chatgpt-oauth'

function parsePrice(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const n = Number(value)
    return Number.isFinite(n) ? n : undefined
  }
  return undefined
}

function centsPer100MToPerToken(cents: unknown): number | undefined {
  const n = parsePrice(cents)
  if (n === undefined) return undefined
  // xAI language-model prices are USD cents per 100M tokens.
  return n / 100 / 100_000_000
}

function toModelInfo(raw: {
  id: string
  name?: string
  context_length?: number
  pricing?: {
    prompt?: string | number
    completion?: string | number
    input?: string | number
    output?: string | number
  }
  prompt_text_token_price?: number
  completion_text_token_price?: number
}): ProviderModelInfo {
  const prompt =
    parsePrice(raw.pricing?.prompt) ??
    parsePrice(raw.pricing?.input) ??
    centsPer100MToPerToken(raw.prompt_text_token_price)
  const completion =
    parsePrice(raw.pricing?.completion) ??
    parsePrice(raw.pricing?.output) ??
    centsPer100MToPerToken(raw.completion_text_token_price)
  return {
    id: raw.id,
    name: raw.name?.trim() || raw.id,
    contextLength: raw.context_length,
    pricing:
      prompt !== undefined || completion !== undefined
        ? { prompt: prompt ?? 0, completion: completion ?? 0 }
        : undefined
  }
}

const DEFAULTS: ProviderConfig[] = [
  {
    id: 'openai',
    name: 'OpenAI',
    enabled: true,
    baseUrl: 'https://api.openai.com/v1',
    hasApiKey: false,
    availableModels: ['gpt-4o', 'gpt-4o-mini', 'o3-mini'],
    enabledModels: ['gpt-4o', 'gpt-4o-mini'],
    defaultModel: 'gpt-4o-mini',
    status: 'unconfigured'
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    enabled: true,
    baseUrl: 'https://api.anthropic.com',
    hasApiKey: false,
    availableModels: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-latest'],
    enabledModels: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-latest'],
    defaultModel: 'claude-sonnet-4-20250514',
    status: 'unconfigured'
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    enabled: true,
    baseUrl: 'https://openrouter.ai/api/v1',
    hasApiKey: false,
    availableModels: ['openai/gpt-4o-mini', 'anthropic/claude-sonnet-4'],
    enabledModels: ['openai/gpt-4o-mini'],
    defaultModel: 'openai/gpt-4o-mini',
    status: 'unconfigured'
  },
  {
    id: 'grok',
    name: 'Grok',
    enabled: true,
    baseUrl: 'https://api.x.ai/v1',
    hasApiKey: false,
    availableModels: ['grok-4.7', 'grok-4', 'grok-3-mini'],
    enabledModels: ['grok-4.7', 'grok-3-mini'],
    defaultModel: 'grok-4.7',
    status: 'unconfigured'
  },
  {
    id: 'cursor',
    name: 'Cursor',
    enabled: false,
    hasApiKey: false,
    availableModels: [],
    enabledModels: [],
    status: 'unavailable',
    statusMessage:
      'No official general-purpose Cursor inference API is available for third-party apps. Adapter slot reserved.'
  }
]

function configPath(): string {
  const dir = join(app.getPath('userData'), 'config')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return join(dir, 'providers.json')
}

function mergeWithDefaults(stored: ProviderConfig[]): ProviderConfig[] {
  const byId = new Map(stored.map((p) => [p.id, p]))
  const merged: ProviderConfig[] = []
  for (const def of DEFAULTS) {
    const existing = byId.get(def.id)
    if (!existing) {
      merged.push(structuredClone(def))
      continue
    }
    merged.push({
      ...def,
      ...existing,
      id: def.id,
      name: def.name,
      baseUrl: existing.baseUrl ?? def.baseUrl,
      availableModels:
        existing.availableModels?.length > 0 ? existing.availableModels : def.availableModels,
      enabledModels:
        existing.enabledModels?.length > 0 ? existing.enabledModels : def.enabledModels,
      defaultModel: existing.defaultModel ?? def.defaultModel
    })
  }
  return merged
}

function loadRaw(): ProviderConfig[] {
  const file = configPath()
  if (!existsSync(file)) {
    writeFileSync(file, JSON.stringify(DEFAULTS, null, 2))
    return structuredClone(DEFAULTS)
  }
  try {
    const stored = JSON.parse(readFileSync(file, 'utf8')) as ProviderConfig[]
    const merged = mergeWithDefaults(Array.isArray(stored) ? stored : [])
    // Persist newly introduced providers (e.g. Grok) into existing installs.
    if (merged.length !== stored.length || merged.some((p, i) => p.id !== stored[i]?.id)) {
      saveRaw(merged)
    }
    return merged
  } catch {
    writeFileSync(file, JSON.stringify(DEFAULTS, null, 2))
    return structuredClone(DEFAULTS)
  }
}

function saveRaw(providers: ProviderConfig[]): void {
  writeFileSync(configPath(), JSON.stringify(providers, null, 2))
}

function withKeyFlags(providers: ProviderConfig[]): ProviderConfig[] {
  const chatGpt = getChatGptConnectionInfo()
  return providers.map((p) => {
    const hasApiKey = hasSecret(`provider:${p.id}`)
    const next: ProviderConfig = {
      ...p,
      hasApiKey,
      chatGpt: p.id === 'openai' ? chatGpt : undefined
    }
    if (p.id === 'cursor') {
      next.status = 'unavailable'
      return next
    }
    if (isProviderConfigured(next)) {
      next.status = p.status === 'error' ? 'error' : 'ready'
    } else {
      next.status = 'unconfigured'
    }
    return next
  })
}

type ProviderAuth =
  | { mode: 'apiKey'; token: string }
  | { mode: 'chatgpt'; token: string }

/** Native function tools need API-key chat/completions or Anthropic messages — not ChatGPT OAuth. */
export async function providerSupportsNativeTools(providerId: string): Promise<boolean> {
  if (providerId === 'cursor') return false
  try {
    const auth = await resolveProviderAuth(providerId)
    return auth.mode === 'apiKey'
  } catch {
    return false
  }
}

async function resolveProviderAuth(providerId: string): Promise<ProviderAuth> {
  if (providerId === 'openai') {
    const provider = listProviders().find((p) => p.id === 'openai')
    const chatGpt = getChatGptConnectionInfo()
    const preferApiKey = provider?.preferredAuth === 'apiKey'
    const key = getSecret('provider:openai')

    if (preferApiKey && key) {
      return { mode: 'apiKey', token: key }
    }
    if (chatGpt.planSharing && (!preferApiKey || !key)) {
      return { mode: 'chatgpt', token: await getValidAccessToken() }
    }
    if (key) return { mode: 'apiKey', token: key }
    if (chatGpt.connected) {
      throw new Error(
        'ChatGPT is signed in, but plan usage is not enabled. Reconnect and allow plan usage, or add an API key.'
      )
    }
    throw new Error('API key not configured')
  }

  const key = getSecret(`provider:${providerId}`)
  if (!key) throw new Error('API key not configured')
  return { mode: 'apiKey', token: key }
}

export async function connectChatGpt(options?: {
  forceNewRegistration?: boolean
}): Promise<ProviderConfig> {
  const existing = getChatGptConnectionInfo()
  // Avoid reusing a workspace-bound client_id when there is no live session —
  // that is what triggers OpenAI's 3p_login_workspace_scope_denied.
  await signInWithChatGpt({
    forceNewRegistration: options?.forceNewRegistration || !existing.connected
  })
  try {
    await fetchModels('openai')
  } catch {
    // Models can be refreshed later; sign-in itself succeeded.
  }
  return updateProvider('openai', {
    status: 'ready',
    statusMessage: undefined,
    enabled: true,
    preferredAuth: 'chatgpt'
  })
}

export async function disconnectChatGpt(): Promise<ProviderConfig> {
  await signOutChatGpt()
  const provider = listProviders().find((p) => p.id === 'openai')
  if (!provider) throw new Error('OpenAI provider missing')
  return provider
}

export function listProviders(): ProviderConfig[] {
  return withKeyFlags(loadRaw())
}

export function saveProviderKey(providerId: string, apiKey: string): ProviderConfig {
  if (providerId === 'cursor') {
    throw new Error('Cursor provider is unavailable: no official API')
  }
  setSecret(`provider:${providerId}`, apiKey.trim())
  const providers = loadRaw()
  const idx = providers.findIndex((p) => p.id === providerId)
  if (idx < 0) throw new Error('Unknown provider')
  providers[idx].status = 'ready'
  if (providerId === 'openai') {
    providers[idx].preferredAuth = 'apiKey'
  }
  saveRaw(providers)
  return withKeyFlags(providers)[idx]
}

export function updateProvider(
  providerId: string,
  patch: Partial<ProviderConfig>
): ProviderConfig {
  const providers = loadRaw()
  const idx = providers.findIndex((p) => p.id === providerId)
  if (idx < 0) throw new Error('Unknown provider')
  const { id: _id, hasApiKey: _has, chatGpt: _chatGpt, ...safe } = patch
  providers[idx] = { ...providers[idx], ...safe, id: providers[idx].id }
  if (providerId === 'cursor') {
    providers[idx].status = 'unavailable'
    providers[idx].enabled = false
  }
  saveRaw(providers)
  return withKeyFlags(providers)[idx]
}

export async function validateProvider(providerId: string): Promise<ProviderConfig> {
  if (providerId === 'cursor') {
    return updateProvider('cursor', {
      status: 'unavailable',
      statusMessage:
        'No official general-purpose Cursor inference API is available for third-party apps.'
    })
  }
  const providers = listProviders()
  const provider = providers.find((p) => p.id === providerId)
  if (!provider) throw new Error('Unknown provider')

  try {
    const auth = await resolveProviderAuth(providerId)
    if (providerId === 'anthropic') {
      const res = await fetch(`${provider.baseUrl}/v1/models`, {
        headers: {
          'x-api-key': auth.token,
          'anthropic-version': '2023-06-01'
        }
      })
      if (!res.ok) throw new Error(`Validation failed (${res.status})`)
    } else {
      const res = await fetch(`${provider.baseUrl}/models`, {
        headers: { Authorization: `Bearer ${auth.token}` }
      })
      if (!res.ok) throw new Error(`Validation failed (${res.status})`)
    }
    return updateProvider(providerId, { status: 'ready', statusMessage: undefined })
  } catch (err) {
    return updateProvider(providerId, {
      status: 'error',
      statusMessage: err instanceof Error ? err.message : 'Validation failed'
    })
  }
}

async function loadProviderModelCatalog(providerId: string): Promise<ProviderModelInfo[]> {
  if (providerId === 'cursor') return []
  const auth = await resolveProviderAuth(providerId)
  const provider = listProviders().find((p) => p.id === providerId)
  if (!provider?.baseUrl) throw new Error('Unknown provider')

  if (providerId === 'anthropic') {
    const res = await fetch(`${provider.baseUrl}/v1/models`, {
      headers: {
        'x-api-key': auth.token,
        'anthropic-version': '2023-06-01'
      }
    })
    if (!res.ok) throw new Error(`Failed to list models (${res.status})`)
    const data = (await res.json()) as {
      data?: Array<{ id: string; display_name?: string; name?: string }>
    }
    return (data.data ?? []).map((m) =>
      toModelInfo({ id: m.id, name: m.display_name ?? m.name ?? m.id })
    )
  }

  // xAI exposes richer pricing on /language-models; fall back to /models.
  if (providerId === 'grok') {
    const languageRes = await fetch(`${provider.baseUrl}/language-models`, {
      headers: { Authorization: `Bearer ${auth.token}` }
    })
    if (languageRes.ok) {
      const languageData = (await languageRes.json()) as {
        models?: Array<{
          id: string
          name?: string
          prompt_text_token_price?: number
          completion_text_token_price?: number
        }>
        data?: Array<{
          id: string
          name?: string
          prompt_text_token_price?: number
          completion_text_token_price?: number
        }>
      }
      const list = languageData.models ?? languageData.data ?? []
      if (list.length) return list.map((m) => toModelInfo(m))
    }
  }

  const res = await fetch(`${provider.baseUrl}/models`, {
    headers: { Authorization: `Bearer ${auth.token}` }
  })
  if (!res.ok) throw new Error(`Failed to list models (${res.status})`)
  const data = (await res.json()) as {
    data?: Array<{
      id: string
      name?: string
      context_length?: number
      pricing?: {
        prompt?: string | number
        completion?: string | number
        input?: string | number
        output?: string | number
      }
      prompt_text_token_price?: number
      completion_text_token_price?: number
    }>
    models?: Array<{
      slug?: string
      id?: string
      display_name?: string
      name?: string
      visibility?: string
      context_length?: number
    }>
  }

  // Sign in with ChatGPT model catalog uses `models[].slug` + visibility.
  if (auth.mode === 'chatgpt' && Array.isArray(data.models) && data.models.length) {
    return data.models
      .filter((m) => !m.visibility || m.visibility === 'list')
      .map((m) => {
        const id = m.slug || m.id
        if (!id) return null
        return toModelInfo({
          id,
          name: m.display_name ?? m.name ?? id,
          context_length: m.context_length
        })
      })
      .filter((m): m is ProviderModelInfo => Boolean(m))
  }

  return (data.data ?? []).map((m) => toModelInfo(m))
}

export async function listProviderModels(providerId: string): Promise<ProviderModelInfo[]> {
  const models = await loadProviderModelCatalog(providerId)
  const ids = models.map((m) => m.id)
  if (ids.length) {
    const provider = listProviders().find((p) => p.id === providerId)
    if (provider) {
      const kept = provider.enabledModels.filter((m) => ids.includes(m))
      updateProvider(providerId, {
        availableModels: ids,
        enabledModels: kept.length ? kept : provider.enabledModels,
        status: 'ready'
      })
    }
  }
  return models
}

export async function fetchModels(providerId: string): Promise<ProviderConfig> {
  if (providerId === 'cursor') {
    return validateProvider('cursor')
  }
  const provider = listProviders().find((p) => p.id === providerId)
  if (!provider) throw new Error('Unknown provider')

  let models: string[] = provider.availableModels
  try {
    const catalog = await loadProviderModelCatalog(providerId)
    if (catalog.length) models = catalog.map((m) => m.id)
  } catch {
    // keep defaults
  }

  const kept = provider.enabledModels.filter((m) => models.includes(m))
  return updateProvider(providerId, {
    availableModels: models,
    enabledModels: kept.length ? kept : models.slice(0, 5),
    status: 'ready'
  })
}

export interface CompletionResult {
  text: string
}

export interface StreamChatInput {
  providerId: AiProviderId
  model: string
  system: string
  messages: Array<{ role: 'user' | 'assistant'; content: string }>
  signal?: AbortSignal
}

export interface ProviderToolCall {
  id: string
  name: string
  arguments: string
}

export type ProviderChatMessage =
  | { role: 'user' | 'assistant'; content: string }
  | {
      role: 'assistant'
      content: string
      toolCalls: ProviderToolCall[]
    }
  | { role: 'tool'; toolCallId: string; name: string; content: string }

export interface StreamChatTurnInput {
  providerId: AiProviderId
  model: string
  system: string
  messages: ProviderChatMessage[]
  /** OpenAI-format tools; omit/empty to disable tool calling for this turn. */
  tools?: Array<{
    type: 'function'
    function: { name: string; description: string; parameters: Record<string, unknown> }
  }>
  signal?: AbortSignal
  onText?: (delta: string) => void
}

export interface StreamChatTurnResult {
  text: string
  toolCalls: ProviderToolCall[]
  /** False when the active auth path cannot accept tools (e.g. ChatGPT OAuth). */
  toolsSupported: boolean
}

function toOpenAiMessages(
  system: string,
  messages: ProviderChatMessage[]
): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [{ role: 'system', content: system }]
  for (const m of messages) {
    if (m.role === 'tool') {
      out.push({
        role: 'tool',
        tool_call_id: m.toolCallId,
        content: m.content
      })
      continue
    }
    if (m.role === 'assistant' && 'toolCalls' in m && m.toolCalls?.length) {
      out.push({
        role: 'assistant',
        content: m.content || null,
        tool_calls: m.toolCalls.map((t) => ({
          id: t.id,
          type: 'function',
          function: { name: t.name, arguments: t.arguments }
        }))
      })
      continue
    }
    out.push({ role: m.role, content: m.content })
  }
  return out
}

function toAnthropicMessages(messages: ProviderChatMessage[]): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = []
  for (const m of messages) {
    if (m.role === 'user') {
      out.push({ role: 'user', content: m.content })
      continue
    }
    if (m.role === 'assistant' && 'toolCalls' in m && m.toolCalls?.length) {
      const content: Array<Record<string, unknown>> = []
      if (m.content.trim()) content.push({ type: 'text', text: m.content })
      for (const t of m.toolCalls) {
        let input: unknown = {}
        try {
          input = JSON.parse(t.arguments || '{}')
        } catch {
          input = {}
        }
        content.push({ type: 'tool_use', id: t.id, name: t.name, input })
      }
      out.push({ role: 'assistant', content })
      continue
    }
    if (m.role === 'assistant') {
      out.push({ role: 'assistant', content: m.content })
      continue
    }
    if (m.role === 'tool') {
      const prev = out[out.length - 1]
      const block = {
        type: 'tool_result',
        tool_use_id: m.toolCallId,
        content: m.content
      }
      if (prev && prev.role === 'user' && Array.isArray(prev.content)) {
        ;(prev.content as Array<Record<string, unknown>>).push(block)
      } else {
        out.push({ role: 'user', content: [block] })
      }
    }
  }
  return out
}

async function* iterateSseData(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal
): AsyncGenerator<string> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => undefined)
        throw new DOMException('Aborted', 'AbortError')
      }
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const parts = buffer.split('\n')
      buffer = parts.pop() ?? ''
      for (const part of parts) {
        const line = part.trim()
        if (!line.startsWith('data:')) continue
        const data = line.slice(5).trim()
        if (!data || data === '[DONE]') {
          if (data === '[DONE]') return
          continue
        }
        yield data
      }
    }
  } finally {
    reader.releaseLock()
  }
}

async function* streamChatGptResponses(
  input: StreamChatInput,
  accessToken: string,
  baseUrl: string
): AsyncGenerator<string> {
  const res = await fetch(`${baseUrl}/responses`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Authorization: `Bearer ${accessToken}`
    },
    body: JSON.stringify({
      model: input.model,
      instructions: input.system,
      input: input.messages.map((m) => ({ role: m.role, content: m.content })),
      store: false,
      stream: true
    }),
    signal: input.signal
  })
  if (!res.ok) {
    throw new Error(`ChatGPT plan error: ${res.status} ${await res.text()}`)
  }
  if (!res.body) throw new Error('ChatGPT stream missing body')

  let completed = false
  for await (const data of iterateSseData(res.body, input.signal)) {
    try {
      const json = JSON.parse(data) as {
        type?: string
        delta?: string
        response?: { error?: { code?: string; message?: string } }
      }
      if (json.type === 'response.output_text.delta' && typeof json.delta === 'string') {
        yield json.delta
      } else if (json.type === 'response.completed') {
        completed = true
      } else if (
        json.type === 'response.failed' ||
        json.type === 'response.incomplete' ||
        json.type === 'error'
      ) {
        const code = json.response?.error?.code
        const message = json.response?.error?.message
        if (
          code === 'subscription_sharing_usage_limit_exceeded' ||
          code === 'subscription_sharing_usage_unavailable'
        ) {
          throw new Error(
            'ChatGPT plan usage limit reached. Manage limits in ChatGPT Settings → Usage.'
          )
        }
        throw new Error(message || `ChatGPT response ${json.type}`)
      }
    } catch (err) {
      if (err instanceof SyntaxError) continue
      throw err
    }
  }
  if (!completed) {
    throw new Error('ChatGPT stream ended without response.completed')
  }
}

export async function* streamChat(input: StreamChatInput): AsyncGenerator<string> {
  if (input.providerId === 'cursor') {
    throw new Error('Cursor provider is unavailable')
  }
  const auth = await resolveProviderAuth(input.providerId)
  const provider = listProviders().find((p) => p.id === input.providerId)
  if (!provider?.baseUrl) throw new Error('Provider misconfigured')

  if (auth.mode === 'chatgpt') {
    yield* streamChatGptResponses(input, auth.token, provider.baseUrl)
    return
  }

  if (input.providerId === 'anthropic') {
    const res = await fetch(`${provider.baseUrl}/v1/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': auth.token,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: input.model,
        max_tokens: 4096,
        system: input.system,
        stream: true,
        messages: input.messages
      }),
      signal: input.signal
    })
    if (!res.ok) {
      throw new Error(`Anthropic error: ${res.status} ${await res.text()}`)
    }
    if (!res.body) throw new Error('Anthropic stream missing body')
    for await (const data of iterateSseData(res.body, input.signal)) {
      try {
        const json = JSON.parse(data) as {
          type?: string
          delta?: { type?: string; text?: string }
        }
        if (json.type === 'content_block_delta' && json.delta?.text) {
          yield json.delta.text
        }
      } catch {
        // ignore malformed SSE chunks
      }
    }
    return
  }

  const res = await fetch(`${provider.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Authorization: `Bearer ${auth.token}`
    },
    body: JSON.stringify({
      model: input.model,
      stream: true,
      messages: [{ role: 'system', content: input.system }, ...input.messages]
    }),
    signal: input.signal
  })
  if (!res.ok) {
    throw new Error(`Provider error: ${res.status} ${await res.text()}`)
  }
  if (!res.body) throw new Error('Provider stream missing body')
  for await (const data of iterateSseData(res.body, input.signal)) {
    try {
      const json = JSON.parse(data) as {
        choices?: Array<{ delta?: { content?: string | null } }>
      }
      const delta = json.choices?.[0]?.delta?.content
      if (delta) yield delta
    } catch {
      // ignore malformed SSE chunks
    }
  }
}

export async function completeChat(input: {
  providerId: AiProviderId
  model: string
  system: string
  messages: Array<{ role: 'user' | 'assistant'; content: string }>
  signal?: AbortSignal
}): Promise<CompletionResult> {
  let text = ''
  for await (const chunk of streamChat(input)) {
    text += chunk
  }
  return { text }
}

function accumulateOpenAiToolCalls(
  acc: Map<number, ProviderToolCall>,
  deltas: Array<{
    index?: number
    id?: string
    function?: { name?: string; arguments?: string }
  }>
): void {
  for (const delta of deltas) {
    const index = delta.index ?? 0
    const current = acc.get(index) ?? { id: '', name: '', arguments: '' }
    if (delta.id) current.id = delta.id
    if (delta.function?.name) current.name += delta.function.name
    if (delta.function?.arguments) current.arguments += delta.function.arguments
    acc.set(index, current)
  }
}

/**
 * One model turn with optional native tool calling.
 * ChatGPT OAuth path does not support tools yet — returns toolsSupported: false.
 */
export async function runChatTurn(input: StreamChatTurnInput): Promise<StreamChatTurnResult> {
  if (input.providerId === 'cursor') {
    throw new Error('Cursor provider is unavailable')
  }
  const auth = await resolveProviderAuth(input.providerId)
  const provider = listProviders().find((p) => p.id === input.providerId)
  if (!provider?.baseUrl) throw new Error('Provider misconfigured')

  const tools = input.tools?.length ? input.tools : undefined

  // ChatGPT OAuth Responses API: text-only for now (no tool loop).
  if (auth.mode === 'chatgpt') {
    let text = ''
    for await (const delta of streamChatGptResponses(
      {
        providerId: input.providerId,
        model: input.model,
        system: input.system,
        messages: input.messages
          .filter((m): m is { role: 'user' | 'assistant'; content: string } =>
            (m.role === 'user' || m.role === 'assistant') && !('toolCalls' in m && m.toolCalls)
          )
          .map((m) => ({ role: m.role, content: m.content })),
        signal: input.signal
      },
      auth.token,
      provider.baseUrl
    )) {
      if (!delta) continue
      text += delta
      input.onText?.(delta)
    }
    return { text, toolCalls: [], toolsSupported: false }
  }

  if (input.providerId === 'anthropic') {
    const anthropicTools = tools?.map((t) => ({
      name: t.function.name,
      description: t.function.description,
      input_schema: t.function.parameters
    }))
    const res = await fetch(`${provider.baseUrl}/v1/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': auth.token,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: input.model,
        max_tokens: 4096,
        system: input.system,
        stream: true,
        messages: toAnthropicMessages(input.messages),
        ...(anthropicTools?.length ? { tools: anthropicTools } : {})
      }),
      signal: input.signal
    })
    if (!res.ok) throw new Error(`Anthropic error: ${res.status} ${await res.text()}`)
    if (!res.body) throw new Error('Anthropic stream missing body')

    let text = ''
    const toolCalls: ProviderToolCall[] = []
    let currentTool: ProviderToolCall | null = null

    for await (const data of iterateSseData(res.body, input.signal)) {
      try {
        const json = JSON.parse(data) as {
          type?: string
          index?: number
          content_block?: { type?: string; id?: string; name?: string }
          delta?: { type?: string; text?: string; partial_json?: string }
        }
        if (json.type === 'content_block_start' && json.content_block?.type === 'tool_use') {
          currentTool = {
            id: json.content_block.id ?? `tool_${toolCalls.length}`,
            name: json.content_block.name ?? '',
            arguments: ''
          }
        } else if (json.type === 'content_block_delta') {
          if (json.delta?.type === 'text_delta' && json.delta.text) {
            text += json.delta.text
            input.onText?.(json.delta.text)
          } else if (json.delta?.type === 'input_json_delta' && currentTool && json.delta.partial_json) {
            currentTool.arguments += json.delta.partial_json
          }
        } else if (json.type === 'content_block_stop' && currentTool) {
          toolCalls.push(currentTool)
          currentTool = null
        }
      } catch {
        // ignore malformed SSE chunks
      }
    }

    return { text, toolCalls, toolsSupported: true }
  }

  // OpenAI-compatible (API key): openai / openrouter / grok
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    Authorization: `Bearer ${auth.token}`
  }
  if (input.providerId === 'openrouter') {
    headers['HTTP-Referer'] = 'https://docspace.app'
    headers['X-Title'] = 'DocSpace'
  }

  const res = await fetch(`${provider.baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: input.model,
      stream: true,
      messages: toOpenAiMessages(input.system, input.messages),
      ...(tools?.length ? { tools, tool_choice: 'auto' } : {})
    }),
    signal: input.signal
  })
  if (!res.ok) {
    const errText = await res.text()
    // Models without tool support on OpenRouter often fail the whole request — retry once without tools.
    if (tools?.length && /tool/i.test(errText)) {
      const retry = await fetch(`${provider.baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: input.model,
          stream: true,
          messages: toOpenAiMessages(input.system, input.messages)
        }),
        signal: input.signal
      })
      if (!retry.ok) throw new Error(`Provider error: ${retry.status} ${await retry.text()}`)
      if (!retry.body) throw new Error('Provider stream missing body')
      let text = ''
      for await (const data of iterateSseData(retry.body, input.signal)) {
        try {
          const json = JSON.parse(data) as {
            choices?: Array<{ delta?: { content?: string | null } }>
          }
          const delta = json.choices?.[0]?.delta?.content
          if (delta) {
            text += delta
            input.onText?.(delta)
          }
        } catch {
          // ignore
        }
      }
      return { text, toolCalls: [], toolsSupported: false }
    }
    throw new Error(`Provider error: ${res.status} ${errText}`)
  }
  if (!res.body) throw new Error('Provider stream missing body')

  let text = ''
  const toolAcc = new Map<number, ProviderToolCall>()

  for await (const data of iterateSseData(res.body, input.signal)) {
    try {
      const json = JSON.parse(data) as {
        choices?: Array<{
          delta?: {
            content?: string | null
            tool_calls?: Array<{
              index?: number
              id?: string
              function?: { name?: string; arguments?: string }
            }>
          }
          finish_reason?: string | null
        }>
      }
      const choice = json.choices?.[0]
      const delta = choice?.delta
      if (!delta) continue
      if (delta.content) {
        text += delta.content
        input.onText?.(delta.content)
      }
      if (delta.tool_calls?.length) {
        accumulateOpenAiToolCalls(toolAcc, delta.tool_calls)
      }
    } catch {
      // ignore malformed SSE chunks
    }
  }

  const toolCalls = [...toolAcc.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, call]) => {
      // Some providers omit id on later chunks; synthesize a stable id.
      if (!call.id) call.id = `call_${call.name || 'tool'}_${Math.random().toString(36).slice(2, 8)}`
      return call
    })
    .filter((c) => c.name)

  return { text, toolCalls, toolsSupported: true }
}
