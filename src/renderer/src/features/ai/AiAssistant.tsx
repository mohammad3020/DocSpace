import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../../stores/app-store'
import type { ChatMode, FsEntry } from '@shared/types'
import { isProviderConfigured } from '@shared/types'
import {
  ArrowUp,
  Bot,
  ChevronDown,
  Earth,
  File,
  Folder,
  History,
  Home,
  KeyRound,
  LoaderCircle,
  MessageCircle,
  PanelRightClose,
  Plus,
  ScrollText,
  Sparkles,
  Square,
  User,
  X
} from 'lucide-react'
import clsx from 'clsx'
import { Button } from '../../shared/ui'
import { PromptEditor, type PromptEditorHandle, type PromptMention } from './PromptEditor'
import { ChatMarkdown } from './ChatMarkdown'
import { ChatHistoryPanel } from './ChatHistoryPanel'
import { ModelPickerMenu } from './ModelPickerMenu'
import { AgentReviewBar } from './AgentFileChanges'

const THINKING_PHRASES = [
  'Thinking',
  'Reading the room',
  'Gathering context',
  'Considering options',
  'Composing a reply',
  'Almost there'
]

function ThinkingStatus({
  label,
  phase
}: {
  label: string | null
  phase: string | null
}): JSX.Element {
  const [phraseIndex, setPhraseIndex] = useState(0)
  const rotating =
    !label || phase === 'thinking' || phase === 'started' || phase === 'reading'
  // Keep tool labels stable (searching / fetching / reading file…)

  useEffect(() => {
    if (!rotating) return
    const id = window.setInterval(() => {
      setPhraseIndex((i) => (i + 1) % THINKING_PHRASES.length)
    }, 2200)
    return () => window.clearInterval(id)
  }, [rotating])

  const text = label?.trim() || `${THINKING_PHRASES[phraseIndex]}…`

  return (
    <div className="chat-thinking" aria-live="polite">
      <span className="chat-thinking-icon" aria-hidden>
        {phase === 'reading' ? (
          <Folder size={13} strokeWidth={1.9} />
        ) : phase === 'tool' ? (
          <Earth size={13} strokeWidth={1.9} />
        ) : (
          <LoaderCircle size={13} strokeWidth={2} className="chat-thinking-spin" />
        )}
      </span>
      <span key={text} className="chat-thinking-label">
        {text}
      </span>
      <span className="chat-thinking-dots" aria-hidden>
        <i />
        <i />
        <i />
      </span>
    </div>
  )
}

function findEntry(nodes: FsEntry[], path: string): FsEntry | null {
  for (const node of nodes) {
    if (node.path === path) return node
    if (node.children) {
      const hit = findEntry(node.children, path)
      if (hit) return hit
    }
  }
  return null
}

function pathLabel(path: string, projectPath: string | undefined): string {
  if (
    projectPath &&
    (path === projectPath ||
      path.startsWith(projectPath + '/') ||
      path.startsWith(projectPath + '\\'))
  ) {
    const rel = path.slice(projectPath.length).replace(/^[/\\]/, '')
    return rel || path.split(/[/\\]/).pop() || path
  }
  return path.split(/[/\\]/).pop() || path
}

function toMention(
  path: string,
  tree: FsEntry[],
  projectPath: string | undefined
): PromptMention {
  const entry = findEntry(tree, path)
  return {
    path,
    name: pathLabel(path, projectPath),
    isDirectory: entry?.isDirectory ?? false
  }
}

function MentionChip({
  path,
  name,
  isDirectory,
  onRemove
}: {
  path: string
  name: string
  isDirectory: boolean
  onRemove?: () => void
}): JSX.Element {
  return (
    <span className="mention-chip" title={path}>
      {isDirectory ? (
        <Folder size={12} strokeWidth={1.8} className="shrink-0 text-[#dcb67a]" />
      ) : (
        <File size={12} strokeWidth={1.8} className="shrink-0 text-fg-muted" />
      )}
      <span className="max-w-[140px] truncate">{name}</span>
      {onRemove ? (
        <button
          type="button"
          className="mention-chip-remove"
          onClick={(e) => {
            e.stopPropagation()
            onRemove()
          }}
          aria-label="Remove"
        >
          <X size={11} strokeWidth={2.2} />
        </button>
      ) : null}
    </span>
  )
}

