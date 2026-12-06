export type ThemePreference = 'system' | 'light' | 'dark'

export interface RecentProject {
  id: string
  name: string
  path: string
  lastOpenedAt: string
}

export interface ProjectInfo {
  id: string
  name: string
  path: string
  createdAt: string
  templateId?: string
  version: number
}

export interface FsEntry {
  name: string
  path: string
  relativePath: string
  isDirectory: boolean
  children?: FsEntry[]
}

export interface SearchMatch {
  line: number
  column: number
  preview: string
  matchStart: number
  matchLength: number
}

export interface FileSearchResult {
  name: string
  path: string
  relativePath: string
  filenameMatch: boolean
  matches: SearchMatch[]
}

export type ExplorerMode = 'files' | 'search'

export type ContextScope =
  | 'current-document'
  | 'selected-documents'
  | 'current-folder'
  | 'entire-project'
  | 'entire-workspace'

/** Assistant interaction mode — Ask answers only; Agent may propose file edits. */
export type ChatMode = 'ask' | 'agent'

export type AiProviderId = 'openai' | 'anthropic' | 'openrouter' | 'grok' | 'cursor'

/** Catalog entry for provider model pickers (prices are per token when present). */
export interface ProviderModelInfo {
  id: string
  name: string
  contextLength?: number
  pricing?: {
    prompt: number
    completion: number
  }
}

/** Public ChatGPT connection status for Settings UI (never includes tokens). */
export interface ChatGptConnectionInfo {
  connected: boolean
  planSharing: boolean
  email?: string
  name?: string
}

/** How OpenAI (and similar) authenticate for requests. */
export type ProviderAuthMethod = 'chatgpt' | 'apiKey'

export interface ProviderConfig {
  id: AiProviderId
  name: string
  enabled: boolean
  baseUrl?: string
  hasApiKey: boolean
  /** OpenAI only: Sign in with ChatGPT (uses plan allowance instead of API key). */
  chatGpt?: ChatGptConnectionInfo
  /** OpenAI only: which configured method is used for chat. */
  preferredAuth?: ProviderAuthMethod
  availableModels: string[]
  enabledModels: string[]
  defaultModel?: string
  status: 'ready' | 'unavailable' | 'error' | 'unconfigured'
  statusMessage?: string
}

/** True when the provider can make requests (API key and/or ChatGPT plan sharing). */
export function isProviderConfigured(provider: ProviderConfig): boolean {
  return provider.hasApiKey || Boolean(provider.chatGpt?.planSharing)
}

/** Active auth method currently used for requests, or null if none configured. */
export function getProviderAuthMethod(provider: ProviderConfig): ProviderAuthMethod | null {
  const hasChat = Boolean(provider.chatGpt?.planSharing)
  const hasKey = provider.hasApiKey
  if (!hasChat && !hasKey) return null
  if (provider.id === 'openai') {
    const pref = provider.preferredAuth
    if (pref === 'chatgpt' && hasChat) return 'chatgpt'
    if (pref === 'apiKey' && hasKey) return 'apiKey'
    if (hasChat) return 'chatgpt'
    return hasKey ? 'apiKey' : null
  }
  return hasKey ? 'apiKey' : null
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  createdAt: string
  referencedPaths?: string[]
}

export interface Conversation {
  id: string
  title: string
  providerId: AiProviderId
  model: string
  createdAt: string
  updatedAt: string
  messages: ChatMessage[]
}

/** Always = inject every request; Intelligent = model applies when relevant. */
export type RuleApplyMode = 'always' | 'intelligent'

export interface ProjectRule {
  id: string
  title: string
  content: string
  enabled: boolean
  applyMode: RuleApplyMode
  /** @deprecated Prefer applyMode; kept for older rule files. */
  alwaysActive?: boolean
  priority: number
  category: string
  taskTypes: string[]
}

export type AiActionType =
  | 'create-document'
  | 'edit-document'
  | 'create-folder'
  | 'move-document'
  | 'rename-document'
  | 'summarize'
  | 'compare'
  | 'extract-action-items'
  | 'generate-prd'
  | 'generate-user-stories'
  | 'generate-acceptance-criteria'
  | 'identify-inconsistencies'

export type FileChangeOperation =
  | 'create'
  | 'update'
  | 'mkdir'
  | 'delete'
  | 'rename'
  | 'move'

export interface FileChange {
  path: string
  operation: FileChangeOperation
  before?: string
  after?: string
  fromPath?: string
  toPath?: string
}

export interface ChangeSet {
  id: string
  conversationId?: string
  createdAt: string
  summary: string
  changes: FileChange[]
  status: 'proposed' | 'accepted' | 'rejected' | 'partial'
}

export interface GraphNode {
  id: string
  path: string
  title: string
  type?: string
  tags: string[]
  folder: string
}

export interface GraphEdge {
  id: string
  source: string
  target: string
  kind: 'link' | 'related' | 'backlink'
}

export interface GraphData {
  nodes: GraphNode[]
  edges: GraphEdge[]
}

export interface OpenDocument {
  path: string
  relativePath: string
  name: string
  content: string
  encoding?: string
  kind:
    | 'markdown'
    | 'docx'
    | 'xlsx'
    | 'csv'
    | 'pptx'
    | 'pdf'
    | 'image'
    | 'text'
    | 'unknown'
  dirty?: boolean
  mtimeMs?: number
}

export interface AppSettings {
  theme: ThemePreference
  locale: string
  defaultProviderId?: AiProviderId
  defaultModel?: string
  /** Last workspace folder; restored on launch until user goes Home. */
  lastProjectPath?: string | null
}

export interface ChatRequest {
  conversationId?: string
  projectPath: string
  providerId: AiProviderId
  model: string
  message: string
  mode?: ChatMode
  scope: ContextScope
  currentDocumentPath?: string
  selectedPaths?: string[]
  currentFolderPath?: string
}

export interface ChatResponse {
  conversation: Conversation
  assistantMessage: ChatMessage
  changeSet?: ChangeSet
  referencedPaths: string[]
  activeRuleIds: string[]
}

export type ChatStreamPhase =
  | 'started'
  | 'reading'
  | 'thinking'
  | 'tool'
  | 'streaming'
  | 'done'
  | 'error'
  | 'stopped'

export interface ChatStreamEvent {
  requestId: string
  conversationId: string
  type:
    | 'started'
    | 'status'
    | 'user_message'
    | 'assistant_start'
    | 'delta'
    | 'done'
    | 'error'
  phase?: ChatStreamPhase
  statusLabel?: string
  message?: ChatMessage
  delta?: string
  conversation?: Conversation
  changeSet?: ChangeSet
  error?: string
  /** Optional tool name when phase is tool. */
  toolName?: string
}

export interface ChatStreamStartResult {
  requestId: string
  conversationId: string
}
