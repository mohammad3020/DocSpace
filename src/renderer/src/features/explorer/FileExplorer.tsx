import { useTranslation } from 'react-i18next'
import {
  ChevronDown,
  ChevronRight,
  File,
  FilePlus,
  FileText,
  FileType,
  Folder,
  FolderOpen,
  FolderPlus,
  // Presentation, // PowerPoint — temporarily disabled
  RefreshCw,
  Table2,
  X
} from 'lucide-react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode
} from 'react'
import type { FileSearchResult, FsEntry, SearchMatch } from '@shared/types'
import { useAppStore } from '../../stores/app-store'
import { DND_MIME } from '../../lib/dnd'
import { Button, Input, Tooltip } from '../../shared/ui'
import { EntryActions, type EntryActionsHandle } from './EntryMenu'
import clsx from 'clsx'

type FileTypeId =
  | 'md'
  | 'txt'
  | 'doc'
  | 'sheet'
  | 'excel'
  // | 'ppt' // PowerPoint — temporarily disabled; see docs/powerpoint.md
  | 'custom'

type PendingMove = {
  fromPath: string
  fromName: string
  toDir: string
  toName: string
}

type DragCtx = {
  draggingPath: string | null
  setDraggingPath: (path: string | null) => void
  requestMove: (fromPath: string, fromName: string, toDir: string, toName: string) => void
}

const ExplorerDnDContext = createContext<DragCtx | null>(null)

function useExplorerDnD(): DragCtx {
  const ctx = useContext(ExplorerDnDContext)
  if (!ctx) throw new Error('ExplorerDnDContext missing')
  return ctx
}

function parentDir(path: string): string {
  return path.replace(/[/\\][^/\\]+$/, '')
}

function isInvalidDrop(fromPath: string, toDir: string): boolean {
  if (!fromPath || !toDir) return true
  if (fromPath === toDir) return true
  if (parentDir(fromPath) === toDir) return true
  if (toDir.startsWith(fromPath + '/') || toDir.startsWith(fromPath + '\\')) return true
  return false
}

function MoveConfirmDialog({
  pending,
  onCancel,
  onConfirm
}: {
  pending: PendingMove
  onCancel: () => void
  onConfirm: () => void
}): JSX.Element {
  const { t } = useTranslation()
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-sm rounded-[var(--radius-panel)] border border-border-subtle bg-elevated shadow-float">
        <div className="border-b border-border-subtle px-4 py-3">
          <h3 className="text-sm font-semibold text-fg">{t('moveConfirmTitle')}</h3>
        </div>
        <div className="space-y-2 p-4 text-sm text-fg-secondary">
          <p>{t('moveConfirmBody')}</p>
          <p className="rounded-lg bg-subtle px-3 py-2 text-fg">
            <span className="font-medium">{pending.fromName}</span>
            <span className="mx-1.5 text-fg-muted">→</span>
            <span className="font-medium">{pending.toName}</span>
          </p>
        </div>
        <div className="flex justify-end gap-2 border-t border-border-subtle px-4 py-3">
          <Button size="sm" variant="ghost" onClick={onCancel}>
            {t('cancel')}
          </Button>
          <Button size="sm" variant="primary" onClick={onConfirm}>
            {t('move')}
          </Button>
        </div>
      </div>
    </div>
  )
}

type FileTypeOption = {
  id: FileTypeId
  label: string
  ext: string
  hintKey:
    | 'fileTypeMdHint'
    | 'fileTypeTxtHint'
    | 'fileTypeDocHint'
    | 'fileTypeCsvHint'
    | 'fileTypeExcelHint'
    // | 'fileTypePptHint' // PowerPoint — temporarily disabled
    | 'fileTypeCustomHint'
  accent: string
  badge: string
}

type FileTypeCategory = {
  id: 'documents' | 'sheets' /* | 'presentations' */ | 'other'
  titleKey:
    | 'fileCategoryDocuments'
    | 'fileCategorySheets'
    // | 'fileCategoryPresentations' // PowerPoint — temporarily disabled
    | 'fileCategoryOther'
  options: FileTypeOption[]
}