function ComposerMenu({
  label,
  icon,
  disabled,
  children
}: {
  label: string
  icon?: ReactNode
  disabled?: boolean
  children: ReactNode
}): JSX.Element {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="composer-menu" ref={rootRef}>
      <button
        type="button"
        className={clsx('composer-menu-trigger', open && 'open')}
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation()
          if (!disabled) setOpen((v) => !v)
        }}
      >
        {icon}
        <span className="truncate">{label}</span>
        <ChevronDown size={12} strokeWidth={2} className="composer-menu-caret" />
      </button>
      {open ? (
        <div
          className="composer-menu-panel"
          onClick={(e) => {
            e.stopPropagation()
            setOpen(false)
          }}
        >
          {children}
        </div>
      ) : null}
    </div>
  )
}

function ComposerMenuItem({
  active,
  onClick,
  children,
  hint
}: {
  active?: boolean
  onClick: () => void
  children: ReactNode
  hint?: string
}): JSX.Element {
  return (
    <button
      type="button"
      className={clsx('composer-menu-item', active && 'active')}
      onClick={onClick}
    >
      <span className="min-w-0 flex-1 truncate text-left">{children}</span>
      {hint ? <span className="composer-menu-hint">{hint}</span> : null}
    </button>
  )
}

export function AiAssistant(): JSX.Element {
  const { t } = useTranslation()
  const [error, setError] = useState<string | null>(null)
  const [dropActive, setDropActive] = useState(false)
  const [canSend, setCanSend] = useState(false)
  const editorRef = useRef<PromptEditorHandle>(null)

  const conversations = useAppStore((s) => s.conversations)
  const openChatTabIds = useAppStore((s) => s.openChatTabIds)
  const activeConversationId = useAppStore((s) => s.activeConversationId)
  const chatHistoryOpen = useAppStore((s) => s.chatHistoryOpen)
  const providers = useAppStore((s) => s.providers)
  const chatMode = useAppStore((s) => s.chatMode)
  const selectedProviderId = useAppStore((s) => s.selectedProviderId)
  const selectedModel = useAppStore((s) => s.selectedModel)
  const setChatMode = useAppStore((s) => s.setChatMode)
  const setChatModel = useAppStore((s) => s.setChatModel)
  const rules = useAppStore((s) => s.rules)
  const globalRules = useAppStore((s) => s.globalRules)
  const changeSets = useAppStore((s) => s.changeSets)
  const chatBusy = useAppStore((s) => s.chatBusy)
  const chatStreamPhase = useAppStore((s) => s.chatStreamPhase)
  const chatStreamLabel = useAppStore((s) => s.chatStreamLabel)
  const chatStreamError = useAppStore((s) => s.chatStreamError)
  const sendChat = useAppStore((s) => s.sendChat)
  const stopChat = useAppStore((s) => s.stopChat)
  const newConversation = useAppStore((s) => s.newConversation)
  const setConversation = useAppStore((s) => s.setConversation)
  const openChatTab = useAppStore((s) => s.openChatTab)
  const closeChatTab = useAppStore((s) => s.closeChatTab)
  const setChatHistoryOpen = useAppStore((s) => s.setChatHistoryOpen)
  const deleteConversation = useAppStore((s) => s.deleteConversation)
  const setRulesOpen = useAppStore((s) => s.setRulesOpen)
  const focusRulesTab = useAppStore((s) => s.focusRulesTab)
  const composerAttach = useAppStore((s) => s.composerAttach)
  const composerDetach = useAppStore((s) => s.composerDetach)
  const clearComposerAttach = useAppStore((s) => s.clearComposerAttach)
  const clearComposerDetach = useAppStore((s) => s.clearComposerDetach)
  const setComposerMentions = useAppStore((s) => s.setComposerMentions)
  const closeCurrentProject = useAppStore((s) => s.closeCurrentProject)
  const setAssistantOpen = useAppStore((s) => s.setAssistantOpen)
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen)
  const project = useAppStore((s) => s.project)
  const tree = useAppStore((s) => s.tree)
  const scrollRef = useRef<HTMLDivElement>(null)

  const active = conversations.find((c) => c.id === activeConversationId)
  const openTabs = useMemo(() => {
    const byId = new Map(conversations.map((c) => [c.id, c]))
    return openChatTabIds.map((id) => byId.get(id)).filter(Boolean) as typeof conversations
  }, [conversations, openChatTabIds])
  const showNewChatTab = activeConversationId === null
  const proposed = changeSets.filter(
    (c) =>
      c.status === 'proposed' &&
      (!c.conversationId || c.conversationId === activeConversationId)
  )
  const lastAssistant = [...(active?.messages ?? [])].reverse().find((m) => m.role === 'assistant')
  const showThinking =
    chatBusy &&
    (!lastAssistant || !lastAssistant.content) &&
    chatStreamPhase !== 'streaming' &&
    chatStreamPhase !== 'done'

  const usableProviders = useMemo(
    () =>
      providers.filter(
        (p) =>
          p.enabled &&
          isProviderConfigured(p) &&
          p.status !== 'unavailable' &&
          p.id !== 'cursor'
      ),
    [providers]
  )

  const hasConfiguredApi = usableProviders.some((p) => {
    const models = p.enabledModels.length > 0 ? p.enabledModels : p.availableModels
    return models.length > 0
  })

  useEffect(() => {
    if (!composerAttach) return
    editorRef.current?.insertMention(toMention(composerAttach.path, tree, project?.path))
    editorRef.current?.focus()
    clearComposerAttach()
  }, [composerAttach, tree, project?.path, clearComposerAttach])

  useEffect(() => {
    if (!composerDetach) return
    editorRef.current?.removeMention(composerDetach.path)
    clearComposerDetach()
  }, [composerDetach, clearComposerDetach])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [active?.messages, chatBusy, chatStreamLabel])

  useEffect(() => {
    if (chatStreamError) setError(chatStreamError)
  }, [chatStreamError])

  const activeRules = useMemo(() => {
    const isActive = (r: (typeof rules)[number]): boolean => {
      const mode = r.applyMode ?? (r.alwaysActive ? 'always' : 'intelligent')
      if (mode === 'always') return true
      return r.taskTypes.includes('chat') || r.taskTypes.length === 0
    }
    return [...globalRules, ...rules].filter(isActive)
  }, [globalRules, rules])

  const insertPath = (path: string): void => {
    editorRef.current?.insertMention(toMention(path, tree, project?.path))
    editorRef.current?.focus()
  }

  const onSend = async (): Promise<void> => {
    if (chatBusy || !hasConfiguredApi) return
    const value = editorRef.current?.getValue() ?? { text: '', paths: [] }
    if (!value.text.trim() && value.paths.length === 0) return
    setError(null)
    editorRef.current?.clear()
    setComposerMentions([])
    setCanSend(false)
    try {
      await sendChat(value.text, value.paths)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chat failed')
    }
  }

  const onStop = (): void => {
    void stopChat()
  }

  const modeIcon =
    chatMode === 'agent' ? (
      <Sparkles size={12} strokeWidth={2} className="shrink-0 text-accent" />
    ) : (
      <MessageCircle size={12} strokeWidth={2} className="shrink-0 text-fg-muted" />
    )

  return (
    <div className="assistant-shell">
      <header className="assistant-header">
        <div className="assistant-header-title">
          <Sparkles size={14} strokeWidth={1.8} className="text-accent" />
          <span>{t('aiAssistant')}</span>
        </div>
        <div className="assistant-header-actions">
          <Button
            size="icon"
            variant="ghost"
            title={t('home')}
            onClick={() => void closeCurrentProject()}
          >
            <Home size={15} strokeWidth={1.8} />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            title={t('chatHistory')}
            aria-label={t('chatHistory')}
            className={clsx(chatHistoryOpen && 'text-accent')}
            onClick={() => setChatHistoryOpen(!chatHistoryOpen)}
          >
            <History size={15} strokeWidth={1.8} />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            title={t('newChat')}
            onClick={() => newConversation()}
          >
            <Plus size={15} strokeWidth={1.8} />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            title={t('closeAssistant')}
            onClick={() => setAssistantOpen(false)}
          >
            <PanelRightClose size={15} strokeWidth={1.8} />
          </Button>
        </div>
      </header>

      {openTabs.length > 0 || showNewChatTab ? (
        <div className="assistant-tabs">
          {showNewChatTab ? (
            <div className="assistant-tab active draft">
              <span className="assistant-tab-label">{t('newChat')}</span>
            </div>
          ) : null}
          {openTabs.map((c) => (
            <div
              key={c.id}
              className={clsx('assistant-tab', c.id === activeConversationId && 'active')}
            >
              <button
                type="button"
                className="assistant-tab-label"
                title={c.title}
                onClick={() => setConversation(c.id)}
              >
                {c.title}
              </button>
              <button
                type="button"
                className="assistant-tab-close"
                title={t('close')}
                aria-label={t('close')}
                onClick={(e) => {
                  e.stopPropagation()
                  closeChatTab(c.id)
                }}
              >
                <X size={11} strokeWidth={2.2} />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {chatHistoryOpen ? (
        <ChatHistoryPanel
          conversations={conversations}
          activeId={activeConversationId}
          onOpen={(id) => openChatTab(id)}
          onDelete={(id) => void deleteConversation(id)}
          onClose={() => setChatHistoryOpen(false)}
        />
      ) : (
      <div ref={scrollRef} className="assistant-scroll scrollbar-thin">
        {activeRules.length > 0 ? (
          <button
            type="button"
            className="assistant-rules-chip"
            onClick={() => {
              setRulesOpen(true)
              focusRulesTab()
            }}
            title={t('activeRulesOpen')}
          >
            <ScrollText size={12} strokeWidth={1.9} />
            <span>{t('activeRulesCount', { count: activeRules.length })}</span>
          </button>
        ) : null}

        {(active?.messages ?? []).length === 0 && !chatBusy ? (
          hasConfiguredApi ? (
            <div className="assistant-empty">
              <div className="assistant-empty-icon">
                <Bot size={18} strokeWidth={1.6} />
              </div>
              <p className="assistant-empty-title">{t('emptyAssistantTitle')}</p>
              <p className="assistant-empty-hint">{t('emptyAssistantHint')}</p>
            </div>
          ) : (
            <div className="assistant-empty assistant-empty-setup">
              <div className="assistant-empty-icon setup">
                <KeyRound size={18} strokeWidth={1.7} />
              </div>
              <p className="assistant-empty-title">{t('emptyAssistantSetupTitle')}</p>
              <p className="assistant-empty-hint">{t('emptyAssistantSetupHint')}</p>
              <button
                type="button"
                className="assistant-setup-btn"
                onClick={() => setSettingsOpen(true, 'providers')}
              >
                <KeyRound size={14} strokeWidth={2} />
                {t('emptyAssistantSetupCta')}
              </button>
            </div>
          )
        ) : null}

        {(active?.messages ?? []).map((m) => {
          const isStreamingAssistant =
            chatBusy &&
            m.role === 'assistant' &&
            lastAssistant?.id === m.id &&
            chatStreamPhase === 'streaming'
          const isPendingAssistant =
            chatBusy && m.role === 'assistant' && lastAssistant?.id === m.id && !m.content
          return (
            <article key={m.id} className="assistant-message">
              <div className="chat-role">
                {m.role === 'user' ? (
                  <User size={11} strokeWidth={2} />
                ) : (
                  <Bot size={11} strokeWidth={2} />
                )}
                {m.role === 'user' ? t('roleYou') : t('roleAssistant')}
              </div>
              <div
                className={clsx(
                  'text-ui leading-relaxed',
                  m.role === 'user' ? 'chat-bubble-user' : 'chat-bubble-assistant'
                )}
                dir="auto"
              >
                {m.role === 'user' && m.referencedPaths && m.referencedPaths.length > 0 ? (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {m.referencedPaths.map((p) => {
                      const isDirectory = p.endsWith('/')
                      const clean = isDirectory ? p.replace(/\/+$/, '') : p
                      return (
                        <MentionChip
                          key={p}
                          path={clean}
                          name={clean.split(/[/\\]/).pop() || clean}
                          isDirectory={isDirectory}
                        />
                      )
                    })}
                  </div>
                ) : null}
                {isPendingAssistant ? (
                  <ThinkingStatus label={chatStreamLabel} phase={chatStreamPhase} />
                ) : m.role === 'assistant' ? (
                  <ChatMarkdown content={m.content} streaming={isStreamingAssistant} />
                ) : (
                  <div className="chat-bidi-text whitespace-pre-wrap" dir="auto">
                    {m.content}
                  </div>
                )}
              </div>
            </article>
          )
        })}

        {showThinking && !(active?.messages ?? []).some((m) => m.role === 'assistant' && !m.content) ? (
          <article className="assistant-message">
            <div className="chat-role">
              <Bot size={11} strokeWidth={2} />
              {t('roleAssistant')}
            </div>
            <div className="text-ui leading-relaxed chat-bubble-assistant">
              <ThinkingStatus label={chatStreamLabel} phase={chatStreamPhase} />
            </div>
          </article>
        ) : null}

      </div>
      )}

      {!chatHistoryOpen ? (
      <div className="assistant-composer-wrap">
        {proposed.length > 0 ? <AgentReviewBar changeSets={proposed} /> : null}
        {error ? <p className="mb-2 px-0.5 text-xs text-danger">{error}</p> : null}
        <div
          className={clsx('composer', dropActive && 'composer-drop-active')}
          onClick={() => editorRef.current?.focus()}
        >
          {dropActive ? <div className="composer-drop-hint">{t('dropFilesHere')}</div> : null}

          <div className="composer-body">
            <PromptEditor
              ref={editorRef}
              placeholder={t('askPlaceholder')}
              disabled={false}
              onSubmit={() => {
                if (chatBusy) return
                void onSend()
              }}
              onPathDrop={(path) => insertPath(path)}
              onDragActiveChange={setDropActive}
              onValueChange={(value) => {
                setComposerMentions(value.paths)
                setCanSend(!value.empty)
              }}
            />
          </div>

          <div className="composer-toolbar">
            <div className="composer-toolbar-left">
              <ComposerMenu
                label={chatMode === 'agent' ? t('modeAgent') : t('modeAsk')}
                icon={modeIcon}
              >
                <ComposerMenuItem
                  active={chatMode === 'agent'}
                  onClick={() => setChatMode('agent' satisfies ChatMode)}
                  hint={t('modeAgentHint')}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Sparkles size={13} strokeWidth={2} className="text-accent" />
                    {t('modeAgent')}
                  </span>
                </ComposerMenuItem>
                <ComposerMenuItem
                  active={chatMode === 'ask'}
                  onClick={() => setChatMode('ask')}
                  hint={t('modeAskHint')}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <MessageCircle size={13} strokeWidth={2} />
                    {t('modeAsk')}
                  </span>
                </ComposerMenuItem>
              </ComposerMenu>

              {hasConfiguredApi ? (
                <ModelPickerMenu
                  providers={usableProviders}
                  selectedProviderId={selectedProviderId}
                  selectedModel={selectedModel}
                  onSelect={(providerId, model) => setChatModel(providerId, model)}
                />
              ) : (
                <button
                  type="button"
                  className="composer-menu-trigger muted"
                  onClick={(e) => {
                    e.stopPropagation()
                    setSettingsOpen(true, 'providers')
                  }}
                >
                  {t('configureApi')}
                </button>
              )}
            </div>

            {chatBusy ? (
              <button
                type="button"
                className="send-btn stop"
                onClick={(e) => {
                  e.stopPropagation()
                  onStop()
                }}
                aria-label={t('stopGenerating')}
                title={t('stopGenerating')}
              >
                <Square size={11} strokeWidth={2.6} fill="currentColor" />
              </button>
            ) : (
              <button
                type="button"
                className="send-btn"
                disabled={!canSend || !hasConfiguredApi}
                onClick={(e) => {
                  e.stopPropagation()
                  void onSend()
                }}
                aria-label={t('send')}
              >
                <ArrowUp size={15} strokeWidth={2.5} />
              </button>
            )}
          </div>
        </div>
      </div>
      ) : null}
    </div>
  )
}
