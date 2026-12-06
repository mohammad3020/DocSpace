import { create } from 'zustand'
import type {
  AiProviderId,
  ChatStreamEvent,
  ChatStreamPhase,
  ChangeSet,
  ChatMode,
  Conversation,
  ExplorerMode,
  FileChange,
  FileSearchResult,
  FsEntry,
  GraphData,
  OpenDocument,
  ProjectInfo,
  ProjectRule,
  ProviderConfig,
  RecentProject,
  ThemePreference
} from '@shared/types'
import { isProviderConfigured } from '@shared/types'
import { applyTheme } from '../lib/theme'
import { humanizeError } from '../lib/errors'
import {
  computeAgentLineDiff,
  type AgentLineDiff
} from '../features/ai/agent-line-diff'

/** How many chat tabs can stay open in the assistant strip. */
export const MAX_OPEN_CHAT_TABS = 8

function withOpenChatTab(openIds: string[], id: string): string[] {
  if (openIds[0] === id) return openIds
  const without = openIds.filter((item) => item !== id)
  const next = [id, ...without]
  return next.slice(0, MAX_OPEN_CHAT_TABS)
}

function joinProjectPath(projectPath: string, relativePath: string): string {
  const rel = relativePath.replace(/^[/\\]+/, '')
  const sep = projectPath.includes('\\') ? '\\' : '/'
  return `${projectPath.replace(/[/\\]+$/, '')}${sep}${rel.split(/[/\\]/).join(sep)}`
}

function absoluteChangePath(projectPath: string, change: FileChange): string {
  const rel =
    change.operation === 'rename' || change.operation === 'move'
      ? change.toPath || change.path
      : change.path
  return joinProjectPath(projectPath, rel)
}

/** Pending agent review markers for a file still awaiting Keep. */
export function pendingAgentDiffForPath(
  changeSets: ChangeSet[],
  projectPath: string | undefined,
  absolutePath: string
): AgentLineDiff | null {
  if (!projectPath) return null
  for (const cs of changeSets) {
    if (cs.status !== 'proposed') continue
    for (const change of cs.changes) {
      if (absoluteChangePath(projectPath, change) !== absolutePath) continue
      if (change.operation === 'mkdir') continue
      if (change.operation === 'delete') {
        return { addedLines: [], deletedHunks: [{ beforeLine: 1, lines: (change.before ?? '').split('\n') }] }
      }
      return computeAgentLineDiff(change.before ?? '', change.after ?? '')
    }
  }
  return null
}

export function pendingChangeSets(changeSets: ChangeSet[]): ChangeSet[] {
  return changeSets.filter((c) => c.status === 'proposed')
}

interface EditorTab {
  path: string
  document: OpenDocument
  mode: 'rich' | 'source' | 'preview' | 'word' | 'excel' | 'powerpoint'
  dirty: boolean
  draft: string
}

export type SettingsSection = 'general' | 'providers' | 'rules'
export type RuleScope = 'global' | 'project'

export interface RuleEditorTab {
  scope: RuleScope
  ruleId: string
}

function sameRuleTab(a: RuleEditorTab, b: RuleEditorTab): boolean {
  return a.scope === b.scope && a.ruleId === b.ruleId
}

const autosaveTimers = new Map<string, number>()
let saveChain: Promise<void> = Promise.resolve()

async function saveTabPath(path: string): Promise<void> {
  const run = async (): Promise<void> => {
    const tab = useAppStore.getState().tabs.find((t) => t.path === path)
    if (!tab || !tab.dirty) return
    try {
      if (tab.document.kind === 'docx' && tab.mode === 'word') {
        const { saveDocxWordIfRegistered } = await import(
          '../features/editor/docx-word-save'
        )
        const saved = await saveDocxWordIfRegistered(path)
        if (saved) {
          useAppStore.setState((s) => ({
            tabs: s.tabs.map((t) => (t.path === path ? { ...t, dirty: false } : t))
          }))
        }
        return
      }

      if (
        (tab.document.kind === 'xlsx' || tab.document.kind === 'csv') &&
        tab.mode === 'excel'
      ) {
        const { saveXlsxExcelIfRegistered } = await import(
          '../features/editor/xlsx-excel-save'
        )
        const saved = await saveXlsxExcelIfRegistered(path)
        if (saved) {
          useAppStore.setState((s) => ({
            tabs: s.tabs.map((t) => (t.path === path ? { ...t, dirty: false } : t))
          }))
        }
        return
      }

      // PowerPoint — temporarily disabled; see docs/powerpoint.md
      // if (tab.document.kind === 'pptx' && tab.mode === 'powerpoint') {
      //   const { savePptxPowerPointIfRegistered } = await import(
      //     '../features/editor/pptx-powerpoint-save'
      //   )
      //   const saved = await savePptxPowerPointIfRegistered(path)
      //   if (saved) {
      //     useAppStore.setState((s) => ({
      //       tabs: s.tabs.map((t) => (t.path === path ? { ...t, dirty: false } : t))
      //     }))
      //   }
      //   return
      // }

      await window.docspace.writeFile(path, tab.draft)
      const document = await window.docspace.readFile(path)
      // DOCX/XLSX round-trips can differ from the live draft; keep the editor buffer.
      const keepDraft = tab.document.kind === 'docx' || tab.document.kind === 'xlsx'
      useAppStore.setState((s) => ({
        tabs: s.tabs.map((t) =>
          t.path === path
            ? {
                ...t,
                document: keepDraft ? { ...document, content: t.draft } : document,
                draft: keepDraft ? t.draft : document.content,
                dirty: false
              }
            : t
        )
      }))
    } catch (error) {
      console.error('Autosave failed', path, error)
    }
  }
  saveChain = saveChain.then(run, run)
  await saveChain
}

function scheduleAutosave(path: string): void {
  const existing = autosaveTimers.get(path)
  if (existing) window.clearTimeout(existing)
  const timer = window.setTimeout(() => {
    autosaveTimers.delete(path)
    void saveTabPath(path)
  }, 800)
  autosaveTimers.set(path, timer)
}