const FILE_TYPE_CATEGORIES: FileTypeCategory[] = [
  {
    id: 'documents',
    titleKey: 'fileCategoryDocuments',
    options: [
      {
        id: 'md',
        label: 'Markdown',
        ext: 'md',
        hintKey: 'fileTypeMdHint',
        accent: '#334155',
        badge: 'MD'
      },
      {
        id: 'txt',
        label: 'Text',
        ext: 'txt',
        hintKey: 'fileTypeTxtHint',
        accent: '#6b7280',
        badge: 'TXT'
      },
      {
        id: 'doc',
        label: 'Word',
        ext: 'docx',
        hintKey: 'fileTypeDocHint',
        accent: '#2b579a',
        badge: 'DOC'
      }
    ]
  },
  {
    id: 'sheets',
    titleKey: 'fileCategorySheets',
    options: [
      {
        id: 'sheet',
        label: 'CSV',
        ext: 'csv',
        hintKey: 'fileTypeCsvHint',
        accent: '#0f766e',
        badge: 'CSV'
      },
      {
        id: 'excel',
        label: 'Excel',
        ext: 'xlsx',
        hintKey: 'fileTypeExcelHint',
        accent: '#217346',
        badge: 'XLS'
      }
    ]
  },
  // PowerPoint create option — temporarily disabled; implementation kept. See docs/powerpoint.md
  // {
  //   id: 'presentations',
  //   titleKey: 'fileCategoryPresentations',
  //   options: [
  //     {
  //       id: 'ppt',
  //       label: 'PowerPoint',
  //       ext: 'pptx',
  //       hintKey: 'fileTypePptHint',
  //       accent: '#c43e1c',
  //       badge: 'PPT'
  //     }
  //   ]
  // },
  {
    id: 'other',
    titleKey: 'fileCategoryOther',
    options: [
      {
        id: 'custom',
        label: 'Custom',
        ext: '',
        hintKey: 'fileTypeCustomHint',
        accent: '#7c3aed',
        badge: '…'
      }
    ]
  }
]

const FILE_TYPE_OPTIONS = FILE_TYPE_CATEGORIES.flatMap((c) => c.options)

function FileGlyphShell({
  gradientId,
  from,
  to,
  children
}: {
  gradientId: string
  from: string
  to: string
  children: ReactNode
}): JSX.Element {
  return (
    <svg width="40" height="44" viewBox="0 0 40 44" aria-hidden className="new-file-type-icon">
      <defs>
        <linearGradient id={gradientId} x1="8" y1="2" x2="32" y2="42" gradientUnits="userSpaceOnUse">
          <stop stopColor={from} />
          <stop offset="1" stopColor={to} />
        </linearGradient>
        <filter id={`${gradientId}-shadow`} x="-20%" y="-10%" width="140%" height="140%">
          <feDropShadow dx="0" dy="1.2" stdDeviation="1.1" floodColor="#0f172a" floodOpacity="0.22" />
        </filter>
      </defs>
      <g filter={`url(#${gradientId}-shadow)`}>
        <path
          d="M8.2 1.8h16.6L33.8 11V38.2A3 3 0 0 1 30.8 41.2H9.2A3 3 0 0 1 6.2 38.2V4.8A3 3 0 0 1 9.2 1.8h-1Z"
          fill={`url(#${gradientId})`}
        />
        <path d="M24.8 1.8V9.4a1.6 1.6 0 0 0 1.6 1.6h7.4L24.8 1.8Z" fill="rgba(255,255,255,0.38)" />
        <path
          d="M8.2 1.8h16.6L33.8 11V38.2A3 3 0 0 1 30.8 41.2H9.2A3 3 0 0 1 6.2 38.2V4.8A3 3 0 0 1 9.2 1.8h-1Z"
          fill="none"
          stroke="rgba(255,255,255,0.18)"
          strokeWidth="0.75"
        />
        <rect x="9.4" y="16.4" width="21.2" height="18.4" rx="3" fill="rgba(255,255,255,0.97)" />
        {children}
      </g>
    </svg>
  )
}

function MarkdownTypeIcon(): JSX.Element {
  return (
    <FileGlyphShell gradientId="nf-md" from="#64748b" to="#1e293b">
      {/* Classic Markdown mark: M + ↓ */}
      <path
        fill="#0f172a"
        d="M11.4 30.8V18.6h2.7l2.95 7.55 2.95-7.55h2.7v12.2h-2.35V21.35l-2.55 6.55h-1.5l-2.55-6.55V30.8H11.4Zm15.95 0-4.7-4.85h2.55V18.6h2.95v7.35h2.55l-3.35 4.85Z"
      />
    </FileGlyphShell>
  )
}

