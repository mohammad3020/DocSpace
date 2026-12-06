import { app, BrowserWindow, ipcMain, nativeTheme, protocol, shell } from 'electron'
import { existsSync } from 'fs'
import { join } from 'path'
import { electronApp, optimizer, is } from './electron-toolkit'
import { IPC } from '../shared/ipc'
import { getAppSettings, listRecentProjects, setAppSettings } from './db'
import {
  closeProject,
  createProject,
  getCurrentProject,
  listTemplates,
  openProject
} from './project-service'
import * as fsService from './fs-service'
import * as providers from './ai/providers'
import { openChatGptUsageSettings } from './ai/chatgpt-oauth'
import * as rules from './ai/rules'
import * as globalRules from './ai/global-rules'
import * as conversations from './ai/conversations'
import * as changesets from './ai/changesets'
import { abortChatStream, sendChat, startChatStream } from './ai/chat'
import { buildGraph, getGraph } from './graph-service'
import type { AppSettings, ThemePreference } from '../shared/types'
import { registerLocalFileProtocol } from './protocol'
import { installAppMenu, rebuildAppMenu } from './menu'
import { startProjectWatcher, stopProjectWatcher, suppressWatcher } from './project-watcher'

// Must run before ready — fixes macOS menu bar name ("Electron" → "DocSpace")
app.setName('DocSpace')

function resolveWindowBackground(): string {
  const theme = getAppSettings().theme
  const dark =
    theme === 'dark' || (theme !== 'light' && nativeTheme.shouldUseDarkColors)
  return dark ? '#1e1f24' : '#e4e5e8'
}

const WINDOW = {
  width: 1440,
  height: 900,
  minWidth: 1000,
  minHeight: 640
} as const

/** Home and workspace share the same window size — never shrink on welcome. */
function applyWindowMode(win: BrowserWindow, _mode: 'welcome' | 'workspace'): void {
  win.setMinimumSize(WINDOW.minWidth, WINDOW.minHeight)
  win.setResizable(true)
}

function resolveAppIconPath(): string | undefined {
  const candidates = is.dev
    ? [join(__dirname, '../../resources/icon.png'), join(__dirname, '../../build/icon.png')]
    : [join(process.resourcesPath, 'icon.png')]
  return candidates.find((path) => existsSync(path))
}

type CreateWindowOptions = {
  /** Skip restoring lastProjectPath — show Open Folder / Recent home. */
  startOnWelcome?: boolean
}

