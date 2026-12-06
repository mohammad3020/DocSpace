import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels'
import { Files, Network, PanelRightOpen, ScrollText, Search, Settings, Sparkles } from 'lucide-react'
import { FileExplorer } from '../features/explorer/FileExplorer'
import { DocumentEditor } from '../features/editor/DocumentEditor'
import { AiAssistant } from '../features/ai/AiAssistant'
import { useAppStore } from '../stores/app-store'
import { Tooltip } from '../shared/ui'
import { useTranslation } from 'react-i18next'
import clsx from 'clsx'

export function WorkspaceShell(): JSX.Element {
  const { t } = useTranslation()
  const project = useAppStore((s) => s.project)
  const activePath = useAppStore((s) => s.activePath)
  const tabs = useAppStore((s) => s.tabs)
  const explorerMode = useAppStore((s) => s.explorerMode)
  const setExplorerMode = useAppStore((s) => s.setExplorerMode)
  const settingsFocused = useAppStore((s) => s.settingsFocused)
  const focusSettingsTab = useAppStore((s) => s.focusSettingsTab)
  const rulesFocused = useAppStore((s) => s.rulesFocused)
  const focusRulesTab = useAppStore((s) => s.focusRulesTab)
  const ruleEditorFocus = useAppStore((s) => s.ruleEditorFocus)
  const setGraphOpen = useAppStore((s) => s.setGraphOpen)
  const assistantOpen = useAppStore((s) => s.assistantOpen)
  const setAssistantOpen = useAppStore((s) => s.setAssistantOpen)
  const active = tabs.find((t) => t.path === activePath)

  return (
    <div className="flex h-full flex-col bg-app">
      <div className="flex min-h-0 flex-1">
        <aside className="activity-bar flex w-[52px] shrink-0 flex-col items-center gap-0.5 overflow-visible py-2">
          <Tooltip label={t('tooltipExplorer')} side="right">
            <button
              type="button"
              className={clsx('activity-btn', explorerMode === 'files' && 'active')}
              aria-label={t('tooltipExplorer')}
              onClick={() => setExplorerMode('files')}
            >
              <Files size={20} strokeWidth={1.6} />
            </button>
          </Tooltip>
          <Tooltip label={t('tooltipSearch')} side="right">
            <button
              type="button"
              className={clsx('activity-btn', explorerMode === 'search' && 'active')}
              aria-label={t('tooltipSearch')}
              onClick={() => setExplorerMode('search')}
            >
              <Search size={20} strokeWidth={1.6} />
            </button>
          </Tooltip>
          <Tooltip label={t('tooltipGraph')} side="right">
            <button
              type="button"
              className="activity-btn"
              aria-label={t('tooltipGraph')}
              onClick={() => setGraphOpen(true)}
            >
              <Network size={20} strokeWidth={1.6} />
            </button>
          </Tooltip>
          <Tooltip label={t('tooltipRules')} side="right">
            <button
              type="button"
              className={clsx('activity-btn', rulesFocused && 'active')}
              aria-label={t('tooltipRules')}
              onClick={() => focusRulesTab()}
            >
              <ScrollText size={20} strokeWidth={1.6} />
            </button>
          </Tooltip>
          <div className="flex-1" />
          <Tooltip label={t('tooltipSettings')} side="right">
            <button
              type="button"
              className={clsx('activity-btn', settingsFocused && 'active')}
              aria-label={t('tooltipSettings')}
              onClick={() => focusSettingsTab()}
            >
              <Settings size={20} strokeWidth={1.6} />
            </button>
          </Tooltip>
        </aside>

        <PanelGroup
          key={assistantOpen ? 'with-assistant' : 'editor-only'}
          direction="horizontal"
          className="min-w-0 flex-1"
        >
          <Panel
            defaultSize={assistantOpen ? 20 : 22}
            minSize={14}
            maxSize={32}
            className="overflow-hidden border-r border-border-subtle bg-subtle"
          >
            <FileExplorer />
          </Panel>
          <PanelResizeHandle className="resize-handle" />
          <Panel
            defaultSize={assistantOpen ? 52 : 78}
            minSize={30}
            className="overflow-hidden bg-panel"
          >
            <DocumentEditor />
          </Panel>
          {assistantOpen ? (
            <>
              <PanelResizeHandle className="resize-handle" />
              <Panel
                defaultSize={28}
                minSize={20}
                maxSize={42}
                className="assistant-panel overflow-hidden"
              >
                <AiAssistant />
              </Panel>
            </>
          ) : null}
        </PanelGroup>

        {!assistantOpen ? (
          <aside className="assistant-rail" aria-label={t('aiAssistant')}>
            <button
              type="button"
              className="assistant-rail-btn"
              title={t('openAssistant')}
              onClick={() => setAssistantOpen(true)}
            >
              <Sparkles size={16} strokeWidth={1.7} />
              <PanelRightOpen size={14} strokeWidth={1.8} className="assistant-rail-open-icon" />
            </button>
          </aside>
        ) : null}
      </div>

      <footer className="status-bar">
        <div className="flex items-center gap-3">
          <span
            className={clsx(
              !settingsFocused &&
                !rulesFocused &&
                !ruleEditorFocus &&
                active?.dirty &&
                'font-medium text-accent'
            )}
          >
            {settingsFocused
              ? t('settings')
              : rulesFocused
                ? t('rules')
                : ruleEditorFocus
                  ? t('rules')
                  : active?.dirty
                    ? 'Unsaved'
                    : 'Saved'}
          </span>
          <span className="max-w-[240px] truncate">{project?.name}</span>
        </div>
        <div className="flex items-center gap-3">
          <span>
            {settingsFocused
              ? t('settings')
              : rulesFocused
                ? t('rules')
                : ruleEditorFocus
                  ? t('rules')
                  : active?.document.kind ?? 'No file'}
          </span>
          <span>UTF-8</span>
          <span>DocSpace</span>
        </div>
      </footer>
    </div>
  )
}