function WordTypeIcon(): JSX.Element {
  return (
    <FileGlyphShell gradientId="nf-word" from="#4b8fd9" to="#1f4e8c">
      <path
        d="M12.1 19.4h2.55l1.7 8.35 2.05-8.35h2.35l2.05 8.35 1.7-8.35H27l-2.85 11h-2.55l-2.05-8.05-2.05 8.05h-2.55l-2.85-11Z"
        fill="#1f4e8c"
      />
    </FileGlyphShell>
  )
}

function TextTypeIcon(): JSX.Element {
  return (
    <FileGlyphShell gradientId="nf-txt" from="#9ca3af" to="#4b5563">
      <path
        d="M12.2 20.6h15.6M12.2 24.8h15.6M12.2 29h10.4"
        stroke="#4b5563"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </FileGlyphShell>
  )
}

function CsvTypeIcon(): JSX.Element {
  return (
    <FileGlyphShell gradientId="nf-csv" from="#14b8a6" to="#0f766e">
      <rect x="11.2" y="18.4" width="17.6" height="14.4" rx="1.6" fill="#ecfdf5" />
      <path
        d="M11.2 23.2h17.6M11.2 27.8h17.6M17.1 18.4v14.4M23 18.4v14.4"
        stroke="#0f766e"
        strokeWidth="1.35"
      />
      <rect x="11.2" y="18.4" width="5.9" height="4.8" fill="#99f6e4" />
    </FileGlyphShell>
  )
}

function ExcelTypeIcon(): JSX.Element {
  return (
    <FileGlyphShell gradientId="nf-excel" from="#33a06f" to="#146c43">
      <path
        d="M14.2 19.6h3.1l1.95 3.85 1.95-3.85h3.1l-3.55 5.55 3.7 5.85h-3.2l-2-3.95-2 3.95h-3.2l3.7-5.85-3.55-5.55Z"
        fill="#146c43"
      />
    </FileGlyphShell>
  )
}

// PowerPoint — temporarily disabled; see docs/powerpoint.md
// function PptTypeIcon(): JSX.Element {
//   return (
//     <FileGlyphShell gradientId="nf-ppt" from="#f97316" to="#c2410c">
//       <path
//         d="M13.2 19.4h6.2c2.85 0 4.7 1.7 4.7 4.15 0 2.5-1.9 4.25-4.85 4.25h-3.4V31h-2.65V19.4Zm2.65 6.2h3.2c1.45 0 2.3-.8 2.3-2.05s-.85-2-2.25-2h-3.25v4.05Z"
//         fill="#9a3412"
//       />
//     </FileGlyphShell>
//   )
// }

function CustomTypeIcon(): JSX.Element {
  return (
    <FileGlyphShell gradientId="nf-custom" from="#a78bfa" to="#6d28d9">
      <path
        d="M20 20.2v9.6M15.2 25h9.6"
        stroke="#6d28d9"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </FileGlyphShell>
  )
}

function TypeGlyph({ option }: { option: FileTypeOption }): JSX.Element {
  let icon: JSX.Element
  switch (option.id) {
    case 'md':
      icon = <MarkdownTypeIcon />
      break
    case 'doc':
      icon = <WordTypeIcon />
      break
    case 'txt':
      icon = <TextTypeIcon />
      break
    case 'sheet':
      icon = <CsvTypeIcon />
      break
    case 'excel':
      icon = <ExcelTypeIcon />
      break
    // case 'ppt':
    //   icon = <PptTypeIcon />
    //   break
    case 'custom':
      icon = <CustomTypeIcon />
      break
    default:
      icon = <TextTypeIcon />
  }
  return <span className="new-file-type-glyph">{icon}</span>
}

function FileIcon({ name }: { name: string }): JSX.Element {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  const props = { size: 16, strokeWidth: 1.6, className: 'shrink-0' as const }
  if (ext === 'md' || ext === 'markdown') return <FileText {...props} className="shrink-0 text-accent" />
  if (ext === 'docx' || ext === 'doc')
    return <FileType {...props} className="shrink-0 text-[#2b579a]" />
  if (ext === 'xlsx' || ext === 'csv' || ext === 'sheet')
    return <Table2 {...props} className="shrink-0 text-success" />
  // PowerPoint — temporarily disabled; see docs/powerpoint.md
  // if (ext === 'pptx' || ext === 'ppt')
  //   return <Presentation {...props} className="shrink-0 text-[#c43e1c]" />
  if (ext === 'pdf') return <File {...props} className="shrink-0 text-danger" />
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext))
    return <File {...props} className="shrink-0 text-warning" />
  return <File {...props} className="shrink-0 text-fg-muted" />
}

