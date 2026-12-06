import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  Copy,
  File,
  FolderOpen,
  MessageSquarePlus,
  MessageSquareOff,
  MoreHorizontal,
  Pencil,
  Files,
  Trash2,
  Link
} from 'lucide-react'
import type { FsEntry } from '@shared/types'
import { useAppStore } from '../../stores/app-store'
import { Button, Input } from '../../shared/ui'
import clsx from 'clsx'

export type EntryActionsHandle = {
  openAt: (x: number, y: number) => void
}

type MenuAnchor = { x: number; y: number } | 'button'

function detectPlatform(): string {
  const nav = typeof navigator !== 'undefined' ? navigator.platform.toLowerCase() : ''
  if (nav.includes('mac')) return 'darwin'
  if (nav.includes('win')) return 'win32'
  return 'linux'
}

function revealLabel(platform: string, t: (key: string) => string): string {
  if (platform === 'darwin') return t('revealInFinder')
  if (platform === 'win32') return t('revealInExplorer')
  return t('revealInFolder')
}

function RenameDialog({
  entry,
  onClose,
  onSubmit
}: {
  entry: FsEntry
  onClose: () => void
  onSubmit: (name: string) => void
}): JSX.Element {
  const { t } = useTranslation()
  const [name, setName] = useState(entry.name)
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const id = window.setTimeout(() => {
      ref.current?.focus()
      const dot = entry.name.lastIndexOf('.')
      if (!entry.isDirectory && dot > 0) {
        ref.current?.setSelectionRange(0, dot)
      } else {
        ref.current?.select()
      }
    }, 30)
    return () => window.clearTimeout(id)
  }, [entry])

  const trimmed = name.trim()
  const canSubmit = trimmed.length > 0 && trimmed !== entry.name && !/[\\/]/.test(trimmed)

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-sm rounded-[var(--radius-panel)] border border-border-subtle bg-elevated shadow-float">
        <div className="border-b border-border-subtle px-4 py-3">
          <h3 className="text-sm font-semibold text-fg">{t('rename')}</h3>
        </div>
        <div className="p-4">
          <Input
            ref={ref}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && canSubmit) onSubmit(trimmed)
              if (e.key === 'Escape') onClose()
            }}
          />
        </div>
        <div className="flex justify-end gap-2 border-t border-border-subtle px-4 py-3">
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={!canSubmit}
            onClick={() => onSubmit(trimmed)}
          >
            {t('rename')}
          </Button>
        </div>
      </div>
    </div>
  )
}

function DeleteDialog({
  entry,
  onClose,
  onConfirm
}: {
  entry: FsEntry
  onClose: () => void
  onConfirm: () => void
}): JSX.Element {
  const { t } = useTranslation()
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-sm rounded-[var(--radius-panel)] border border-border-subtle bg-elevated shadow-float">
        <div className="border-b border-border-subtle px-4 py-3">
          <h3 className="text-sm font-semibold text-fg">{t('deleteConfirmTitle')}</h3>
        </div>
        <div className="space-y-2 p-4 text-sm text-fg-secondary">
          <p>{entry.isDirectory ? t('deleteFolderConfirm') : t('deleteFileConfirm')}</p>
          <p className="rounded-lg bg-subtle px-3 py-2 font-medium text-fg">{entry.name}</p>
          {entry.isDirectory ? (
            <p className="text-xs text-danger">{t('deleteFolderWarning')}</p>
          ) : null}
        </div>
        <div className="flex justify-end gap-2 border-t border-border-subtle px-4 py-3">
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button size="sm" variant="danger" onClick={onConfirm}>
            {t('delete')}
          </Button>
        </div>
      </div>
    </div>
  )
}

