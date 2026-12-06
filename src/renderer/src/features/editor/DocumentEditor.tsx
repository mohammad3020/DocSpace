import { useTranslation } from 'react-i18next'
import {
  Code2,
  Eye,
  File,
  FileSpreadsheet,
  FileText,
  FileType,
  Image as ImageIcon,
  PenLine,
  // Presentation, // PowerPoint — temporarily disabled; see docs/powerpoint.md
  ScrollText,
  Settings2,
  Table2,
  X
} from 'lucide-react'
import { useAppStore, pendingAgentDiffForPath } from '../../stores/app-store'
import { MarkdownEditor } from './MarkdownEditor'
import { DocxEditor } from './DocxEditor'
import { DocxWordEditor } from './DocxWordEditor'
import { CsvEditor } from './CsvEditor'
import { SpreadsheetExcelEditor } from './SpreadsheetExcelEditor'
// import { PptxPowerPointEditor } from './PptxPowerPointEditor' // PowerPoint — temporarily disabled
import { ImageViewer, PdfViewer } from './BinaryViewers'
import { SettingsView } from '../settings/SettingsView'
import { RulesView } from '../rules/RulesView'
import { RuleEditorView } from '../rules/RuleEditorView'
import { ErrorBoundary } from '../../shared/ErrorBoundary'
import { detectDirection, directionClass } from '../../lib/rtl'
import clsx from 'clsx'
import { useEffect, useMemo, type ReactNode } from 'react'
import type { OpenDocument } from '@shared/types'

function fileIcon(kind: OpenDocument['kind']): ReactNode {
  const props = { size: 14, strokeWidth: 1.7, className: 'shrink-0 opacity-70' } as const
  switch (kind) {
    case 'markdown':
      return <FileText {...props} />
    case 'csv':
    case 'xlsx':
      return <FileSpreadsheet {...props} />
    // case 'pptx': // PowerPoint — temporarily disabled
    //   return <Presentation {...props} />
    case 'image':
      return <ImageIcon {...props} />
    case 'pdf':
    case 'docx':
      return <FileText {...props} />
    default:
      return <File {...props} />
  }
}

const MD_MODES = [
  { id: 'rich' as const, labelKey: 'richMode' as const, Icon: PenLine },
  { id: 'source' as const, labelKey: 'sourceMode' as const, Icon: Code2 },
  { id: 'preview' as const, labelKey: 'previewMode' as const, Icon: Eye }
]

const DOCX_MODES = [
  { id: 'rich' as const, labelKey: 'docxSimpleMode' as const, Icon: PenLine },
  { id: 'word' as const, labelKey: 'docxWordMode' as const, Icon: FileType }
]

const SHEET_MODES = [
  { id: 'rich' as const, labelKey: 'sheetSimpleMode' as const, Icon: PenLine },
  { id: 'excel' as const, labelKey: 'sheetExcelMode' as const, Icon: Table2 }
]

// PowerPoint — temporarily disabled; see docs/powerpoint.md
// const PPTX_MODES = [
//   { id: 'preview' as const, labelKey: 'previewMode' as const, Icon: Eye },
//   { id: 'powerpoint' as const, labelKey: 'pptxPowerPointMode' as const, Icon: Presentation }
// ]