function HighlightPreview({
  preview,
  matchStart,
  matchLength
}: {
  preview: string
  matchStart: number
  matchLength: number
}): JSX.Element {
  const start = Math.max(0, Math.min(matchStart, preview.length))
  const end = Math.max(start, Math.min(start + matchLength, preview.length))
  return (
    <span className="truncate font-mono text-[12px] text-fg-secondary">
      {preview.slice(0, start)}
      <mark className="search-hit">{preview.slice(start, end)}</mark>
      {preview.slice(end)}
    </span>
  )
}

function TreeNode({
  entry,
  depth,
  collapseKey
}: {
  entry: FsEntry
  depth: number
  collapseKey: number
}): JSX.Element {
  const [open, setOpen] = useState(depth < 2)
  const [dropOver, setDropOver] = useState(false)
  const openFile = useAppStore((s) => s.openFile)
  const activePath = useAppStore((s) => s.activePath)
  const explorerAnchor = useAppStore((s) => s.explorerAnchor)
  const setExplorerAnchor = useAppStore((s) => s.setExplorerAnchor)
  const actionsRef = useRef<EntryActionsHandle>(null)
  const { draggingPath, setDraggingPath, requestMove } = useExplorerDnD()
  const anchored = explorerAnchor?.path === entry.path

  useEffect(() => {
    if (collapseKey === 0) return
    setOpen(false)
  }, [collapseKey])

  const onContextMenu = (e: ReactMouseEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    actionsRef.current?.openAt(e.clientX, e.clientY)
  }

  const onDragStart = (e: ReactDragEvent): void => {
    e.dataTransfer.setData(DND_MIME, entry.path)
    e.dataTransfer.setData('text/plain', entry.path)
    e.dataTransfer.effectAllowed = 'copyMove'
    setDraggingPath(entry.path)
  }

  const onDragEnd = (): void => {
    setDraggingPath(null)
    setDropOver(false)
  }

  const onDragOverFolder = (e: ReactDragEvent): void => {
    const from = draggingPath
    if (!from || isInvalidDrop(from, entry.path)) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
    setDropOver(true)
  }

  const onDropFolder = (e: ReactDragEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    setDropOver(false)
    const from = e.dataTransfer.getData(DND_MIME) || e.dataTransfer.getData('text/plain')
    if (!from || isInvalidDrop(from, entry.path)) return
    const fromName = from.split(/[/\\]/).pop() ?? from
    requestMove(from, fromName, entry.path, entry.name)
    setDraggingPath(null)
  }

  if (entry.isDirectory) {
    return (
      <div>
        <div
          className={clsx(
            'tree-row group',
            anchored && 'anchored',
            dropOver && 'drop-target',
            draggingPath === entry.path && 'dragging'
          )}
          style={{ paddingLeft: 8 + depth * 12 }}
          draggable
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onDragOver={onDragOverFolder}
          onDragLeave={() => setDropOver(false)}
          onDrop={onDropFolder}
          onContextMenu={onContextMenu}
        >
          <button
            className="tree-item tree-item-main"
            onClick={() => {
              setExplorerAnchor(entry.path, true)
              setOpen((v) => !v)
            }}
          >
            <ChevronRight
              size={14}
              strokeWidth={2}
              className={clsx('shrink-0 text-fg-muted transition-transform', open && 'rotate-90')}
            />
            {open ? (
              <FolderOpen size={16} strokeWidth={1.5} className="shrink-0 text-[#dcb67a]" />
            ) : (
              <Folder size={16} strokeWidth={1.5} className="shrink-0 text-[#dcb67a]" />
            )}
            <span className="truncate">{entry.name}</span>
          </button>
          <EntryActions ref={actionsRef} entry={entry} />
        </div>
        {open
          ? entry.children?.map((child) => (
              <TreeNode
                key={child.path}
                entry={child}
                depth={depth + 1}
                collapseKey={collapseKey}
              />
            ))
          : null}
      </div>
    )
  }

  const active = activePath === entry.path

  return (
    <div
      className={clsx(
        'tree-row group',
        (active || anchored) && 'active',
        anchored && 'anchored',
        draggingPath === entry.path && 'dragging'
      )}
      style={{ paddingLeft: 22 + depth * 12 }}
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onContextMenu={onContextMenu}
    >
      <button
        className="tree-item tree-item-main"
        onClick={() => {
          setExplorerAnchor(entry.path, false)
          void openFile(entry.path)
        }}
      >
        <FileIcon name={entry.name} />
        <span className="truncate">{entry.name}</span>
      </button>
      <EntryActions ref={actionsRef} entry={entry} />
    </div>
  )
}