interface AppState {
  theme: ThemePreference
  project: ProjectInfo | null
  recent: RecentProject[]
  tree: FsEntry[]
  selectedPaths: string[]
  /** Request to insert a path mention into the prompt editor at the caret. */
  composerAttach: { path: string; nonce: number } | null
  /** Request to remove a path mention from the prompt editor. */
  composerDetach: { path: string; nonce: number } | null
  /** Last clicked explorer item — used as create target. */
  explorerAnchor: { path: string; isDirectory: boolean } | null
  tabs: EditorTab[]
  activePath: string | null
  providers: ProviderConfig[]
  conversations: Conversation[]
  /** Open chat tabs in the assistant (subset of history). */
  openChatTabIds: string[]
  activeConversationId: string | null
  chatHistoryOpen: boolean
  chatMode: ChatMode
  selectedProviderId: AiProviderId | null
  selectedModel: string | null
  /** Project-scoped rules for the open folder. */
  rules: ProjectRule[]
  /** App-wide rules applied to every opened folder. */
  globalRules: ProjectRule[]
  changeSets: ChangeSet[]
  graph: GraphData
  /** Settings tab exists in the editor tab strip. */
  settingsOpen: boolean
  /** Settings tab is the focused center view. */
  settingsFocused: boolean
  settingsSection: SettingsSection
  /** Rules list tab exists in the editor tab strip. */
  rulesOpen: boolean
  rulesFocused: boolean
  /** Open rule editor tabs (each rule edits in its own tab). */
  ruleEditorTabs: RuleEditorTab[]
  ruleEditorFocus: RuleEditorTab | null
  graphOpen: boolean
  assistantOpen: boolean
  chatBusy: boolean
  chatRequestId: string | null
  chatStreamPhase: ChatStreamPhase | null
  chatStreamLabel: string | null
  chatStreamError: string | null
  explorerMode: ExplorerMode
  searchQuery: string
  searchResults: FileSearchResult[]
  notice: { title: string; message: string } | null
  bootstrap: () => Promise<void>
  setTheme: (theme: ThemePreference) => Promise<void>
  refreshProject: () => Promise<void>
  openProjectPath: (path: string) => Promise<void>
  closeCurrentProject: () => Promise<void>
  createProject: (name: string, path: string, templateId?: string) => Promise<void>
  openFile: (path: string) => Promise<void>
  closeTab: (path: string) => void
  setActivePath: (path: string) => void
  setDraft: (path: string, draft: string) => void
  setMode: (path: string, mode: EditorTab['mode']) => Promise<void>
  setTabDirty: (path: string, dirty: boolean) => void
  saveActive: () => Promise<void>
  saveAllDirty: () => Promise<void>
  refreshTree: () => Promise<void>
  /** Reload tree from disk and close tabs for paths that no longer exist. */
  syncTreeFromDisk: () => Promise<void>
  toggleSelected: (path: string) => void
  setExplorerAnchor: (path: string, isDirectory: boolean) => void
  getCreateTargetDir: () => string | null
  /** Attach a file/folder mention to the Assistant composer (inline at caret). */
  addToChat: (path: string) => void
  removeFromChat: (path: string) => void
  /** Sync mention paths currently present in the prompt editor. */
  setComposerMentions: (paths: string[]) => void
  clearComposerAttach: () => void
  clearComposerDetach: () => void
  setChatMode: (mode: ChatMode) => void
  setChatModel: (providerId: AiProviderId, model: string) => void
  refreshAi: () => Promise<void>
  sendChat: (message: string, attachedPaths?: string[]) => Promise<void>
  stopChat: () => Promise<void>
  handleChatStreamEvent: (event: ChatStreamEvent) => void
  newConversation: () => void
  setConversation: (id: string) => void
  openChatTab: (id: string) => void
  closeChatTab: (id: string) => void
  setChatHistoryOpen: (open: boolean) => void
  deleteConversation: (id: string) => Promise<void>
  /** Cursor-style Keep — finalize pending agent edits. */
  applyChangeSet: (id: string) => Promise<void>
  keepChangeSet: (id: string) => Promise<void>
  rejectChangeSet: (id: string) => Promise<void>
  /** Keep all pending change sets (review bar Keep all). */
  keepAllPendingChangeSets: (ids: string[]) => Promise<void>
  /** Undo all pending change sets (review bar Undo all). Newest first. */
  rejectAllPendingChangeSets: (ids: string[]) => Promise<void>
  /** After agent writes files, reload open tabs and open changed paths. */
  syncAfterAgentChangeSet: (changeSet: ChangeSet) => Promise<void>
  saveRule: (rule: ProjectRule) => Promise<void>
  deleteRule: (id: string) => Promise<void>
  saveGlobalRule: (rule: ProjectRule) => Promise<void>
  deleteGlobalRule: (id: string) => Promise<void>
  openRuleEditor: (scope: RuleScope, ruleId: string) => void
  closeRuleEditor: (scope: RuleScope, ruleId: string) => void
  focusRuleEditor: (scope: RuleScope, ruleId: string) => void
  createAndOpenRule: (scope: RuleScope) => Promise<void>
  rebuildGraph: () => Promise<void>
  setSettingsOpen: (open: boolean, section?: SettingsSection) => void
  focusSettingsTab: () => void
  setSettingsSection: (section: SettingsSection) => void
  setRulesOpen: (open: boolean) => void
  focusRulesTab: () => void
  setGraphOpen: (open: boolean) => void
  setAssistantOpen: (open: boolean) => void
  setExplorerMode: (mode: ExplorerMode) => void
  setNotice: (notice: { title: string; message: string } | null) => void
  search: (query: string) => Promise<void>
  createFile: (name: string, content?: string) => Promise<string | null>
  createFolder: (name: string) => Promise<string | null>
  renameEntry: (path: string, newName: string) => Promise<string | null>
  deleteEntry: (path: string) => Promise<boolean>
  duplicateEntry: (path: string) => Promise<string | null>
  revealEntry: (path: string) => Promise<void>
  moveEntry: (fromPath: string, toDir: string) => Promise<string | null>
}

function remapMovedPath(path: string, fromPath: string, nextPath: string): string {
  if (path === fromPath) return nextPath
  if (path.startsWith(fromPath + '/') || path.startsWith(fromPath + '\\')) {
    return nextPath + path.slice(fromPath.length)
  }
  return path
}

function showError(title: string, error: unknown, fallback: string): void {
  useAppStore.setState({
    notice: {
      title,
      message: humanizeError(error, fallback)
    }
  })
}