function createWindow(options: CreateWindowOptions = {}): void {
  const icon = resolveAppIconPath()
  const startOnWelcome = Boolean(options.startOnWelcome)
  const mainWindow = new BrowserWindow({
    width: WINDOW.width,
    height: WINDOW.height,
    minWidth: WINDOW.minWidth,
    minHeight: WINDOW.minHeight,
    show: false,
    title: 'DocSpace',
    center: true,
    backgroundColor: resolveWindowBackground(),
    ...(icon ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true
    }
  })

  mainWindow.on('ready-to-show', () => {
    applyWindowMode(mainWindow, 'welcome')
    mainWindow.show()
    mainWindow.setTitle('DocSpace')
  })
  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    const url = new URL(process.env['ELECTRON_RENDERER_URL'])
    if (startOnWelcome) url.searchParams.set('welcome', '1')
    mainWindow.loadURL(url.toString())
  } else if (startOnWelcome) {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'), {
      query: { welcome: '1' }
    })
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function registerIpc(): void {
  ipcMain.handle(IPC.app.getSettings, () => getAppSettings())
  ipcMain.handle(IPC.app.setSettings, (_e, patch: Partial<AppSettings>) => setAppSettings(patch))
  ipcMain.handle(IPC.app.getTheme, () => getAppSettings().theme)
  ipcMain.handle(IPC.app.setTheme, (_e, theme: ThemePreference) => {
    const next = setAppSettings({ theme }).theme
    const dark = theme === 'dark' || (theme !== 'light' && nativeTheme.shouldUseDarkColors)
    for (const win of BrowserWindow.getAllWindows()) {
      win.setBackgroundColor(dark ? '#1e1f24' : '#e4e5e8')
    }
    return next
  })
  ipcMain.handle(IPC.app.setWindowMode, (e, mode: 'welcome' | 'workspace') => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (win) applyWindowMode(win, mode)
  })
  ipcMain.handle(IPC.app.getVersion, () => app.getVersion())

  ipcMain.handle(IPC.project.listRecent, () => listRecentProjects())
  ipcMain.handle(IPC.project.create, async (_e, input) => {
    const project = createProject(input)
    rebuildAppMenu()
    await startProjectWatcher(project.path)
    return project
  })
  ipcMain.handle(IPC.project.open, async (_e, path: string) => {
    const project = openProject(path)
    rebuildAppMenu()
    await startProjectWatcher(project.path)
    return project
  })
  ipcMain.handle(IPC.project.close, async () => {
    await stopProjectWatcher()
    closeProject()
    rebuildAppMenu()
  })
  ipcMain.handle(IPC.project.getCurrent, () => getCurrentProject())
  ipcMain.handle(IPC.project.listTemplates, () => listTemplates())

  ipcMain.handle(IPC.fs.listTree, (_e, rootPath?: string) => fsService.listTree(rootPath))
  ipcMain.handle(IPC.fs.readFile, (_e, filePath: string) => fsService.readFileDoc(filePath))
  ipcMain.handle(IPC.fs.writeFile, async (_e, filePath: string, content: string) => {
    suppressWatcher()
    await fsService.atomicWrite(filePath, content)
  })
  ipcMain.handle(IPC.fs.readBinary, (_e, filePath: string) => {
    const buf = fsService.readBinary(filePath)
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
  })
  ipcMain.handle(IPC.fs.writeBinary, async (_e, filePath: string, data: ArrayBuffer) => {
    suppressWatcher(1200)
    await fsService.writeBinary(filePath, Buffer.from(data))
  })
  ipcMain.handle(
    IPC.fs.prepareDocx,
    async (_e, filePath: string, direction: 'rtl' | 'ltr' | 'auto' = 'auto') => {
      const { prepareDocxDirection } = await import('./docx-rtl')
      const raw = fsService.readBinary(filePath)
      const prepared = await prepareDocxDirection(raw, direction)
      return {
        data: prepared.buffer.buffer.slice(
          prepared.buffer.byteOffset,
          prepared.buffer.byteOffset + prepared.buffer.byteLength
        ),
        direction: prepared.direction
      }
    }
  )
  ipcMain.handle(
    IPC.fs.prepareXlsx,
    async (_e, filePath: string, direction: 'rtl' | 'ltr' | 'auto' = 'auto') => {
      const { prepareXlsxDirection } = await import('./xlsx-rtl')
      const raw = fsService.readBinary(filePath)
      const prepared = await prepareXlsxDirection(raw, direction)
      return {
        data: prepared.buffer.buffer.slice(
          prepared.buffer.byteOffset,
          prepared.buffer.byteOffset + prepared.buffer.byteLength
        ),
        direction: prepared.direction
      }
    }
  )
  ipcMain.handle(
    IPC.fs.preparePptx,
    async (_e, filePath: string, direction: 'rtl' | 'ltr' | 'auto' = 'auto') => {
      const { preparePptxDirection } = await import('./pptx-rtl')
      const raw = fsService.readBinary(filePath)
      const prepared = await preparePptxDirection(raw, direction)
      return {
        data: prepared.buffer.buffer.slice(
          prepared.buffer.byteOffset,
          prepared.buffer.byteOffset + prepared.buffer.byteLength
        ),
        direction: prepared.direction
      }
    }
  )
  ipcMain.handle(IPC.fs.createFile, async (_e, parentPath: string, name: string, content?: string) => {
    suppressWatcher()
    return fsService.createFile(parentPath, name, content)
  })
  ipcMain.handle(IPC.fs.createFolder, (_e, parentPath: string, name: string) => {
    suppressWatcher()
    return fsService.createFolder(parentPath, name)
  })
  ipcMain.handle(IPC.fs.rename, (_e, targetPath: string, newName: string) => {
    suppressWatcher()
    return fsService.renamePath(targetPath, newName)
  })
  ipcMain.handle(IPC.fs.delete, (_e, targetPath: string) => {
    suppressWatcher()
    fsService.deletePath(targetPath)
  })
  ipcMain.handle(IPC.fs.move, (_e, fromPath: string, toDir: string) => {
    suppressWatcher()
    return fsService.movePath(fromPath, toDir)
  })
  ipcMain.handle(IPC.fs.search, (_e, query: string) => fsService.searchFiles(query))
  ipcMain.handle(IPC.fs.selectFolder, () => fsService.selectFolder())
  ipcMain.handle(IPC.fs.revealInFolder, (_e, targetPath: string) =>
    fsService.revealInFolder(targetPath)
  )
  ipcMain.handle(IPC.fs.duplicate, (_e, targetPath: string) => {
    suppressWatcher()
    return fsService.duplicatePath(targetPath)
  })
  ipcMain.handle(IPC.system.getPlatform, () => process.platform)

  ipcMain.handle(IPC.ai.listProviders, () => providers.listProviders())
  ipcMain.handle(IPC.ai.saveProviderKey, (_e, providerId: string, apiKey: string) =>
    providers.saveProviderKey(providerId, apiKey)
  )
  ipcMain.handle(IPC.ai.validateProvider, (_e, providerId: string) =>
    providers.validateProvider(providerId)
  )
  ipcMain.handle(IPC.ai.fetchModels, (_e, providerId: string) => providers.fetchModels(providerId))
  ipcMain.handle(IPC.ai.listProviderModels, (_e, providerId: string) =>
    providers.listProviderModels(providerId)
  )
  ipcMain.handle(IPC.ai.updateProvider, (_e, providerId: string, patch) =>
    providers.updateProvider(providerId, patch)
  )
  ipcMain.handle(
    IPC.ai.chatgptSignIn,
    (_e, options?: { forceNewRegistration?: boolean }) => providers.connectChatGpt(options)
  )
  ipcMain.handle(IPC.ai.chatgptSignOut, () => providers.disconnectChatGpt())
  ipcMain.handle(IPC.ai.chatgptOpenUsage, () => openChatGptUsageSettings())
  ipcMain.handle(IPC.ai.listConversations, () => conversations.listConversations())
  ipcMain.handle(IPC.ai.getConversation, (_e, id: string) => conversations.getConversation(id))
  ipcMain.handle(IPC.ai.deleteConversation, (_e, id: string) =>
    conversations.deleteConversation(id)
  )
  ipcMain.handle(IPC.ai.sendChat, (_e, request) => sendChat(request))
  ipcMain.handle(IPC.ai.startChatStream, (e, request) =>
    startChatStream(request, (event) => {
      if (!e.sender.isDestroyed()) e.sender.send(IPC.ai.chatStreamEvent, event)
    })
  )
  ipcMain.handle(IPC.ai.abortChatStream, (_e, requestId: string) => abortChatStream(requestId))
  ipcMain.handle(IPC.ai.listRules, () => rules.listRules())
  ipcMain.handle(IPC.ai.saveRule, (_e, rule) => rules.saveRule(rule))
  ipcMain.handle(IPC.ai.deleteRule, (_e, id: string) => rules.deleteRule(id))
  ipcMain.handle(IPC.ai.listGlobalRules, () => globalRules.listGlobalRules())
  ipcMain.handle(IPC.ai.saveGlobalRule, (_e, rule) => globalRules.saveGlobalRule(rule))
  ipcMain.handle(IPC.ai.deleteGlobalRule, (_e, id: string) => globalRules.deleteGlobalRule(id))
  ipcMain.handle(IPC.ai.listChangeSets, () => changesets.listChangeSets())
  ipcMain.handle(IPC.ai.applyChangeSet, (_e, id: string) => changesets.applyChangeSet(id))
  ipcMain.handle(IPC.ai.rejectChangeSet, (_e, id: string) => changesets.rejectChangeSet(id))
  ipcMain.handle(IPC.ai.keepChangeSetsForConversation, (_e, conversationId: string) =>
    changesets.keepChangeSetsForConversation(conversationId)
  )

  ipcMain.handle(IPC.graph.getGraph, () => getGraph())
  ipcMain.handle(IPC.graph.rebuild, () => buildGraph())
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'docspace',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      bypassCSP: true,
      stream: true
    }
  }
])

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.docspace.app')
  if (process.platform === 'darwin') {
    app.setAboutPanelOptions({
      applicationName: 'DocSpace',
      applicationVersion: app.getVersion(),
      version: app.getVersion(),
      copyright: 'DocSpace'
    })
  }
  const dockIcon = resolveAppIconPath()
  if (process.platform === 'darwin' && app.dock && dockIcon) {
    app.dock.setIcon(dockIcon)
  }
  registerLocalFileProtocol()
  app.on('browser-window-created', (_event, window) => {
    optimizer.watchWindowShortcuts(window)
  })
  registerIpc()
  installAppMenu(createWindow)
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  void stopProjectWatcher()
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  void stopProjectWatcher()
})
