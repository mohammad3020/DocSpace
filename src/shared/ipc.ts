import type {
  AppSettings,
  ChangeSet,
  ChatRequest,
  ChatResponse,
  ChatStreamEvent,
  ChatStreamStartResult,
  Conversation,
  FileSearchResult,
  FsEntry,
  GraphData,
  OpenDocument,
  ProjectInfo,
  ProjectRule,
  ChatGptConnectionInfo,
  ProviderConfig,
  ProviderModelInfo,
  RecentProject,
  ThemePreference
} from './types'

export const IPC = {
  app: {
    getSettings: 'app:getSettings',
    setSettings: 'app:setSettings',
    getTheme: 'app:getTheme',
    setTheme: 'app:setTheme',
    setWindowMode: 'app:setWindowMode',
    getVersion: 'app:getVersion'
  },
  menu: {
    newTextFile: 'menu:new-text-file',
    openFile: 'menu:open-file',
    openFolder: 'menu:open-folder',
    closeProject: 'menu:close-project'
  },
  project: {
    listRecent: 'project:listRecent',
    create: 'project:create',
    open: 'project:open',
    close: 'project:close',
    getCurrent: 'project:getCurrent',
    listTemplates: 'project:listTemplates'
  },
  fs: {
    listTree: 'fs:listTree',
    readFile: 'fs:readFile',
    writeFile: 'fs:writeFile',
    createFile: 'fs:createFile',
    createFolder: 'fs:createFolder',
    rename: 'fs:rename',
    delete: 'fs:delete',
    move: 'fs:move',
    search: 'fs:search',
    selectFolder: 'fs:selectFolder',
    revealInFolder: 'fs:revealInFolder',
    duplicate: 'fs:duplicate',
    treeChanged: 'fs:treeChanged',
    readBinary: 'fs:readBinary',
    writeBinary: 'fs:writeBinary',
    prepareDocx: 'fs:prepareDocx',
    prepareXlsx: 'fs:prepareXlsx',
    preparePptx: 'fs:preparePptx'
  },
  system: {
    getPlatform: 'system:getPlatform'
  },
  ai: {
    listProviders: 'ai:listProviders',
    saveProviderKey: 'ai:saveProviderKey',
    validateProvider: 'ai:validateProvider',
    fetchModels: 'ai:fetchModels',
    listProviderModels: 'ai:listProviderModels',
    updateProvider: 'ai:updateProvider',
    chatgptSignIn: 'ai:chatgptSignIn',
    chatgptSignOut: 'ai:chatgptSignOut',
    chatgptOpenUsage: 'ai:chatgptOpenUsage',
    listConversations: 'ai:listConversations',
    getConversation: 'ai:getConversation',
    deleteConversation: 'ai:deleteConversation',
    sendChat: 'ai:sendChat',
    startChatStream: 'ai:startChatStream',
    abortChatStream: 'ai:abortChatStream',
    chatStreamEvent: 'ai:chatStreamEvent',
    listRules: 'ai:listRules',
    saveRule: 'ai:saveRule',
    deleteRule: 'ai:deleteRule',
    listGlobalRules: 'ai:listGlobalRules',
    saveGlobalRule: 'ai:saveGlobalRule',
    deleteGlobalRule: 'ai:deleteGlobalRule',
    listChangeSets: 'ai:listChangeSets',
    applyChangeSet: 'ai:applyChangeSet',
    rejectChangeSet: 'ai:rejectChangeSet',
    keepChangeSetsForConversation: 'ai:keepChangeSetsForConversation'
  },
  graph: {
    getGraph: 'graph:getGraph',
    rebuild: 'graph:rebuild'
  }
} as const

export interface DocspaceApi {
  getSettings: () => Promise<AppSettings>
  setSettings: (settings: Partial<AppSettings>) => Promise<AppSettings>
  getTheme: () => Promise<ThemePreference>
  setTheme: (theme: ThemePreference) => Promise<ThemePreference>
  setWindowMode: (mode: 'welcome' | 'workspace') => Promise<void>
  getVersion: () => Promise<string>