export function DocumentEditor(): JSX.Element {
  const { t } = useTranslation()
  const tabs = useAppStore((s) => s.tabs)
  const activePath = useAppStore((s) => s.activePath)
  const setActivePath = useAppStore((s) => s.setActivePath)
  const closeTab = useAppStore((s) => s.closeTab)
  const setDraft = useAppStore((s) => s.setDraft)
  const setMode = useAppStore((s) => s.setMode)
  const saveAllDirty = useAppStore((s) => s.saveAllDirty)
  const settingsOpen = useAppStore((s) => s.settingsOpen)
  const settingsFocused = useAppStore((s) => s.settingsFocused)
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen)
  const focusSettingsTab = useAppStore((s) => s.focusSettingsTab)
  const rulesOpen = useAppStore((s) => s.rulesOpen)
  const rulesFocused = useAppStore((s) => s.rulesFocused)
  const setRulesOpen = useAppStore((s) => s.setRulesOpen)
  const focusRulesTab = useAppStore((s) => s.focusRulesTab)
  const ruleEditorTabs = useAppStore((s) => s.ruleEditorTabs)
  const ruleEditorFocus = useAppStore((s) => s.ruleEditorFocus)
  const focusRuleEditor = useAppStore((s) => s.focusRuleEditor)
  const closeRuleEditor = useAppStore((s) => s.closeRuleEditor)
  const globalRules = useAppStore((s) => s.globalRules)
  const projectRules = useAppStore((s) => s.rules)
  const changeSets = useAppStore((s) => s.changeSets)
  const project = useAppStore((s) => s.project)
  const keepChangeSet = useAppStore((s) => s.keepChangeSet)

  const active = tabs.find((tab) => tab.path === activePath)
  const agentDiff = useMemo(
    () =>
      active ? pendingAgentDiffForPath(changeSets, project?.path, active.path) : null,
    [active, changeSets, project?.path]
  )
  const pendingChangeSetId = useMemo(() => {
    if (!active || !project) return null
    for (const cs of changeSets) {
      if (cs.status !== 'proposed') continue
      const hit = cs.changes.some((change) => {
        const rel =
          change.operation === 'rename' || change.operation === 'move'
            ? change.toPath || change.path
            : change.path
        const sep = project.path.includes('\\') ? '\\' : '/'
        const abs = `${project.path.replace(/[/\\]+$/, '')}${sep}${rel.replace(/^[/\\]+/, '').split(/[/\\]/).join(sep)}`
        return abs === active.path
      })
      if (hit) return cs.id
    }
    return null
  }, [active, changeSets, project])
  const showSettings = settingsOpen && settingsFocused
  const showRules = rulesOpen && rulesFocused
  const showRuleEditor = !!ruleEditorFocus
  const textDirection = useMemo(
    () => (active?.document.kind === 'text' ? detectDirection(active.draft) : 'ltr'),
    [active?.document.kind, active?.draft]
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void saveAllDirty()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [saveAllDirty])

  useEffect(() => {
    const timer = window.setInterval(() => {
      void useAppStore.getState().saveAllDirty()
    }, 4000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const onHide = (): void => {
      void useAppStore.getState().saveAllDirty()
    }
    window.addEventListener('blur', onHide)
    return () => window.removeEventListener('blur', onHide)
  }, [])

  if (!active && !settingsOpen && !rulesOpen && ruleEditorTabs.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-panel">
        <p className="empty-state max-w-xs">Select a file from the explorer to begin editing.</p>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <div className="tab-bar scrollbar-thin" role="tablist" aria-label="Open files">
        {tabs.map((tab) => {
          const isActive =
            !settingsFocused && !rulesFocused && !ruleEditorFocus && tab.path === activePath
          return (
            <div
              key={tab.path}
              role="tab"
              aria-selected={isActive}
              className={clsx('tab group', isActive && 'active', tab.dirty && 'dirty')}
            >
              <button
                type="button"
                onClick={() => setActivePath(tab.path)}
                className="tab-main"
                title={tab.document.relativePath || tab.document.path}
              >
                {fileIcon(tab.document.kind)}
                <span className="tab-title">{tab.document.name}</span>
              </button>
              <button
                type="button"
                className={clsx('tab-close', tab.dirty && 'has-dirty')}
                onClick={() => {
                  void (async () => {
                    await saveAllDirty()
                    closeTab(tab.path)
                  })()
                }}
                aria-label="Close tab"
              >
                <span className="tab-dirty-dot" aria-hidden />
                <X className="tab-close-icon" size={12} strokeWidth={2.2} />
              </button>
            </div>
          )
        })}
        {rulesOpen ? (
          <div
            role="tab"
            aria-selected={rulesFocused}
            className={clsx('tab group', rulesFocused && 'active')}
          >
            <button
              type="button"
              onClick={() => focusRulesTab()}
              className="tab-main"
              title={t('rules')}
            >
              <ScrollText size={14} strokeWidth={1.7} className="shrink-0 opacity-70" />
              <span className="tab-title">{t('rules')}</span>
            </button>
            <button
              type="button"
              className="tab-close"
              onClick={() => setRulesOpen(false)}
              aria-label={t('close')}
            >
              <X className="tab-close-icon" size={12} strokeWidth={2.2} />
            </button>
          </div>
        ) : null}
        {ruleEditorTabs.map((editorTab) => {
          const list = editorTab.scope === 'global' ? globalRules : projectRules
          const rule = list.find((r) => r.id === editorTab.ruleId)
          const title = rule?.title.trim() || t('untitledRule')
          const isActive =
            !!ruleEditorFocus &&
            ruleEditorFocus.scope === editorTab.scope &&
            ruleEditorFocus.ruleId === editorTab.ruleId
          return (
            <div
              key={`${editorTab.scope}:${editorTab.ruleId}`}
              role="tab"
              aria-selected={isActive}
              className={clsx('tab group', isActive && 'active')}
            >
              <button
                type="button"
                onClick={() => focusRuleEditor(editorTab.scope, editorTab.ruleId)}
                className="tab-main"
                title={title}
              >
                <ScrollText size={14} strokeWidth={1.7} className="shrink-0 opacity-70" />
                <span className="tab-title">{title}</span>
              </button>
              <button
                type="button"
                className="tab-close"
                onClick={() => closeRuleEditor(editorTab.scope, editorTab.ruleId)}
                aria-label={t('close')}
              >
                <X className="tab-close-icon" size={12} strokeWidth={2.2} />
              </button>
            </div>
          )
        })}
        {settingsOpen ? (
          <div
            role="tab"
            aria-selected={settingsFocused}
            className={clsx('tab group', settingsFocused && 'active')}
          >
            <button
              type="button"
              onClick={() => focusSettingsTab()}
              className="tab-main"
              title={t('settings')}
            >
              <Settings2 size={14} strokeWidth={1.7} className="shrink-0 opacity-70" />
              <span className="tab-title">{t('settings')}</span>
            </button>
            <button
              type="button"
              className="tab-close"
              onClick={() => setSettingsOpen(false)}
              aria-label={t('close')}
            >
              <X className="tab-close-icon" size={12} strokeWidth={2.2} />
            </button>
          </div>
        ) : null}
      </div>

      {showRuleEditor && ruleEditorFocus ? (
        <div className="min-h-0 flex-1 overflow-hidden bg-panel">
          <RuleEditorView scope={ruleEditorFocus.scope} ruleId={ruleEditorFocus.ruleId} />
        </div>
      ) : null}

      {showRules ? (
        <div className="min-h-0 flex-1 overflow-hidden bg-panel">
          <RulesView />
        </div>
      ) : null}

      {showSettings ? (
        <div className="min-h-0 flex-1 overflow-hidden bg-panel">
          <SettingsView embedded />
        </div>
      ) : null}

      {!showSettings && !showRules && !showRuleEditor && active ? (
        <>
          {active.document.kind === 'markdown' ? (
            <div className="editor-toolbar">
              <div className="editor-mode-switch" role="tablist" aria-label="Markdown view">
                {MD_MODES.map(({ id, labelKey, Icon }) => {
                  const selected = active.mode === id
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      className={clsx('editor-mode-btn', selected && 'active')}
                      onClick={() => void setMode(active.path, id)}
                    >
                      <Icon size={13} strokeWidth={1.8} />
                      <span>{t(labelKey)}</span>
                    </button>
                  )
                })}
              </div>
              <span className="editor-path" title={active.document.relativePath}>
                {active.document.relativePath}
              </span>
            </div>
          ) : null}

          {active.document.kind === 'docx' ? (
            <div className="editor-toolbar">
              <div className="editor-mode-switch" role="tablist" aria-label="Word document view">
                {DOCX_MODES.map(({ id, labelKey, Icon }) => {
                  const selected = active.mode === id
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      className={clsx('editor-mode-btn', selected && 'active')}
                      onClick={() => void setMode(active.path, id)}
                    >
                      <Icon size={13} strokeWidth={1.8} />
                      <span>{t(labelKey)}</span>
                    </button>
                  )
                })}
              </div>
              <span className="editor-path" title={active.document.relativePath}>
                {active.document.relativePath}
              </span>
            </div>
          ) : null}

          {active.document.kind === 'csv' || active.document.kind === 'xlsx' ? (
            <div className="editor-toolbar">
              <div className="editor-mode-switch" role="tablist" aria-label="Spreadsheet view">
                {SHEET_MODES.map(({ id, labelKey, Icon }) => {
                  const selected = active.mode === id
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      className={clsx('editor-mode-btn', selected && 'active')}
                      onClick={() => void setMode(active.path, id)}
                    >
                      <Icon size={13} strokeWidth={1.8} />
                      <span>{t(labelKey)}</span>
                    </button>
                  )
                })}
              </div>
              <span className="editor-path" title={active.document.relativePath}>
                {active.document.relativePath}
              </span>
            </div>
          ) : null}

          {/* PowerPoint toolbar — temporarily disabled; see docs/powerpoint.md
          {active.document.kind === 'pptx' ? (
            <div className="editor-toolbar">
              <div className="editor-mode-switch" role="tablist" aria-label="PowerPoint view">
                {PPTX_MODES.map(({ id, labelKey, Icon }) => {
                  const selected = active.mode === id
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      className={clsx('editor-mode-btn', selected && 'active')}
                      onClick={() => void setMode(active.path, id)}
                    >
                      <Icon size={13} strokeWidth={1.8} />
                      <span>{t(labelKey)}</span>
                    </button>
                  )
                })}
              </div>
              <span className="editor-path" title={active.document.relativePath}>
                {active.document.relativePath}
              </span>
            </div>
          ) : null}
          */}

          {pendingChangeSetId && agentDiff ? (
            <div className="agent-review-banner">
              <span>{t('agentReviewBanner')}</span>
              <button
                type="button"
                className="agent-review-keep"
                onClick={() => void keepChangeSet(pendingChangeSetId)}
              >
                {t('keepFile')}
              </button>
            </div>
          ) : null}

          <div
            className={clsx(
              'min-h-0 flex-1 bg-panel',
              active.mode === 'word' || active.mode === 'excel'
                ? // || active.mode === 'powerpoint' // PowerPoint — temporarily disabled
                  'overflow-hidden'
                : 'scrollbar-thin overflow-auto'
            )}
          >
            <ErrorBoundary
              fallbackTitle="Could not open this file."
              key={`${active.path}:${active.mode}`}
            >
              {active.document.kind === 'markdown' ? (
                <div className={active.mode === 'source' ? 'h-full' : 'note'}>
                  <MarkdownEditor
                    value={active.draft}
                    mode={
                      active.mode === 'source' || active.mode === 'preview'
                        ? active.mode
                        : 'rich'
                    }
                    onChange={(value) => setDraft(active.path, value)}
                    agentDiff={agentDiff}
                  />
                </div>
              ) : null}
              {active.document.kind === 'docx' && active.mode === 'word' ? (
                <DocxWordEditor path={active.path} name={active.document.name} />
              ) : null}
              {active.document.kind === 'docx' && active.mode !== 'word' ? (
                <DocxEditor
                  value={active.draft}
                  onChange={(value) => setDraft(active.path, value)}
                />
              ) : null}
              {(active.document.kind === 'csv' || active.document.kind === 'xlsx') &&
              active.mode === 'excel' ? (
                <SpreadsheetExcelEditor
                  path={active.path}
                  name={active.document.name}
                  format={active.document.kind === 'csv' ? 'csv' : 'xlsx'}
                />
              ) : null}
              {(active.document.kind === 'csv' || active.document.kind === 'xlsx') &&
              active.mode !== 'excel' ? (
                <CsvEditor
                  value={active.draft}
                  onChange={(value) => setDraft(active.path, value)}
                />
              ) : null}
              {/* PowerPoint editor — temporarily disabled; see docs/powerpoint.md
              {active.document.kind === 'pptx' ? (
                <PptxPowerPointEditor
                  path={active.path}
                  name={active.document.name}
                  canEdit={active.mode === 'powerpoint'}
                />
              ) : null}
              */}
              {active.document.kind === 'pptx' ? (
                <div className="p-8 text-ui text-fg-secondary">
                  PowerPoint editing is temporarily disabled. The implementation is parked in the
                  codebase — see <code className="text-fg-primary">docs/powerpoint.md</code>.
                </div>
              ) : null}
              {active.document.kind === 'text' ? (
                agentDiff ? (
                  <div className="h-full">
                    <MarkdownEditor
                      value={active.draft}
                      mode="source"
                      onChange={(value) => setDraft(active.path, value)}
                      agentDiff={agentDiff}
                    />
                  </div>
                ) : (
                  <textarea
                    className={clsx(
                      'text-editor-bidi h-full w-full resize-none bg-transparent p-6 text-ui outline-none',
                      directionClass(textDirection)
                    )}
                    dir="auto"
                    lang={textDirection === 'rtl' ? 'fa' : undefined}
                    spellCheck
                    value={active.draft}
                    onChange={(e) => setDraft(active.path, e.target.value)}
                  />
                )
              ) : null}
              {active.document.kind === 'image' ? (
                <ImageViewer path={active.document.path} name={active.document.name} />
              ) : null}
              {active.document.kind === 'pdf' ? (
                <PdfViewer path={active.document.path} name={active.document.name} />
              ) : null}
              {active.document.kind === 'unknown' ? (
                <div className="p-8 text-ui text-fg-secondary">
                  This file type cannot be edited here.
                </div>
              ) : null}
            </ErrorBoundary>
          </div>
        </>
      ) : null}

      {!showSettings && !showRules && !showRuleEditor && !active ? (
        <div className="flex min-h-0 flex-1 items-center justify-center bg-panel">
          <p className="empty-state max-w-xs">Select a file from the explorer to begin editing.</p>
        </div>
      ) : null}
    </div>
  )
}