function createTargetLabel(
  projectPath: string,
  projectName: string,
  targetDir: string | null
): string {
  if (!targetDir || targetDir === projectPath) return projectName
  const rel = targetDir
    .slice(projectPath.length)
    .replace(/^[/\\]/, '')
    .split(/[/\\]/)
    .join('/')
  return rel || projectName
}

function NewFileDialog({
  open,
  onClose,
  onCreate,
  targetLabel
}: {
  open: boolean
  onClose: () => void
  onCreate: (fileName: string) => Promise<string | null>
  targetLabel: string
}): JSX.Element | null {
  const { t } = useTranslation()
  const [typeId, setTypeId] = useState<FileTypeId>('md')
  const [baseName, setBaseName] = useState('untitled')
  const [customExt, setCustomExt] = useState('py')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setTypeId('md')
    setBaseName('untitled')
    setCustomExt('py')
    setError(null)
    setBusy(false)
    const id = window.setTimeout(() => nameRef.current?.focus(), 30)
    return () => window.clearTimeout(id)
  }, [open])

  if (!open) return null

  const selected = FILE_TYPE_OPTIONS.find((o) => o.id === typeId) ?? FILE_TYPE_OPTIONS[0]
  const extension =
    typeId === 'custom'
      ? customExt.replace(/^\./, '').trim() || 'txt'
      : selected.ext
  const fileName = `${baseName.trim() || 'untitled'}.${extension}`

  const submit = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const err = await onCreate(fileName)
    setBusy(false)
    if (err) setError(err)
    else onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="new-file-modal w-full max-w-2xl rounded-[var(--radius-panel)] border border-border-subtle bg-elevated shadow-float">
        <div className="flex items-center justify-between border-b border-border-subtle px-5 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-fg">{t('newFile')}</h3>
            <p className="mt-0.5 text-[11px] text-fg-muted">
              {t('createIn')} <span className="text-fg-secondary">{targetLabel}</span>
            </p>
          </div>
          <Button size="icon" variant="ghost" onClick={onClose} title={t('cancel')}>
            <X size={16} />
          </Button>
        </div>

        <div className="space-y-4 px-5 py-4">
          {FILE_TYPE_CATEGORIES.map((category) => (
            <div key={category.id}>
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-muted">
                {t(category.titleKey)}
              </div>
              <div
                className={clsx(
                  'grid gap-2',
                  category.options.length >= 3
                    ? 'grid-cols-3'
                    : category.options.length === 2
                      ? 'grid-cols-2'
                      : 'grid-cols-1'
                )}
              >
                {category.options.map((option) => {
                  const selectedType = typeId === option.id
                  return (
                    <button
                      key={option.id}
                      type="button"
                      className={clsx('new-file-type-card', selectedType && 'selected')}
                      style={
                        selectedType
                          ? {
                              borderColor: `color-mix(in srgb, ${option.accent} 55%, var(--border-subtle))`,
                              boxShadow: `0 0 0 3px color-mix(in srgb, ${option.accent} 16%, transparent)`
                            }
                          : undefined
                      }
                      onClick={() => setTypeId(option.id)}
                    >
                      <TypeGlyph option={option} />
                      <div className="min-w-0 flex-1 text-left">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[13px] font-semibold text-fg">
                            {option.label}
                          </span>
                          <span
                            className="new-file-type-badge"
                            style={{
                              color: option.accent,
                              background: `color-mix(in srgb, ${option.accent} 12%, transparent)`
                            }}
                          >
                            {option.badge}
                          </span>
                        </div>
                        <div className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-fg-muted">
                          {t(option.hintKey)}
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          ))}

          <div className="grid gap-3 border-t border-border-subtle pt-4">
            <div>
              <label
                className="mb-1.5 block text-xs font-medium text-fg-muted"
                htmlFor="new-file-name"
              >
                {t('fileName')}
              </label>
              <div className="flex items-center gap-2">
                <Input
                  id="new-file-name"
                  ref={nameRef}
                  value={baseName}
                  onChange={(e) => setBaseName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void submit()
                    if (e.key === 'Escape') onClose()
                  }}
                />
                {typeId === 'custom' ? (
                  <div className="flex w-[88px] shrink-0 items-center gap-1">
                    <span className="text-xs text-fg-muted">.</span>
                    <Input
                      id="custom-ext"
                      value={customExt}
                      placeholder="py"
                      onChange={(e) => setCustomExt(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void submit()
                        if (e.key === 'Escape') onClose()
                      }}
                    />
                  </div>
                ) : (
                  <span className="shrink-0 rounded-md bg-subtle px-2 py-2 font-mono text-xs text-fg-secondary">
                    .{extension}
                  </span>
                )}
              </div>
            </div>

            <div className="new-file-preview">
              <span className="text-fg-muted">{t('willCreate')}</span>
              <span className="font-medium text-fg">{fileName}</span>
            </div>

            {error ? (
              <div className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
                {error}
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-border-subtle px-5 py-3">
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void submit()}>
            {t('create')}
          </Button>
        </div>
      </div>
    </div>
  )
}

function NewFolderDialog({
  open,
  onClose,
  onCreate,
  targetLabel
}: {
  open: boolean
  onClose: () => void
  onCreate: (folderName: string) => Promise<string | null>
  targetLabel: string
}): JSX.Element | null {
  const { t } = useTranslation()
  const [name, setName] = useState('notes')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setName('notes')
    setError(null)
    setBusy(false)
    const id = window.setTimeout(() => {
      nameRef.current?.focus()
      nameRef.current?.select()
    }, 30)
    return () => window.clearTimeout(id)
  }, [open])

  if (!open) return null

  const folderName = name.trim()
  const canCreate = folderName.length > 0 && !/[\\/]/.test(folderName)

  const submit = async (): Promise<void> => {
    if (!canCreate || busy) return
    setBusy(true)
    setError(null)
    const err = await onCreate(folderName)
    setBusy(false)
    if (err) setError(err)
    else onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-sm rounded-[var(--radius-panel)] border border-border-subtle bg-elevated shadow-float">
        <div className="flex items-center justify-between border-b border-border-subtle px-4 py-3">
          <h3 className="text-sm font-semibold text-fg">{t('newFolder')}</h3>
          <Button size="icon" variant="ghost" onClick={onClose} title={t('cancel')}>
            <X size={16} />
          </Button>
        </div>

        <div className="space-y-3 p-4">
          <div>
            <label
              className="mb-1.5 block text-xs font-medium text-fg-muted"
              htmlFor="new-folder-name"
            >
              {t('folderName')}
            </label>
            <Input
              id="new-folder-name"
              ref={nameRef}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submit()
                if (e.key === 'Escape') onClose()
              }}
            />
          </div>
          <div className="rounded-lg bg-subtle px-3 py-2 text-xs text-fg-muted">
            {t('willCreate')}: <span className="font-medium text-fg">{folderName || '—'}</span>
            <div className="mt-1">
              {t('createIn')}: <span className="font-medium text-fg">{targetLabel}</span>
            </div>
          </div>
          {error ? (
            <div className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
              {error}
            </div>
          ) : null}
        </div>

        <div className="flex justify-end gap-2 border-t border-border-subtle px-4 py-3">
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={!canCreate || busy}
            onClick={() => void submit()}
          >
            {t('create')}
          </Button>
        </div>
      </div>
    </div>
  )
}

