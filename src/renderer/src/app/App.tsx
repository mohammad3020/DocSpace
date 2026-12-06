import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../stores/app-store'
import { WorkspaceShell } from './WorkspaceShell'
import { WelcomeScreen } from '../features/workspace/WelcomeScreen'
import { SettingsView } from '../features/settings/SettingsView'
import { GraphModal } from '../features/graph/GraphModal'
import { ErrorBoundary } from '../shared/ErrorBoundary'
import { Button } from '../shared/ui'
import { applyTheme } from '../lib/theme'

export function App(): JSX.Element {
  const { t } = useTranslation()
  const bootstrap = useAppStore((s) => s.bootstrap)
  const project = useAppStore((s) => s.project)
  const theme = useAppStore((s) => s.theme)
  const settingsOpen = useAppStore((s) => s.settingsOpen)
  const graphOpen = useAppStore((s) => s.graphOpen)
  const notice = useAppStore((s) => s.notice)
  const setNotice = useAppStore((s) => s.setNotice)
  const openProjectPath = useAppStore((s) => s.openProjectPath)
  const closeCurrentProject = useAppStore((s) => s.closeCurrentProject)
  const openFile = useAppStore((s) => s.openFile)
  const createFile = useAppStore((s) => s.createFile)

  useEffect(() => {
    void bootstrap()
  }, [bootstrap])

  useEffect(() => {
    const onUnload = (): void => {
      void useAppStore.getState().saveAllDirty()
    }
    window.addEventListener('beforeunload', onUnload)
    return () => window.removeEventListener('beforeunload', onUnload)
  }, [])

  useEffect(() => {
    void window.docspace.setWindowMode(project ? 'workspace' : 'welcome')
  }, [project])

  useEffect(() => {
    applyTheme(theme)
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (): void => {
      if (theme === 'system') applyTheme('system')
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [theme])

  useEffect(() => {
    return window.docspace.onMenuCommand((command, payload) => {
      if (command === 'close-project') {
        void closeCurrentProject()
        return
      }
      if (command === 'new-text-file') {
        if (!useAppStore.getState().project) {
          useAppStore.getState().setNotice({
            title: 'No project open',
            message: 'Open a folder first to create a file.'
          })
          return
        }
        void createFile('untitled.md')
        return
      }
      if (command === 'open-folder' && payload) {
        void openProjectPath(payload)
        return
      }
      if (command === 'open-file' && payload) {
        void (async () => {
          const current = useAppStore.getState().project
          const parent = payload.replace(/[/\\][^/\\]+$/, '')
          if (!current || !payload.startsWith(current.path)) {
            await openProjectPath(parent)
          }
          await openFile(payload)
        })()
      }
    })
  }, [closeCurrentProject, createFile, openFile, openProjectPath])

  useEffect(() => {
    if (!project) return
    if (typeof window.docspace.onFsTreeChanged !== 'function') return
    return window.docspace.onFsTreeChanged(() => {
      void useAppStore.getState().syncTreeFromDisk()
    })
  }, [project])

  return (
    <div className="h-full w-full overflow-hidden bg-app">
      <ErrorBoundary fallbackTitle="DocSpace hit an unexpected error.">
        {project ? (
          <WorkspaceShell />
        ) : settingsOpen ? (
          <SettingsView />
        ) : (
          <WelcomeScreen />
        )}
      </ErrorBoundary>
      {graphOpen ? <GraphModal /> : null}
      {notice ? (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-[var(--radius-panel)] border border-border-subtle bg-elevated shadow-float">
            <div className="border-b border-border-subtle px-4 py-3">
              <h3 className="text-sm font-semibold text-fg">{notice.title}</h3>
            </div>
            <div className="break-words px-4 py-4 text-sm text-fg-secondary [overflow-wrap:anywhere]">
              {notice.message}
            </div>
            <div className="flex justify-end border-t border-border-subtle px-4 py-3">
              <Button size="sm" variant="primary" onClick={() => setNotice(null)}>
                {t('ok')}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
