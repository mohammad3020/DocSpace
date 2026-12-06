import {
  Menu,
  app,
  BrowserWindow,
  dialog,
  shell,
  type MenuItemConstructorOptions
} from 'electron'
import { dirname } from 'path'
import { listRecentProjects } from './db'
import { openProject, getCurrentProject } from './project-service'
import * as fsService from './fs-service'

export type CreateWindowFn = (options?: { startOnWelcome?: boolean }) => void

function sendToFocused(channel: string, ...args: unknown[]): void {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  win?.webContents.send(channel, ...args)
}

async function openFolderFromDialog(): Promise<void> {
  const folder = await fsService.selectFolder()
  if (!folder) return
  openProject(folder)
  sendToFocused('menu:open-folder', folder)
  rebuildAppMenu()
}

async function openFileFromDialog(): Promise<void> {
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [
      { name: 'Documents', extensions: ['md', 'markdown', 'txt', 'csv', 'json', 'yaml', 'yml'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  })
  if (result.canceled || !result.filePaths[0]) return
  const filePath = result.filePaths[0]
  const project = getCurrentProject()
  const folder = dirname(filePath)
  if (!project) {
    openProject(folder)
  }
  sendToFocused('menu:open-file', filePath)
  rebuildAppMenu()
}

function recentSubmenu(): MenuItemConstructorOptions[] {
  const recent = listRecentProjects()
  if (recent.length === 0) {
    return [{ label: 'No Recent Projects', enabled: false }]
  }
  return recent.slice(0, 12).map((item) => ({
    label: item.name,
    toolTip: item.path,
    click: (): void => {
      openProject(item.path)
      sendToFocused('menu:open-folder', item.path)
      rebuildAppMenu()
    }
  }))
}

let createWindowRef: CreateWindowFn = () => undefined

export function setMenuWindowFactory(fn: CreateWindowFn): void {
  createWindowRef = fn
}

export function rebuildAppMenu(): void {
  const isMac = process.platform === 'darwin'

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const }
            ]
          }
        ]
      : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'New Text File',
          accelerator: 'CmdOrCtrl+N',
          click: (): void => sendToFocused('menu:new-text-file')
        },
        {
          label: 'New Window',
          accelerator: 'CmdOrCtrl+Shift+N',
          click: (): void => createWindowRef({ startOnWelcome: true })
        },
        { type: 'separator' },
        {
          label: 'Open...',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: (): void => {
            void openFileFromDialog()
          }
        },
        {
          label: 'Open Folder...',
          accelerator: 'CmdOrCtrl+O',
          click: (): void => {
            void openFolderFromDialog()
          }
        },
        {
          label: 'Open Recent',
          submenu: recentSubmenu()
        },
        { type: 'separator' },
        {
          label: 'Close',
          accelerator: 'CmdOrCtrl+W',
          click: (): void => sendToFocused('menu:close-project')
        }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        ...(isMac
          ? [
              { role: 'pasteAndMatchStyle' as const },
              { role: 'delete' as const },
              { role: 'selectAll' as const }
            ]
          : [
              { role: 'delete' as const },
              { type: 'separator' as const },
              { role: 'selectAll' as const }
            ])
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac
          ? [
              { type: 'separator' as const },
              { role: 'front' as const },
              { type: 'separator' as const },
              { role: 'window' as const }
            ]
          : [{ role: 'close' as const }])
      ]
    },
    {
      role: 'help',
      submenu: [
        {
          label: 'DocSpace Website',
          click: (): void => {
            void shell.openExternal('https://github.com')
          }
        }
      ]
    }
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

export function installAppMenu(createWindow: CreateWindowFn): void {
  setMenuWindowFactory(createWindow)
  rebuildAppMenu()
}