export const useAppStore = create<AppState>((set, get) => ({
  theme: 'system',
  project: null,
  recent: [],
  tree: [],
  selectedPaths: [],
  composerAttach: null,
  composerDetach: null,
  explorerAnchor: null,
  tabs: [],
  activePath: null,
  providers: [],
  conversations: [],
  openChatTabIds: [],
  activeConversationId: null,
  chatHistoryOpen: false,
  chatMode: 'agent',
  selectedProviderId: null,
  selectedModel: null,
  rules: [],
  globalRules: [],
  changeSets: [],
  graph: { nodes: [], edges: [] },
  settingsOpen: false,
  settingsFocused: false,
  settingsSection: 'general',
  rulesOpen: false,
  rulesFocused: false,
  ruleEditorTabs: [],
  ruleEditorFocus: null,
  graphOpen: false,
  assistantOpen: true,
  chatBusy: false,
  chatRequestId: null,
  chatStreamPhase: null,
  chatStreamLabel: null,
  chatStreamError: null,
  explorerMode: 'files',
  searchQuery: '',
  searchResults: [],
  notice: null,

  bootstrap: async () => {
    const settings = await window.docspace.getSettings()
    applyTheme(settings.theme)
    const recent = await window.docspace.listRecentProjects()
    set({ theme: settings.theme, recent, project: null })
    await get().refreshAi()
    window.docspace.onChatStreamEvent((event) => get().handleChatStreamEvent(event))

    // File → New Window loads with ?welcome=1 so it stays on the home screen.
    const startOnWelcome = new URLSearchParams(window.location.search).get('welcome') === '1'
    // Restore only when user left a workspace open (Home clears lastProjectPath).
    if (startOnWelcome || !settings.lastProjectPath) return
    try {
      await get().openProjectPath(settings.lastProjectPath)
    } catch (error) {
      console.warn('Failed to restore last project', error)
      await window.docspace.setSettings({ lastProjectPath: null })
    }
  },

  setTheme: async (theme) => {
    await window.docspace.setTheme(theme)
    applyTheme(theme)
    set({ theme })
  },

  refreshProject: async () => {
    const project = await window.docspace.getCurrentProject()
    set({ project })
    if (project) {
      await get().refreshTree()
      await get().refreshAi()
      const graph = await window.docspace.getGraph()
      set({ graph })
    }
  },

  openProjectPath: async (path) => {
    const project = await window.docspace.openProject(path)
    const recent = await window.docspace.listRecentProjects()
    await window.docspace.setSettings({ lastProjectPath: project.path })
    set({
      project,
      recent,
      tabs: [],
      activePath: null,
      selectedPaths: [],
      explorerAnchor: null,
      activeConversationId: null,
      openChatTabIds: [],
      chatHistoryOpen: false,
      searchQuery: '',
      searchResults: [],
      explorerMode: 'files'
    })
    await get().refreshTree()
    await get().refreshAi()
    try {
      const graph = await window.docspace.rebuildGraph()
      set({ graph })
    } catch (error) {
      console.warn('Graph rebuild failed', error)
      set({ graph: { nodes: [], edges: [] } })
    }
  },

  closeCurrentProject: async () => {
    await get().saveAllDirty()
    await window.docspace.closeProject()
    await window.docspace.setSettings({ lastProjectPath: null })
    const recent = await window.docspace.listRecentProjects()
    set({
      project: null,
      recent,
      tree: [],
      tabs: [],
      activePath: null,
      selectedPaths: [],
      explorerAnchor: null,
      conversations: [],
      openChatTabIds: [],
      chatHistoryOpen: false,
      activeConversationId: null,
      rules: [],
      changeSets: [],
      graph: { nodes: [], edges: [] },
      searchQuery: '',
      searchResults: [],
      explorerMode: 'files',
      settingsOpen: false,
      settingsFocused: false,
      rulesOpen: false,
      rulesFocused: false,
      ruleEditorTabs: [],
      ruleEditorFocus: null,
      graphOpen: false,
      notice: null
    })
  },

  createProject: async (name, path, templateId) => {
    const project = await window.docspace.createProject({ name, path, templateId })
    await get().openProjectPath(project.path)
  },

  openFile: async (path) => {
    const existing = get().tabs.find((t) => t.path === path)
    if (existing) {
      set({
        activePath: path,
        settingsFocused: false,
        rulesFocused: false,
        ruleEditorFocus: null
      })
      return
    }
    try {
      const document = await window.docspace.readFile(path)
      const tab: EditorTab = {
        path,
        document,
        mode:
          document.kind === 'markdown'
            ? 'source'
            : document.kind === 'docx' || document.kind === 'xlsx' || document.kind === 'csv'
              ? 'rich'
              : // PowerPoint — temporarily disabled; see docs/powerpoint.md
                // document.kind === 'pptx'
                //   ? 'powerpoint'
                //   :
                document.kind === 'text'
                  ? 'source'
                  : 'preview',
        dirty: false,
        draft: document.content ?? ''
      }
      set((s) => ({
        tabs: [...s.tabs, tab],
        activePath: path,
        settingsFocused: false,
        rulesFocused: false,
        ruleEditorFocus: null
      }))
    } catch (error) {
      console.error('Failed to open file', path, error)
      showError('Could not open file', error, 'Could not open file.')
    }
  },

  closeTab: (path) => {
    set((s) => {
      const tabs = s.tabs.filter((t) => t.path !== path)
      const closingActive =
        s.activePath === path && !s.settingsFocused && !s.rulesFocused && !s.ruleEditorFocus
      const activePath = closingActive ? tabs[tabs.length - 1]?.path ?? null : s.activePath
      let settingsFocused = s.settingsFocused
      let rulesFocused = s.rulesFocused
      let ruleEditorFocus = s.ruleEditorFocus
      if (closingActive && !activePath) {
        if (s.ruleEditorTabs.length > 0) {
          ruleEditorFocus = s.ruleEditorTabs[s.ruleEditorTabs.length - 1] ?? null
        } else if (s.rulesOpen) rulesFocused = true
        else if (s.settingsOpen) settingsFocused = true
      }
      return { tabs, activePath, settingsFocused, rulesFocused, ruleEditorFocus }
    })
  },

  setActivePath: (path) =>
    set({
      activePath: path,
      settingsFocused: false,
      rulesFocused: false,
      ruleEditorFocus: null
    }),

  setDraft: (path, draft) => {
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.path === path ? { ...t, draft, dirty: draft !== t.document.content } : t
      )
    }))
    scheduleAutosave(path)
  },

  setMode: async (path, mode) => {
    const tab = get().tabs.find((t) => t.path === path)
    if (!tab || tab.mode === mode) return

    if (tab.dirty) {
      await saveTabPath(path)
    }

    // Leaving Word/Excel package mode → reload Simple draft from disk.
    if (
      mode === 'rich' &&
      (tab.document.kind === 'docx' ||
        tab.document.kind === 'xlsx' ||
        tab.document.kind === 'csv')
    ) {
      try {
        const document = await window.docspace.readFile(path)
        set((s) => ({
          tabs: s.tabs.map((t) =>
            t.path === path
              ? { ...t, mode, document, draft: document.content, dirty: false }
              : t
          )
        }))
        return
      } catch (error) {
        console.error('Failed to reload file for Simple mode', error)
        showError('Could not switch mode', error, 'Could not switch editor mode.')
        return
      }
    }

    set((s) => ({
      tabs: s.tabs.map((t) => (t.path === path ? { ...t, mode } : t))
    }))
  },

  setTabDirty: (path, dirty) =>
    set((s) => {
      const tab = s.tabs.find((t) => t.path === path)
      if (!tab || tab.dirty === dirty) return s
      return {
        tabs: s.tabs.map((t) => (t.path === path ? { ...t, dirty } : t))
      }
    }),

  saveActive: async () => {
    const { activePath } = get()
    if (!activePath) return
    await saveTabPath(activePath)
  },

  saveAllDirty: async () => {
    const dirtyPaths = get()
      .tabs.filter((t) => t.dirty)
      .map((t) => t.path)
    for (const path of dirtyPaths) {
      await saveTabPath(path)
    }
  },

  refreshTree: async () => {
    const tree = await window.docspace.listTree()
    set({ tree })
  },

  syncTreeFromDisk: async () => {
    if (!get().project) return
    const tree = await window.docspace.listTree()
    const alive = new Set<string>()
    const walk = (nodes: FsEntry[]): void => {
      for (const node of nodes) {
        alive.add(node.path)
        if (node.children?.length) walk(node.children)
      }
    }
    walk(tree)

    set((s) => {
      const tabs = s.tabs.filter((t) => alive.has(t.path))
      const activeLost = !!s.activePath && !alive.has(s.activePath)
      const selectedPaths = s.selectedPaths.filter((p) => alive.has(p))
      const explorerAnchor =
        s.explorerAnchor && alive.has(s.explorerAnchor.path) ? s.explorerAnchor : null
      return {
        tree,
        tabs,
        activePath: activeLost ? tabs[tabs.length - 1]?.path ?? null : s.activePath,
        selectedPaths,
        explorerAnchor
      }
    })
  },

  toggleSelected: (path) =>
    set((s) => ({
      selectedPaths: s.selectedPaths.includes(path)
        ? s.selectedPaths.filter((p) => p !== path)
        : [...s.selectedPaths, path]
    })),

  setExplorerAnchor: (path, isDirectory) => set({ explorerAnchor: { path, isDirectory } }),

  getCreateTargetDir: () => {
    const project = get().project
    if (!project) return null

    const parentOf = (path: string): string | null => {
      const parent = path.replace(/[/\\][^/\\]+$/, '')
      if (parent && (parent === project.path || parent.startsWith(project.path + '/') || parent.startsWith(project.path + '\\'))) {
        return parent
      }
      return null
    }

    const findInTree = (nodes: FsEntry[], path: string): FsEntry | null => {
      for (const node of nodes) {
        if (node.path === path) return node
        if (node.children) {
          const hit = findInTree(node.children, path)
          if (hit) return hit
        }
      }
      return null
    }

    const resolvePath = (path: string, isDirectory?: boolean): string | null => {
      if (isDirectory === true) return path
      if (isDirectory === false) return parentOf(path)
      const found = findInTree(get().tree, path)
      if (found?.isDirectory) return found.path
      return parentOf(path)
    }

    const anchor = get().explorerAnchor
    if (anchor?.path) {
      const dir = resolvePath(anchor.path, anchor.isDirectory)
      if (dir) return dir
    }

    const active = get().activePath
    if (active) {
      const dir = parentOf(active)
      if (dir) return dir
    }

    return project.path
  },

  addToChat: (path) =>
    set((s) => ({
      composerAttach: { path, nonce: (s.composerAttach?.nonce ?? 0) + 1 },
      selectedPaths: s.selectedPaths.includes(path) ? s.selectedPaths : [...s.selectedPaths, path]
    })),

  removeFromChat: (path) =>
    set((s) => ({
      composerDetach: { path, nonce: (s.composerDetach?.nonce ?? 0) + 1 },
      selectedPaths: s.selectedPaths.filter((p) => p !== path)
    })),

  setComposerMentions: (paths) => set({ selectedPaths: [...new Set(paths)] }),

  clearComposerAttach: () => set({ composerAttach: null }),

  clearComposerDetach: () => set({ composerDetach: null }),

  setChatMode: (mode) => set({ chatMode: mode }),

  setChatModel: (providerId, model) => set({ selectedProviderId: providerId, selectedModel: model }),

  refreshAi: async () => {
    const providers = await window.docspace.listProviders()
    const state = get()
    const usable = providers.filter(
      (p) =>
        p.enabled &&
        isProviderConfigured(p) &&
        p.status !== 'unavailable' &&
        p.id !== 'cursor'
    )
    let selectedProviderId = state.selectedProviderId
    let selectedModel = state.selectedModel
    const current =
      usable.find((p) => p.id === selectedProviderId) ??
      usable.find((p) => p.status === 'ready') ??
      usable[0]
    if (current) {
      selectedProviderId = current.id
      const models =
        current.enabledModels.length > 0 ? current.enabledModels : current.availableModels
      if (!selectedModel || !models.includes(selectedModel)) {
        selectedModel =
          current.defaultModel && models.includes(current.defaultModel)
            ? current.defaultModel
            : models[0] ?? null
      }
    } else {
      selectedProviderId = null
      selectedModel = null
    }

    const globalRules = await window.docspace.listGlobalRules()

    if (!state.project) {
      set({ providers, selectedProviderId, selectedModel, globalRules, rules: [] })
      return
    }

    const [conversations, rules, changeSets] = await Promise.all([
      window.docspace.listConversations(),
      window.docspace.listRules(),
      window.docspace.listChangeSets()
    ])
    const validIds = new Set(conversations.map((c) => c.id))
    const openChatTabIds = state.openChatTabIds.filter((id) => validIds.has(id))
    let activeConversationId = state.activeConversationId
    if (activeConversationId && !validIds.has(activeConversationId)) {
      activeConversationId = openChatTabIds[0] ?? null
    }
    if (!activeConversationId && openChatTabIds[0]) {
      activeConversationId = openChatTabIds[0]
    }
    set({
      providers,
      conversations,
      openChatTabIds,
      rules,
      globalRules,
      changeSets,
      selectedProviderId,
      selectedModel,
      activeConversationId
    })
  },

  handleChatStreamEvent: (event) => {
    const current = get()
    // Accept events before requestId is assigned (race with start resolve),
    // then lock to the active request.
    if (
      current.chatRequestId &&
      event.requestId !== current.chatRequestId &&
      event.type !== 'started'
    ) {
      return
    }

    const upsertConversation = (conversation: Conversation): Conversation[] => {
      const list = get().conversations
      const exists = list.some((c) => c.id === conversation.id)
      if (exists) return list.map((c) => (c.id === conversation.id ? conversation : c))
      return [conversation, ...list]
    }

    const patchMessage = (
      conversationId: string,
      message: NonNullable<ChatStreamEvent['message']>
    ): Conversation[] => {
      return get().conversations.map((c) => {
        if (c.id !== conversationId) return c
        const idx = c.messages.findIndex((m) => m.id === message.id)
        if (idx < 0) {
          return { ...c, messages: [...c.messages, message], updatedAt: new Date().toISOString() }
        }
        const messages = c.messages.slice()
        messages[idx] = { ...messages[idx], ...message }
        return { ...c, messages, updatedAt: new Date().toISOString() }
      })
    }

    const appendDelta = (conversationId: string, delta: string): Conversation[] => {
      return get().conversations.map((c) => {
        if (c.id !== conversationId) return c
        const messages = c.messages.slice()
        for (let i = messages.length - 1; i >= 0; i -= 1) {
          if (messages[i].role === 'assistant') {
            messages[i] = { ...messages[i], content: messages[i].content + delta }
            break
          }
        }
        return { ...c, messages, updatedAt: new Date().toISOString() }
      })
    }

    switch (event.type) {
      case 'started':
        set({
          conversations: event.conversation
            ? upsertConversation(event.conversation)
            : get().conversations,
          openChatTabIds: withOpenChatTab(get().openChatTabIds, event.conversationId),
          activeConversationId: event.conversationId,
          chatRequestId: event.requestId,
          chatBusy: true,
          chatHistoryOpen: false,
          chatStreamPhase: event.phase ?? 'started',
          chatStreamLabel: event.statusLabel ?? 'Starting…',
          chatStreamError: null
        })
        break
      case 'status':
        set({
          chatStreamPhase: event.phase ?? get().chatStreamPhase,
          chatStreamLabel: event.statusLabel ?? get().chatStreamLabel
        })
        break
      case 'user_message':
      case 'assistant_start':
        if (event.message) {
          set({
            conversations: patchMessage(event.conversationId, event.message),
            activeConversationId: event.conversationId,
            chatStreamPhase: event.phase ?? get().chatStreamPhase,
            chatStreamLabel: event.statusLabel ?? get().chatStreamLabel
          })
        }
        break
      case 'delta':
        if (event.delta) {
          set({
            conversations: appendDelta(event.conversationId, event.delta),
            chatStreamPhase: 'streaming',
            chatStreamLabel: null
          })
        }
        break
      case 'done': {
        const nextConversations = event.conversation
          ? upsertConversation(event.conversation)
          : event.message
            ? patchMessage(event.conversationId, event.message)
            : get().conversations
        const nextChangeSets = event.changeSet
          ? [event.changeSet, ...get().changeSets.filter((c) => c.id !== event.changeSet!.id)]
          : get().changeSets
        set({
          conversations: nextConversations,
          changeSets: nextChangeSets,
          activeConversationId: event.conversationId,
          chatBusy: false,
          chatRequestId: null,
          chatStreamPhase: event.phase ?? 'done',
          chatStreamLabel: null,
          chatStreamError: null
        })
        void get().refreshAi()
        if (event.changeSet) {
          void get().syncAfterAgentChangeSet(event.changeSet)
        }
        break
      }
      case 'error':
        set({
          conversations: event.conversation
            ? upsertConversation(event.conversation)
            : event.message
              ? patchMessage(event.conversationId, event.message)
              : get().conversations,
          chatBusy: false,
          chatRequestId: null,
          chatStreamPhase: 'error',
          chatStreamLabel: null,
          chatStreamError: event.error ?? 'Chat failed'
        })
        break
      default:
        break
    }
  },

  sendChat: async (message, attachedPaths) => {
    const state = get()
    const paths = attachedPaths ?? state.selectedPaths
    if (!state.project || (!message.trim() && paths.length === 0)) return
    if (state.chatBusy) return
    const provider =
      state.providers.find((p) => p.id === state.selectedProviderId) ??
      state.providers.find(
        (p) => p.status === 'ready' && p.enabled && isProviderConfigured(p)
      ) ??
      state.providers.find((p) => isProviderConfigured(p) && p.id !== 'cursor')
    if (!provider || provider.status === 'unavailable' || !isProviderConfigured(provider)) {
      throw new Error('Configure an AI provider in Settings')
    }
    const models =
      provider.enabledModels.length > 0 ? provider.enabledModels : provider.availableModels
    const model =
      (state.selectedModel && models.includes(state.selectedModel) ? state.selectedModel : null) ??
      (provider.defaultModel && models.includes(provider.defaultModel)
        ? provider.defaultModel
        : null) ??
      models[0]
    if (!model) throw new Error('No model selected')

    set({
      chatBusy: true,
      chatRequestId: null,
      chatStreamPhase: 'started',
      chatStreamLabel: 'Sending…',
      chatStreamError: null,
      selectedProviderId: provider.id,
      selectedModel: model,
      selectedPaths: []
    })

    try {
      const started = await window.docspace.startChatStream({
        conversationId: state.activeConversationId ?? undefined,
        projectPath: state.project.path,
        providerId: provider.id,
        model,
        message: message.trim() || 'Please look at the attached files.',
        mode: state.chatMode,
        scope: 'entire-project',
        currentDocumentPath: state.activePath ?? undefined,
        selectedPaths: paths
      })
      set({
        chatRequestId: started.requestId,
        activeConversationId: started.conversationId,
        openChatTabIds: withOpenChatTab(get().openChatTabIds, started.conversationId)
      })
    } catch (error) {
      set({
        chatBusy: false,
        chatRequestId: null,
        chatStreamPhase: 'error',
        chatStreamLabel: null,
        chatStreamError: error instanceof Error ? error.message : 'Chat failed'
      })
      throw error
    }
  },

  stopChat: async () => {
    const requestId = get().chatRequestId
    if (!requestId) return
    set({ chatStreamLabel: 'Stopping…', chatStreamPhase: 'stopped' })
    await window.docspace.abortChatStream(requestId)
  },

  newConversation: () =>
    set((s) => {
      const provider =
        s.providers.find((p) => p.id === s.selectedProviderId) ??
        s.providers.find(
          (p) => p.enabled && isProviderConfigured(p) && p.id !== 'cursor'
        )
      const models = provider
        ? provider.enabledModels.length > 0
          ? provider.enabledModels
          : provider.availableModels
        : []
      const defaultModel =
        (provider?.defaultModel && models.includes(provider.defaultModel)
          ? provider.defaultModel
          : null) ?? models[0] ?? s.selectedModel
      return {
        activeConversationId: null,
        chatHistoryOpen: false,
        chatStreamError: null,
        chatStreamLabel: null,
        chatStreamPhase: null,
        selectedProviderId: provider?.id ?? s.selectedProviderId,
        selectedModel: defaultModel
      }
    }),

  setConversation: (id) =>
    set((s) => ({
      activeConversationId: id,
      openChatTabIds: withOpenChatTab(s.openChatTabIds, id),
      chatHistoryOpen: false
    })),

  openChatTab: (id) =>
    set((s) => ({
      activeConversationId: id,
      openChatTabIds: withOpenChatTab(s.openChatTabIds, id),
      chatHistoryOpen: false
    })),

  closeChatTab: (id) => {
    // Closing the chat tab finalizes any pending agent edits for that conversation (Cursor Keep).
    void (async () => {
      try {
        const kept = await window.docspace.keepChangeSetsForConversation(id)
        if (kept.length > 0) {
          set((s) => ({
            changeSets: s.changeSets.map((cs) => kept.find((k) => k.id === cs.id) ?? cs)
          }))
        }
      } catch (error) {
        console.error('Failed to finalize agent changes on chat close', error)
      }
    })()
    set((s) => {
      const openChatTabIds = s.openChatTabIds.filter((item) => item !== id)
      let activeConversationId = s.activeConversationId
      if (activeConversationId === id) {
        const idx = s.openChatTabIds.indexOf(id)
        activeConversationId =
          openChatTabIds[Math.max(0, idx - 1)] ?? openChatTabIds[0] ?? null
      }
      return { openChatTabIds, activeConversationId }
    })
  },

  setChatHistoryOpen: (open) => set({ chatHistoryOpen: open }),

  deleteConversation: async (id) => {
    // Deleting history finalizes pending agent edits the same way closing the tab does.
    try {
      const kept = await window.docspace.keepChangeSetsForConversation(id)
      if (kept.length > 0) {
        set((s) => ({
          changeSets: s.changeSets.map((cs) => kept.find((k) => k.id === cs.id) ?? cs)
        }))
      }
    } catch (error) {
      console.error('Failed to finalize agent changes on conversation delete', error)
    }
    await window.docspace.deleteConversation(id)
    set((s) => {
      const conversations = s.conversations.filter((c) => c.id !== id)
      const openChatTabIds = s.openChatTabIds.filter((item) => item !== id)
      const activeConversationId =
        s.activeConversationId === id
          ? openChatTabIds[0] ?? null
          : s.activeConversationId
      return { conversations, openChatTabIds, activeConversationId }
    })
  },

  syncAfterAgentChangeSet: async (changeSet) => {
    const project = get().project
    if (!project) return
    await get().refreshTree()
    const filePaths = changeSet.changes
      .filter((c) => c.operation !== 'delete' && c.operation !== 'mkdir')
      .map((c) => absoluteChangePath(project.path, c))
    for (const path of filePaths) {
      const existing = get().tabs.find((t) => t.path === path)
      if (existing) {
        try {
          const document = await window.docspace.readFile(path)
          set((s) => ({
            tabs: s.tabs.map((t) =>
              t.path === path
                ? { ...t, document, draft: document.content ?? '', dirty: false }
                : t
            )
          }))
        } catch {
          // File may have been removed mid-sync.
        }
      }
    }
    // Open the first edited file so Cursor-style line highlights are visible.
    if (filePaths[0]) {
      await get().openFile(filePaths[0])
    }
    await get().rebuildGraph()
  },

  applyChangeSet: async (id) => {
    await get().keepChangeSet(id)
  },

  keepChangeSet: async (id) => {
    const updated = await window.docspace.applyChangeSet(id)
    set((s) => ({
      changeSets: s.changeSets.map((cs) => (cs.id === updated.id ? updated : cs))
    }))
    await get().refreshAi()
  },

  keepAllPendingChangeSets: async (ids) => {
    const unique = [...new Set(ids)]
    if (unique.length === 0) return
    const updatedList: ChangeSet[] = []
    for (const id of unique) {
      const current = get().changeSets.find((c) => c.id === id)
      if (!current || current.status !== 'proposed') continue
      updatedList.push(await window.docspace.applyChangeSet(id))
    }
    if (updatedList.length === 0) return
    const byId = new Map(updatedList.map((cs) => [cs.id, cs]))
    set((s) => ({
      changeSets: s.changeSets.map((cs) => byId.get(cs.id) ?? cs)
    }))
    await get().refreshAi()
  },

  rejectChangeSet: async (id) => {
    const before = get().changeSets.find((c) => c.id === id)
    const updated = await window.docspace.rejectChangeSet(id)
    set((s) => ({
      changeSets: s.changeSets.map((cs) => (cs.id === updated.id ? updated : cs))
    }))
    await get().refreshAi()
    await get().refreshTree()
    const project = get().project
    if (project && before) {
      for (const change of before.changes) {
        const path = absoluteChangePath(project.path, change)
        if (change.operation === 'create' || change.operation === 'mkdir') {
          get().closeTab(path)
          continue
        }
        const open = get().tabs.find((t) => t.path === path)
        if (!open) continue
        try {
          const document = await window.docspace.readFile(path)
          set((s) => ({
            tabs: s.tabs.map((t) =>
              t.path === path
                ? { ...t, document, draft: document.content ?? '', dirty: false }
                : t
            )
          }))
        } catch {
          get().closeTab(path)
        }
      }
    }
    await get().rebuildGraph()
  },

  rejectAllPendingChangeSets: async (ids) => {
    const unique = [...new Set(ids)]
    if (unique.length === 0) return
    const pending = get()
      .changeSets.filter((c) => unique.includes(c.id) && c.status === 'proposed')
      // Newest first so stacked edits on the same file unwind correctly.
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    if (pending.length === 0) return

    const updatedList: ChangeSet[] = []
    for (const cs of pending) {
      updatedList.push(await window.docspace.rejectChangeSet(cs.id))
    }
    const byId = new Map(updatedList.map((cs) => [cs.id, cs]))
    set((s) => ({
      changeSets: s.changeSets.map((cs) => byId.get(cs.id) ?? cs)
    }))

    await get().refreshAi()
    await get().refreshTree()

    const project = get().project
    if (project) {
      const seen = new Set<string>()
      for (const cs of pending) {
        for (const change of cs.changes) {
          const path = absoluteChangePath(project.path, change)
          if (seen.has(path)) continue
          seen.add(path)
          if (change.operation === 'create' || change.operation === 'mkdir') {
            get().closeTab(path)
            continue
          }
          const open = get().tabs.find((t) => t.path === path)
          if (!open) continue
          try {
            const document = await window.docspace.readFile(path)
            set((s) => ({
              tabs: s.tabs.map((t) =>
                t.path === path
                  ? { ...t, document, draft: document.content ?? '', dirty: false }
                  : t
              )
            }))
          } catch {
            get().closeTab(path)
          }
        }
      }
    }
    await get().rebuildGraph()
  },

  saveRule: async (rule) => {
    const saved = await window.docspace.saveRule(rule)
    set((s) => {
      const exists = s.rules.some((r) => r.id === saved.id)
      const rules = exists
        ? s.rules.map((r) => (r.id === saved.id ? saved : r))
        : [...s.rules, saved].sort((a, b) => a.priority - b.priority)
      return { rules }
    })
  },

  deleteRule: async (id) => {
    await window.docspace.deleteRule(id)
    set((s) => {
      const ruleEditorTabs = s.ruleEditorTabs.filter(
        (tab) => !(tab.scope === 'project' && tab.ruleId === id)
      )
      const focusGone =
        s.ruleEditorFocus?.scope === 'project' && s.ruleEditorFocus.ruleId === id
      return {
        rules: s.rules.filter((r) => r.id !== id),
        ruleEditorTabs,
        ruleEditorFocus: focusGone ? null : s.ruleEditorFocus,
        rulesFocused: focusGone ? s.rulesOpen : s.rulesFocused
      }
    })
  },

  saveGlobalRule: async (rule) => {
    const saved = await window.docspace.saveGlobalRule(rule)
    set((s) => {
      const exists = s.globalRules.some((r) => r.id === saved.id)
      const globalRules = exists
        ? s.globalRules.map((r) => (r.id === saved.id ? saved : r))
        : [...s.globalRules, saved].sort((a, b) => a.priority - b.priority)
      return { globalRules }
    })
  },

  deleteGlobalRule: async (id) => {
    await window.docspace.deleteGlobalRule(id)
    set((s) => {
      const ruleEditorTabs = s.ruleEditorTabs.filter(
        (tab) => !(tab.scope === 'global' && tab.ruleId === id)
      )
      const focusGone =
        s.ruleEditorFocus?.scope === 'global' && s.ruleEditorFocus.ruleId === id
      return {
        globalRules: s.globalRules.filter((r) => r.id !== id),
        ruleEditorTabs,
        ruleEditorFocus: focusGone ? null : s.ruleEditorFocus,
        rulesFocused: focusGone ? s.rulesOpen : s.rulesFocused
      }
    })
  },

  openRuleEditor: (scope, ruleId) => {
    const tab = { scope, ruleId }
    set((s) => {
      const exists = s.ruleEditorTabs.some((t) => sameRuleTab(t, tab))
      return {
        ruleEditorTabs: exists ? s.ruleEditorTabs : [...s.ruleEditorTabs, tab],
        ruleEditorFocus: tab,
        settingsFocused: false,
        rulesFocused: false
      }
    })
  },

  closeRuleEditor: (scope, ruleId) => {
    const tab = { scope, ruleId }
    set((s) => {
      const ruleEditorTabs = s.ruleEditorTabs.filter((t) => !sameRuleTab(t, tab))
      const closingFocused =
        !!s.ruleEditorFocus && sameRuleTab(s.ruleEditorFocus, tab)
      const nextFocus = closingFocused
        ? ruleEditorTabs[ruleEditorTabs.length - 1] ?? null
        : s.ruleEditorFocus
      return {
        ruleEditorTabs,
        ruleEditorFocus: nextFocus,
        rulesFocused: closingFocused && !nextFocus ? s.rulesOpen : s.rulesFocused
      }
    })
  },

  focusRuleEditor: (scope, ruleId) => {
    set({
      ruleEditorFocus: { scope, ruleId },
      settingsFocused: false,
      rulesFocused: false
    })
  },

  createAndOpenRule: async (scope) => {
    if (scope === 'project' && !get().project) return
    const { createBlankRule } = await import('../features/rules/rule-helpers')
    const blank =
      scope === 'global'
        ? createBlankRule(get().globalRules.length + 1)
        : createBlankRule(get().rules.length + 1)
    if (scope === 'global') await get().saveGlobalRule(blank)
    else await get().saveRule(blank)
    get().openRuleEditor(scope, blank.id)
  },

  rebuildGraph: async () => {
    if (!get().project) return
    const graph = await window.docspace.rebuildGraph()
    set({ graph })
  },

  setSettingsOpen: (open, section) =>
    set({
      settingsOpen: open,
      settingsFocused: open,
      rulesFocused: open ? false : get().rulesFocused,
      ruleEditorFocus: open ? null : get().ruleEditorFocus,
      ...(section ? { settingsSection: section } : {})
    }),
  focusSettingsTab: () => {
    if (!get().settingsOpen) {
      set({
        settingsOpen: true,
        settingsFocused: true,
        rulesFocused: false,
        ruleEditorFocus: null
      })
      return
    }
    set({ settingsFocused: true, rulesFocused: false, ruleEditorFocus: null })
  },
  setSettingsSection: (section) => set({ settingsSection: section }),
  setRulesOpen: (open) =>
    set({
      rulesOpen: open,
      rulesFocused: open,
      settingsFocused: open ? false : get().settingsFocused,
      ruleEditorFocus: open ? null : get().ruleEditorFocus
    }),
  focusRulesTab: () => {
    if (!get().rulesOpen) {
      set({
        rulesOpen: true,
        rulesFocused: true,
        settingsFocused: false,
        ruleEditorFocus: null
      })
      return
    }
    set({ rulesFocused: true, settingsFocused: false, ruleEditorFocus: null })
  },
  setGraphOpen: (open) => set({ graphOpen: open }),
  setAssistantOpen: (open) => set({ assistantOpen: open }),
  setExplorerMode: (mode) => set({ explorerMode: mode }),
  setNotice: (notice) => set({ notice }),

  search: async (query) => {
    set({ searchQuery: query })
    if (!query.trim() || !get().project) {
      set({ searchResults: [] })
      return
    }
    const searchResults = await window.docspace.searchFiles(query)
    set({ searchResults })
  },

  createFile: async (name, content) => {
    const project = get().project
    const parentPath = get().getCreateTargetDir()
    if (!project || !parentPath) return 'No project open'
    const ext = name.includes('.') ? name.split('.').pop()?.toLowerCase() ?? '' : ''
    const defaultContent =
      content ??
      (ext === 'md' || ext === 'markdown'
        ? `# ${name.replace(/\.[^.]+$/, '')}\n\n`
        : ext === 'csv' || ext === 'sheet'
          ? 'Column A,Column B\n,\n'
          : '')
    try {
      const path = await window.docspace.createFile(parentPath, name, defaultContent)
      set({ explorerAnchor: { path: parentPath, isDirectory: true } })
      await get().refreshTree()
      await get().openFile(path)
      return null
    } catch (error) {
      console.error('Failed to create file', error)
      return humanizeError(error, 'Could not create the file.')
    }
  },

  createFolder: async (name) => {
    const project = get().project
    const parentPath = get().getCreateTargetDir()
    if (!project || !parentPath) return 'Open a project folder first.'
    try {
      const created = await window.docspace.createFolder(parentPath, name)
      set({ explorerAnchor: { path: created, isDirectory: true } })
      await get().refreshTree()
      return null
    } catch (error) {
      console.error('Failed to create folder', error)
      return humanizeError(error, 'Could not create the folder.')
    }
  },

  renameEntry: async (path, newName) => {
    try {
      await get().saveAllDirty()
      const nextPath = await window.docspace.renamePath(path, newName)
      set((s) => ({
        tabs: s.tabs.map((t) => {
          if (t.path !== path && !t.path.startsWith(path + '/') && !t.path.startsWith(path + '\\')) {
            return t
          }
          if (t.path === path) {
            return {
              ...t,
              path: nextPath,
              document: {
                ...t.document,
                path: nextPath,
                name: newName,
                relativePath: t.document.relativePath.replace(/[^/\\]+$/, newName)
              }
            }
          }
          const suffix = t.path.slice(path.length)
          const updated = nextPath + suffix
          return {
            ...t,
            path: updated,
            document: { ...t.document, path: updated }
          }
        }),
        activePath: s.activePath === path ? nextPath : s.activePath,
        selectedPaths: s.selectedPaths.map((p) =>
          p === path ? nextPath : p.startsWith(path + '/') || p.startsWith(path + '\\')
            ? nextPath + p.slice(path.length)
            : p
        )
      }))
      await get().refreshTree()
      return nextPath
    } catch (error) {
      console.error('Rename failed', error)
      showError('Could not rename', error, 'Could not rename.')
      return null
    }
  },

  deleteEntry: async (path) => {
    try {
      await get().saveAllDirty()
      await window.docspace.deletePath(path)
      set((s) => {
        const tabs = s.tabs.filter(
          (t) => t.path !== path && !t.path.startsWith(path + '/') && !t.path.startsWith(path + '\\')
        )
        const activeLost =
          s.activePath === path ||
          !!s.activePath?.startsWith(path + '/') ||
          !!s.activePath?.startsWith(path + '\\')
        return {
          tabs,
          activePath: activeLost ? tabs[tabs.length - 1]?.path ?? null : s.activePath,
          selectedPaths: s.selectedPaths.filter(
            (p) => p !== path && !p.startsWith(path + '/') && !p.startsWith(path + '\\')
          )
        }
      })
      await get().refreshTree()
      return true
    } catch (error) {
      console.error('Delete failed', error)
      showError('Could not delete', error, 'Could not delete.')
      return false
    }
  },

  duplicateEntry: async (path) => {
    try {
      if (typeof window.docspace.duplicatePath !== 'function') {
        throw new Error('Duplicate is unavailable. Restart the app to load the latest update.')
      }
      const next = await window.docspace.duplicatePath(path)
      await get().refreshTree()
      return next
    } catch (error) {
      console.error('Duplicate failed', error)
      showError('Could not duplicate', error, 'Could not copy file.')
      return null
    }
  },

  revealEntry: async (path) => {
    try {
      if (typeof window.docspace.revealInFolder !== 'function') {
        throw new Error('Reveal is unavailable. Restart the app to load the latest update.')
      }
      await window.docspace.revealInFolder(path)
    } catch (error) {
      console.error('Reveal failed', error)
      showError('Could not reveal', error, 'Could not reveal item.')
    }
  },

  moveEntry: async (fromPath, toDir) => {
    try {
      await get().saveAllDirty()
      const nextPath = await window.docspace.movePath(fromPath, toDir)
      if (nextPath === fromPath) return nextPath
      const projectPath = get().project?.path ?? ''
      const toRelative = (absolute: string): string =>
        absolute
          .slice(projectPath.length)
          .replace(/^[/\\]/, '')
          .split(/[/\\]/)
          .join('/')

      set((s) => ({
        tabs: s.tabs.map((t) => {
          const updated = remapMovedPath(t.path, fromPath, nextPath)
          if (updated === t.path) return t
          return {
            ...t,
            path: updated,
            document: {
              ...t.document,
              path: updated,
              name: updated.split(/[/\\]/).pop() ?? t.document.name,
              relativePath: toRelative(updated)
            }
          }
        }),
        activePath: s.activePath ? remapMovedPath(s.activePath, fromPath, nextPath) : null,
        selectedPaths: s.selectedPaths.map((p) => remapMovedPath(p, fromPath, nextPath))
      }))
      await get().refreshTree()
      return nextPath
    } catch (error) {
      console.error('Move failed', error)
      showError('Could not move', error, 'Could not move.')
      return null
    }
  }
}))