export const EntryActions = forwardRef<EntryActionsHandle, { entry: FsEntry }>(
  function EntryActions({ entry }, ref): JSX.Element {
    const { t } = useTranslation()
    const [menuOpen, setMenuOpen] = useState(false)
    const [anchor, setAnchor] = useState<MenuAnchor>('button')
    const [platform, setPlatform] = useState(detectPlatform)
    const [renameOpen, setRenameOpen] = useState(false)
    const [deleteOpen, setDeleteOpen] = useState(false)
    const [toast, setToast] = useState<string | null>(null)
    const buttonRef = useRef<HTMLButtonElement>(null)
    const menuRef = useRef<HTMLDivElement>(null)
    const [pos, setPos] = useState({ top: 0, left: 0 })

    const selectedPaths = useAppStore((s) => s.selectedPaths)
    const addToChat = useAppStore((s) => s.addToChat)
    const removeFromChat = useAppStore((s) => s.removeFromChat)
    const renameEntry = useAppStore((s) => s.renameEntry)
    const deleteEntry = useAppStore((s) => s.deleteEntry)
    const duplicateEntry = useAppStore((s) => s.duplicateEntry)
    const revealEntry = useAppStore((s) => s.revealEntry)
    const openFile = useAppStore((s) => s.openFile)
    const inChat = selectedPaths.includes(entry.path)

    useImperativeHandle(ref, () => ({
      openAt: (x, y) => {
        setAnchor({ x, y })
        setMenuOpen(true)
      }
    }))

    useEffect(() => {
      const api = window.docspace
      if (typeof api?.getPlatform !== 'function') return
      void api.getPlatform().then(setPlatform).catch(() => undefined)
    }, [])

    useEffect(() => {
      if (!toast) return
      const id = window.setTimeout(() => setToast(null), 1600)
      return () => window.clearTimeout(id)
    }, [toast])

    useLayoutEffect(() => {
      if (!menuOpen || !menuRef.current) return
      const menu = menuRef.current
      const rect = menu.getBoundingClientRect()
      let top = 0
      let left = 0
      if (anchor === 'button' && buttonRef.current) {
        const b = buttonRef.current.getBoundingClientRect()
        top = b.bottom + 4
        left = b.right - rect.width
      } else if (anchor !== 'button') {
        top = anchor.y
        left = anchor.x
      }
      const pad = 8
      if (left + rect.width > window.innerWidth - pad) {
        left = window.innerWidth - rect.width - pad
      }
      if (left < pad) left = pad
      if (top + rect.height > window.innerHeight - pad) {
        top = window.innerHeight - rect.height - pad
      }
      if (top < pad) top = pad
      setPos({ top, left })
    }, [menuOpen, anchor])

    useEffect(() => {
      if (!menuOpen) return
      const onDown = (e: MouseEvent): void => {
        const target = e.target as Node
        if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return
        setMenuOpen(false)
      }
      const onKey = (e: KeyboardEvent): void => {
        if (e.key === 'Escape') setMenuOpen(false)
      }
      window.addEventListener('mousedown', onDown)
      window.addEventListener('keydown', onKey)
      return () => {
        window.removeEventListener('mousedown', onDown)
        window.removeEventListener('keydown', onKey)
      }
    }, [menuOpen])

    const closeMenu = (): void => setMenuOpen(false)
    const flash = (message: string): void => setToast(message)

    const copyText = async (text: string, okMessage: string): Promise<void> => {
      try {
        await navigator.clipboard.writeText(text)
        flash(okMessage)
      } catch {
        flash(t('copyFailed'))
      }
    }

    const items: Array<
      | {
          type: 'item'
          id: string
          label: string
          icon: JSX.Element
          danger?: boolean
          onClick: () => void
        }
      | { type: 'sep'; id: string }
    > = [
      ...(!entry.isDirectory
        ? [
            {
              type: 'item' as const,
              id: 'open',
              label: t('openFile'),
              icon: <File size={14} strokeWidth={1.8} />,
              onClick: () => void openFile(entry.path)
            }
          ]
        : []),
      {
        type: 'item',
        id: 'reveal',
        label: revealLabel(platform, t),
        icon: <FolderOpen size={14} strokeWidth={1.8} />,
        onClick: () => void revealEntry(entry.path)
      },
      {
        type: 'item',
        id: 'chat',
        label: inChat ? t('removeFromChat') : t('addToChat'),
        icon: inChat ? (
          <MessageSquareOff size={14} strokeWidth={1.8} />
        ) : (
          <MessageSquarePlus size={14} strokeWidth={1.8} />
        ),
        onClick: () => (inChat ? removeFromChat(entry.path) : addToChat(entry.path))
      },
      { type: 'sep', id: 's1' },
      {
        type: 'item',
        id: 'rename',
        label: t('rename'),
        icon: <Pencil size={14} strokeWidth={1.8} />,
        onClick: () => setRenameOpen(true)
      },
      {
        type: 'item',
        id: 'duplicate',
        label: entry.isDirectory ? t('duplicateFolder') : t('copyFile'),
        icon: <Files size={14} strokeWidth={1.8} />,
        onClick: () => {
          void (async () => {
            const next = await duplicateEntry(entry.path)
            if (next && !entry.isDirectory) await openFile(next)
          })()
        }
      },
      { type: 'sep', id: 's2' },
      {
        type: 'item',
        id: 'copy-path',
        label: t('copyPath'),
        icon: <Copy size={14} strokeWidth={1.8} />,
        onClick: () => void copyText(entry.path, t('pathCopied'))
      },
      {
        type: 'item',
        id: 'copy-rel',
        label: t('copyRelativePath'),
        icon: <Link size={14} strokeWidth={1.8} />,
        onClick: () => void copyText(entry.relativePath, t('pathCopied'))
      },
      { type: 'sep', id: 's3' },
      {
        type: 'item',
        id: 'delete',
        label: t('delete'),
        icon: <Trash2 size={14} strokeWidth={1.8} />,
        danger: true,
        onClick: () => setDeleteOpen(true)
      }
    ]

    return (
      <>
        <button
          ref={buttonRef}
          type="button"
          className={clsx('entry-action-btn', menuOpen && 'visible')}
          title={t('moreActions')}
          aria-label={t('moreActions')}
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            if (menuOpen) closeMenu()
            else {
              setAnchor('button')
              setMenuOpen(true)
            }
          }}
        >
          <MoreHorizontal size={14} strokeWidth={2} />
        </button>

        {menuOpen ? (
          <div
            ref={menuRef}
            className="entry-menu"
            style={{ top: pos.top, left: pos.left }}
            role="menu"
          >
            {items.map((item) =>
              item.type === 'sep' ? (
                <div key={item.id} className="entry-menu-sep" />
              ) : (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  className={clsx('entry-menu-item', item.danger && 'danger')}
                  onClick={() => {
                    closeMenu()
                    item.onClick()
                  }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              )
            )}
          </div>
        ) : null}

        {renameOpen ? (
          <RenameDialog
            entry={entry}
            onClose={() => setRenameOpen(false)}
            onSubmit={(name) => {
              setRenameOpen(false)
              void renameEntry(entry.path, name)
            }}
          />
        ) : null}

        {deleteOpen ? (
          <DeleteDialog
            entry={entry}
            onClose={() => setDeleteOpen(false)}
            onConfirm={() => {
              setDeleteOpen(false)
              void deleteEntry(entry.path)
            }}
          />
        ) : null}

        {toast ? <div className="entry-toast">{toast}</div> : null}
      </>
    )
  }
)
