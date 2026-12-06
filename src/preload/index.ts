import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type DocspaceApi } from '../shared/ipc'
import type {
  AppSettings,
  ChangeSet,
  ChatRequest,
  ChatStreamEvent,
  ProjectRule,
  ProviderConfig,
  ThemePreference
} from '../shared/types'

const api: DocspaceApi = {
  getSettings: () => ipcRenderer.invoke(IPC.app.getSettings),
  setSettings: (settings) => ipcRenderer.invoke(IPC.app.setSettings, settings),
  getTheme: () => ipcRenderer.invoke(IPC.app.getTheme),
  setTheme: (theme: ThemePreference) => ipcRenderer.invoke(IPC.app.setTheme, theme),
  setWindowMode: (mode) => ipcRenderer.invoke(IPC.app.setWindowMode, mode),
  getVersion: () => ipcRenderer.invoke(IPC.app.getVersion),

  listRecentProjects: () => ipcRenderer.invoke(IPC.project.listRecent),
  createProject: (input) => ipcRenderer.invoke(IPC.project.create, input),
  openProject: (path) => ipcRenderer.invoke(IPC.project.open, path),
  closeProject: () => ipcRenderer.invoke(IPC.project.close),
  getCurrentProject: () => ipcRenderer.invoke(IPC.project.getCurrent),
  listTemplates: () => ipcRenderer.invoke(IPC.project.listTemplates),

  listTree: (rootPath) => ipcRenderer.invoke(IPC.fs.listTree, rootPath),
  readFile: (filePath) => ipcRenderer.invoke(IPC.fs.readFile, filePath),
  writeFile: (filePath, content) => ipcRenderer.invoke(IPC.fs.writeFile, filePath, content),
  readBinary: async (filePath) => {
    const data = (await ipcRenderer.invoke(IPC.fs.readBinary, filePath)) as ArrayBuffer
    return new Uint8Array(data)
  },
  writeBinary: (filePath, data) =>
    ipcRenderer.invoke(
      IPC.fs.writeBinary,
      filePath,
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
    ),
  prepareDocx: async (filePath, direction = 'auto') => {
    const result = (await ipcRenderer.invoke(IPC.fs.prepareDocx, filePath, direction)) as {
      data: ArrayBuffer
      direction: 'rtl' | 'ltr'
    }
    return { data: new Uint8Array(result.data), direction: result.direction }
  },
  prepareXlsx: async (filePath, direction = 'auto') => {
    const result = (await ipcRenderer.invoke(IPC.fs.prepareXlsx, filePath, direction)) as {
      data: ArrayBuffer
      direction: 'rtl' | 'ltr'
    }
    return { data: new Uint8Array(result.data), direction: result.direction }
  },
  preparePptx: async (filePath, direction = 'auto') => {
    const result = (await ipcRenderer.invoke(IPC.fs.preparePptx, filePath, direction)) as {
      data: ArrayBuffer
      direction: 'rtl' | 'ltr'
    }
    return { data: new Uint8Array(result.data), direction: result.direction }
  },
  createFile: (parentPath, name, content) =>
    ipcRenderer.invoke(IPC.fs.createFile, parentPath, name, content),
  createFolder: (parentPath, name) =>
    ipcRenderer.invoke(IPC.fs.createFolder, parentPath, name),
  renamePath: (targetPath, newName) => ipcRenderer.invoke(IPC.fs.rename, targetPath, newName),
  deletePath: (targetPath) => ipcRenderer.invoke(IPC.fs.delete, targetPath),
  movePath: (fromPath, toDir) => ipcRenderer.invoke(IPC.fs.move, fromPath, toDir),
  searchFiles: (query) => ipcRenderer.invoke(IPC.fs.search, query),
  selectFolder: () => ipcRenderer.invoke(IPC.fs.selectFolder),
  revealInFolder: (targetPath) => ipcRenderer.invoke(IPC.fs.revealInFolder, targetPath),
  duplicatePath: (targetPath) => ipcRenderer.invoke(IPC.fs.duplicate, targetPath),
  getPlatform: () => ipcRenderer.invoke(IPC.system.getPlatform),

  listProviders: () => ipcRenderer.invoke(IPC.ai.listProviders),
  saveProviderKey: (providerId, apiKey) =>
    ipcRenderer.invoke(IPC.ai.saveProviderKey, providerId, apiKey),
  validateProvider: (providerId) => ipcRenderer.invoke(IPC.ai.validateProvider, providerId),
  fetchModels: (providerId) => ipcRenderer.invoke(IPC.ai.fetchModels, providerId),
  listProviderModels: (providerId) => ipcRenderer.invoke(IPC.ai.listProviderModels, providerId),
  updateProvider: (providerId, patch: Partial<ProviderConfig>) =>
    ipcRenderer.invoke(IPC.ai.updateProvider, providerId, patch),
  chatgptSignIn: (options) => ipcRenderer.invoke(IPC.ai.chatgptSignIn, options),
  chatgptSignOut: () => ipcRenderer.invoke(IPC.ai.chatgptSignOut),
  chatgptOpenUsage: () => ipcRenderer.invoke(IPC.ai.chatgptOpenUsage),
  listConversations: () => ipcRenderer.invoke(IPC.ai.listConversations),
  getConversation: (id) => ipcRenderer.invoke(IPC.ai.getConversation, id),
  deleteConversation: (id) => ipcRenderer.invoke(IPC.ai.deleteConversation, id),
  sendChat: (request: ChatRequest) => ipcRenderer.invoke(IPC.ai.sendChat, request),
  startChatStream: (request: ChatRequest) =>
    ipcRenderer.invoke(IPC.ai.startChatStream, request),
  abortChatStream: (requestId) => ipcRenderer.invoke(IPC.ai.abortChatStream, requestId),
  onChatStreamEvent: (handler) => {
    const onEvent = (_e: Electron.IpcRendererEvent, event: ChatStreamEvent): void => handler(event)
    ipcRenderer.on(IPC.ai.chatStreamEvent, onEvent)
    return () => {
      ipcRenderer.removeListener(IPC.ai.chatStreamEvent, onEvent)
    }
  },
  listRules: () => ipcRenderer.invoke(IPC.ai.listRules),
  saveRule: (rule: ProjectRule) => ipcRenderer.invoke(IPC.ai.saveRule, rule),
  deleteRule: (id) => ipcRenderer.invoke(IPC.ai.deleteRule, id),
  listGlobalRules: () => ipcRenderer.invoke(IPC.ai.listGlobalRules),
  saveGlobalRule: (rule: ProjectRule) => ipcRenderer.invoke(IPC.ai.saveGlobalRule, rule),
  deleteGlobalRule: (id) => ipcRenderer.invoke(IPC.ai.deleteGlobalRule, id),
  listChangeSets: () => ipcRenderer.invoke(IPC.ai.listChangeSets),
  applyChangeSet: (id) => ipcRenderer.invoke(IPC.ai.applyChangeSet, id),
  rejectChangeSet: (id) => ipcRenderer.invoke(IPC.ai.rejectChangeSet, id),
  keepChangeSetsForConversation: (conversationId) =>
    ipcRenderer.invoke(IPC.ai.keepChangeSetsForConversation, conversationId),

  getGraph: () => ipcRenderer.invoke(IPC.graph.getGraph),
  rebuildGraph: () => ipcRenderer.invoke(IPC.graph.rebuild),

  onMenuCommand: (handler) => {
    const onNew = (): void => handler('new-text-file')
    const onOpenFile = (_e: Electron.IpcRendererEvent, path: string): void =>
      handler('open-file', path)
    const onOpenFolder = (_e: Electron.IpcRendererEvent, path: string): void =>
      handler('open-folder', path)
    const onCloseProject = (): void => handler('close-project')
    ipcRenderer.on(IPC.menu.newTextFile, onNew)
    ipcRenderer.on(IPC.menu.openFile, onOpenFile)
    ipcRenderer.on(IPC.menu.openFolder, onOpenFolder)
    ipcRenderer.on(IPC.menu.closeProject, onCloseProject)
    return () => {
      ipcRenderer.removeListener(IPC.menu.newTextFile, onNew)
      ipcRenderer.removeListener(IPC.menu.openFile, onOpenFile)
      ipcRenderer.removeListener(IPC.menu.openFolder, onOpenFolder)
      ipcRenderer.removeListener(IPC.menu.closeProject, onCloseProject)
    }
  },

  onFsTreeChanged: (handler) => {
    const onChange = (): void => handler()
    ipcRenderer.on(IPC.fs.treeChanged, onChange)
    return () => {
      ipcRenderer.removeListener(IPC.fs.treeChanged, onChange)
    }
  }
}

contextBridge.exposeInMainWorld('docspace', api)

export type { DocspaceApi, AppSettings, ChangeSet }
