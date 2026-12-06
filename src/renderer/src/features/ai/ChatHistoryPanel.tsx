import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MessageSquare, Search, Trash2, X } from 'lucide-react'
import clsx from 'clsx'
import type { Conversation } from '@shared/types'
import { Button, Input } from '../../shared/ui'

type HistoryGroupId = 'today' | 'yesterday' | 'lastWeek' | 'older'

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function groupConversations(conversations: Conversation[]): Array<{
  id: HistoryGroupId
  items: Conversation[]
}> {
  const now = new Date()
  const today = startOfDay(now).getTime()
  const yesterday = today - 24 * 60 * 60 * 1000
  const lastWeek = today - 7 * 24 * 60 * 60 * 1000

  const buckets: Record<HistoryGroupId, Conversation[]> = {
    today: [],
    yesterday: [],
    lastWeek: [],
    older: []
  }

  for (const conversation of conversations) {
    const stamp = new Date(conversation.updatedAt || conversation.createdAt).getTime()
    if (Number.isNaN(stamp)) {
      buckets.older.push(conversation)
      continue
    }
    if (stamp >= today) buckets.today.push(conversation)
    else if (stamp >= yesterday) buckets.yesterday.push(conversation)
    else if (stamp >= lastWeek) buckets.lastWeek.push(conversation)
    else buckets.older.push(conversation)
  }

  return (
    [
      { id: 'today' as const, items: buckets.today },
      { id: 'yesterday' as const, items: buckets.yesterday },
      { id: 'lastWeek' as const, items: buckets.lastWeek },
      { id: 'older' as const, items: buckets.older }
    ] as const
  ).filter((group) => group.items.length > 0)
}

export function ChatHistoryPanel({
  conversations,
  activeId,
  onOpen,
  onDelete,
  onClose
}: {
  conversations: Conversation[]
  activeId: string | null
  onOpen: (id: string) => void
  onDelete: (id: string) => void
  onClose: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return conversations
    return conversations.filter((c) => {
      if (c.title.toLowerCase().includes(q)) return true
      return c.messages.some((m) => m.content.toLowerCase().includes(q))
    })
  }, [conversations, query])

  const groups = useMemo(() => groupConversations(filtered), [filtered])

  const groupLabel = (id: HistoryGroupId): string => {
    if (id === 'today') return t('chatHistoryToday')
    if (id === 'yesterday') return t('chatHistoryYesterday')
    if (id === 'lastWeek') return t('chatHistoryLastWeek')
    return t('chatHistoryOlder')
  }

  return (
    <div className="chat-history">
      <div className="chat-history-header">
        <div className="chat-history-title">
          <MessageSquare size={14} strokeWidth={1.8} />
          <span>{t('chatHistory')}</span>
        </div>
        <Button
          size="icon"
          variant="ghost"
          title={t('close')}
          aria-label={t('close')}
          onClick={onClose}
        >
          <X size={15} strokeWidth={1.8} />
        </Button>
      </div>

      <div className="chat-history-search">
        <Search size={13} strokeWidth={1.8} className="chat-history-search-icon" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('chatHistorySearch')}
          autoFocus
        />
      </div>

      <div className="chat-history-list scrollbar-thin">
        {groups.length === 0 ? (
          <p className="chat-history-empty">{t('chatHistoryEmpty')}</p>
        ) : (
          groups.map((group) => (
            <section key={group.id} className="chat-history-group">
              <h3 className="chat-history-group-title">{groupLabel(group.id)}</h3>
              <div className="chat-history-group-items">
                {group.items.map((conversation) => (
                  <div
                    key={conversation.id}
                    className={clsx(
                      'chat-history-item',
                      conversation.id === activeId && 'active'
                    )}
                  >
                    <button
                      type="button"
                      className="chat-history-item-main"
                      onClick={() => onOpen(conversation.id)}
                    >
                      <span className="chat-history-item-title">{conversation.title}</span>
                      <span className="chat-history-item-meta">
                        {conversation.messages.length} · {conversation.model.split('/').pop()}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="chat-history-item-delete"
                      title={t('delete')}
                      aria-label={t('delete')}
                      onClick={(e) => {
                        e.stopPropagation()
                        onDelete(conversation.id)
                      }}
                    >
                      <Trash2 size={13} strokeWidth={1.8} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  )
}