function SearchResultGroup({
  result,
  query
}: {
  result: FileSearchResult
  query: string
}): JSX.Element {
  const [open, setOpen] = useState(true)
  const openFile = useAppStore((s) => s.openFile)
  const activePath = useAppStore((s) => s.activePath)
  const matchCount = result.matches.length || (result.filenameMatch ? 1 : 0)

  const openMatch = (match?: SearchMatch): void => {
    void openFile(result.path)
    // Line navigation can be wired to the editor later; open file for now.
    void match
  }

  return (
    <div className="mb-1">
      <button
        className={clsx('tree-item pr-2', activePath === result.path && 'active')}
        onClick={() => setOpen((v) => !v)}
      >
        <ChevronRight
          size={14}
          strokeWidth={2}
          className={clsx('shrink-0 text-fg-muted transition-transform', open && 'rotate-90')}
        />
        <FileIcon name={result.name} />
        <span className="min-w-0 flex-1 truncate text-left" title={result.relativePath}>
          {result.name}
        </span>
        <span className="shrink-0 text-[11px] text-fg-muted">{matchCount}</span>
      </button>
      {open ? (
        <div className="pb-1">
          <button
            className="mb-0.5 w-full truncate px-2 pl-8 text-left text-[11px] text-fg-muted hover:text-fg-secondary"
            title={result.relativePath}
            onClick={() => openMatch()}
          >
            {result.relativePath}
          </button>
          {result.matches.length > 0
            ? result.matches.map((match, index) => (
                <button
                  key={`${result.path}-${match.line}-${match.column}-${index}`}
                  className="search-result-line"
                  onClick={() => openMatch(match)}
                  title={`Line ${match.line}`}
                >
                  <span className="search-result-line-no">{match.line}</span>
                  <HighlightPreview
                    preview={match.preview}
                    matchStart={match.matchStart}
                    matchLength={match.matchLength}
                  />
                </button>
              ))
            : result.filenameMatch ? (
                <button className="search-result-line" onClick={() => openMatch()}>
                  <span className="search-result-line-no">·</span>
                  <span className="truncate text-[12px] text-fg-secondary">
                    Filename match for “{query}”
                  </span>
                </button>
              ) : null}
        </div>
      ) : null}
    </div>
  )
}