  listRecentProjects: () => Promise<RecentProject[]>
  createProject: (input: {
    name: string
    path: string
    templateId?: string
  }) => Promise<ProjectInfo>
  openProject: (path: string) => Promise<ProjectInfo>
  closeProject: () => Promise<void>
  getCurrentProject: () => Promise<ProjectInfo | null>
  listTemplates: () => Promise<Array<{ id: string; name: string; description: string }>>

  listTree: (rootPath?: string) => Promise<FsEntry[]>
  readFile: (filePath: string) => Promise<OpenDocument>
  writeFile: (filePath: string, content: string) => Promise<void>
  readBinary: (filePath: string) => Promise<Uint8Array>
  writeBinary: (filePath: string, data: Uint8Array) => Promise<void>
  prepareDocx: (
    filePath: string,
    direction?: 'rtl' | 'ltr' | 'auto'
  ) => Promise<{ data: Uint8Array; direction: 'rtl' | 'ltr' }>
  prepareXlsx: (
    filePath: string,
    direction?: 'rtl' | 'ltr' | 'auto'
  ) => Promise<{ data: Uint8Array; direction: 'rtl' | 'ltr' }>
  preparePptx: (
    filePath: string,
    direction?: 'rtl' | 'ltr' | 'auto'
  ) => Promise<{ data: Uint8Array; direction: 'rtl' | 'ltr' }>
  createFile: (parentPath: string, name: string, content?: string) => Promise<string>
  createFolder: (parentPath: string, name: string) => Promise<string>
  renamePath: (targetPath: string, newName: string) => Promise<string>
  deletePath: (targetPath: string) => Promise<void>
  movePath: (fromPath: string, toDir: string) => Promise<string>
  searchFiles: (query: string) => Promise<FileSearchResult[]>
  selectFolder: () => Promise<string | null>
  revealInFolder: (targetPath: string) => Promise<void>
  duplicatePath: (targetPath: string) => Promise<string>
  getPlatform: () => Promise<'darwin' | 'win32' | 'linux' | string>

  listProviders: () => Promise<ProviderConfig[]>
  saveProviderKey: (providerId: string, apiKey: string) => Promise<ProviderConfig>
  validateProvider: (providerId: string) => Promise<ProviderConfig>
  fetchModels: (providerId: string) => Promise<ProviderConfig>
  listProviderModels: (providerId: string) => Promise<ProviderModelInfo[]>
  updateProvider: (providerId: string, patch: Partial<ProviderConfig>) => Promise<ProviderConfig>
  chatgptSignIn: (options?: { forceNewRegistration?: boolean }) => Promise<ChatGptConnectionInfo>
  chatgptSignOut: () => Promise<ProviderConfig>
  chatgptOpenUsage: () => Promise<void>
  listConversations: () => Promise<Conversation[]>
  getConversation: (id: string) => Promise<Conversation | null>
  deleteConversation: (id: string) => Promise<boolean>
  sendChat: (request: ChatRequest) => Promise<ChatResponse>
  startChatStream: (request: ChatRequest) => Promise<ChatStreamStartResult>
  abortChatStream: (requestId: string) => Promise<boolean>
  onChatStreamEvent: (handler: (event: ChatStreamEvent) => void) => () => void
  listRules: () => Promise<ProjectRule[]>
  saveRule: (rule: ProjectRule) => Promise<ProjectRule>
  deleteRule: (id: string) => Promise<void>
  listGlobalRules: () => Promise<ProjectRule[]>
  saveGlobalRule: (rule: ProjectRule) => Promise<ProjectRule>
  deleteGlobalRule: (id: string) => Promise<void>
  listChangeSets: () => Promise<ChangeSet[]>
  applyChangeSet: (id: string) => Promise<ChangeSet>
  rejectChangeSet: (id: string) => Promise<ChangeSet>
  keepChangeSetsForConversation: (conversationId: string) => Promise<ChangeSet[]>

  getGraph: () => Promise<GraphData>
  rebuildGraph: () => Promise<GraphData>

  onMenuCommand: (
    handler: (
      command: 'new-text-file' | 'open-file' | 'open-folder' | 'close-project',
      payload?: string
    ) => void
  ) => () => void
  onFsTreeChanged: (handler: () => void) => () => void
}

declare global {
  interface Window {
    docspace: DocspaceApi
  }
}

export {}