function FilesPanel(): JSX.Element {
  const { t } = useTranslation()
  const project = useAppStore((s) => s.project)
  const tree = useAppStore((s) => s.tree)
  const createFile = useAppStore((s) => s.createFile)
  const createFolder = useAppStore((s) => s.createFolder)
  const refreshTree = useAppStore((s) => s.refreshTree)
  const openProjectPath = useAppStore((s) => s.openProjectPath)
  const moveEntry = useAppStore((s) => s.moveEntry)
  const setExplorerAnchor = useAppStore((s) => s.setExplorerAnchor)
  const getCreateTargetDir = useAppStore((s) => s.getCreateTargetDir)
  const explorerAnchor = useAppStore((s) => s.explorerAnchor)
  const [collapseKey, setCollapseKey] = useState(0)
  const [newFileOpen, setNewFileOpen] = useState(false)
  const [newFolderOpen, setNewFolderOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [draggingPath, setDraggingPath] = useState<string | null>(null)
  const [pendingMove, setPendingMove] = useState<PendingMove | null>(null)
  const [rootDropOver, setRootDropOver] = useState(false)

  const targetDir = getCreateTargetDir()
  const targetLabel = project
    ? createTargetLabel(project.path, project.name, targetDir)
    : '—'

  const requestMove = useCallback(
    (fromPath: string, fromName: string, toDir: string, toName: string) => {
      if (!project || isInvalidDrop(fromPath, toDir)) return
      setPendingMove({ fromPath, fromName, toDir, toName })
    },
    [project]
  )

  const dndValue = useMemo<DragCtx>(
    () => ({ draggingPath, setDraggingPath, requestMove }),
    [draggingPath, requestMove]
  )

  const onRefresh = async (): Promise<void> => {
    setBusy(true)
    try {
      await refreshTree()
    } finally {
      setBusy(false)
    }
  }

  const onRootDragOver = (e: ReactDragEvent): void => {
    if (!project || !draggingPath) return
    if (isInvalidDrop(draggingPath, project.path)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    setRootDropOver(true)
  }

  const onRootDrop = (e: ReactDragEvent): void => {
    e.preventDefault()
    setRootDropOver(false)
    if (!project) return
    const from = e.dataTransfer.getData(DND_MIME) || e.dataTransfer.getData('text/plain')
    if (!from || isInvalidDrop(from, project.path)) return
    const fromName = from.split(/[/\\]/).pop() ?? from
    requestMove(from, fromName, project.path, project.name)
    setDraggingPath(null)
  }

  return (
    <ExplorerDnDContext.Provider value={dndValue}>
      <div
        className={clsx(
          'explorer-root-row group',
          rootDropOver && 'drop-target',
          project && explorerAnchor?.path === project.path && 'anchored'
        )}
        onDragOver={onRootDragOver}
        onDragLeave={() => setRootDropOver(false)}
        onDrop={onRootDrop}
      >
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-1 text-left"
          title={project?.path}
          onClick={() => {
            if (project) setExplorerAnchor(project.path, true)
          }}
        >
          <span className="truncate text-[11px] font-semibold uppercase tracking-[0.06em] text-fg">
            {project?.name}
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-0.5 opacity-70 transition-opacity group-hover:opacity-100">
          <Tooltip label={t('newFile')} align="end">
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              aria-label={t('newFile')}
              onClick={(e) => {
                e.stopPropagation()
                setNewFileOpen(true)
              }}
            >
              <FilePlus size={14} strokeWidth={1.8} />
            </Button>
          </Tooltip>
          <Tooltip label={t('newFolder')} align="end">
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              aria-label={t('newFolder')}
              onClick={(e) => {
                e.stopPropagation()
                setNewFolderOpen(true)
              }}
            >
              <FolderPlus size={14} strokeWidth={1.8} />
            </Button>
          </Tooltip>
          <Tooltip label={t('refreshExplorer')} align="end">
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              aria-label={t('refreshExplorer')}
              onClick={(e) => {
                e.stopPropagation()
                void onRefresh()
              }}
            >
              <RefreshCw size={14} strokeWidth={1.8} className={clsx(busy && 'animate-spin')} />
            </Button>
          </Tooltip>
          <Tooltip label={t('collapseAll')} align="end">
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              aria-label={t('collapseAll')}
              onClick={(e) => {
                e.stopPropagation()
                setCollapseKey((k) => k + 1)
              }}
            >
              <ChevronDown size={14} strokeWidth={1.8} />
            </Button>
          </Tooltip>
        </div>
      </div>

      <div className="scrollbar-thin min-h-0 flex-1 overflow-auto px-1 pb-2">
        {tree.map((entry) => (
          <TreeNode key={entry.path} entry={entry} depth={0} collapseKey={collapseKey} />
        ))}
        {tree.length === 0 ? (
          <p className="px-3 py-4 text-xs text-fg-muted">{t('emptyFolder')}</p>
        ) : null}
      </div>

      <button
        className="truncate border-t border-border-subtle px-3 py-2 text-left text-[11px] text-fg-muted hover:bg-hover hover:text-fg-secondary"
        title={project?.path}
        onClick={async () => {
          const folder = await window.docspace.selectFolder()
          if (folder) await openProjectPath(folder)
        }}
      >
        {project?.path}
      </button>

      <NewFileDialog
        open={newFileOpen}
        targetLabel={targetLabel}
        onClose={() => setNewFileOpen(false)}
        onCreate={(fileName) => createFile(fileName)}
      />
      <NewFolderDialog
        open={newFolderOpen}
        targetLabel={targetLabel}
        onClose={() => setNewFolderOpen(false)}
        onCreate={(folderName) => createFolder(folderName)}
      />
      {pendingMove ? (
        <MoveConfirmDialog
          pending={pendingMove}
          onCancel={() => setPendingMove(null)}
          onConfirm={() => {
            const move = pendingMove
            setPendingMove(null)
            void moveEntry(move.fromPath, move.toDir)
          }}
        />
      ) : null}
    </ExplorerDnDContext.Provider>
  )
}

function SearchPanel(): JSX.Element {
  const { t } = useTranslation()
  const searchQuery = useAppStore((s) => s.searchQuery)
  const searchResults = useAppStore((s) => s.searchResults)
  const search = useAppStore((s) => s.search)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const stats = useMemo(() => {
    const files = searchResults.length
    const hits = searchResults.reduce(
      (sum, r) => sum + (r.matches.length || (r.filenameMatch ? 1 : 0)),
      0
    )
    return { files, hits }
  }, [searchResults])

  return (
    <>
      <div className="space-y-2 border-b border-border-subtle px-2 py-2">
        <input
          ref={inputRef}
          id="file-search"
          className="panel-search"
          placeholder={t('searchInFiles')}
          value={searchQuery}
          onChange={(e) => void search(e.target.value)}
        />
        {searchQuery.trim() ? (
          <div className="px-1 text-[11px] text-fg-muted">
            {stats.hits} {t('resultsIn')} {stats.files} {t('files')}
          </div>
        ) : (
          <div className="px-1 text-[11px] text-fg-muted">{t('searchHint')}</div>
        )}
      </div>

      <div className="scrollbar-thin min-h-0 flex-1 overflow-auto px-1 py-1">
        {searchQuery.trim() && searchResults.length === 0 ? (
          <p className="px-3 py-4 text-xs text-fg-muted">{t('noSearchResults')}</p>
        ) : null}
        {searchResults.map((result) => (
          <SearchResultGroup key={result.path} result={result} query={searchQuery.trim()} />
        ))}
      </div>
    </>
  )
}

export function FileExplorer(): JSX.Element {
  const { t } = useTranslation()
  const explorerMode = useAppStore((s) => s.explorerMode)

  return (
    <div className="flex h-full flex-col">
      <div className="panel-header">
        <span>{explorerMode === 'files' ? t('explorer') : t('search')}</span>
      </div>
      {explorerMode === 'files' ? <FilesPanel /> : <SearchPanel />}
    </div>
  )
}
