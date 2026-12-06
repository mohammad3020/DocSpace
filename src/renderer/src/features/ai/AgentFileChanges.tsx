import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ChevronDown,
  ChevronRight,
  FilePlus2,
  FilePenLine,
  FileX2,
  FolderPlus
} from 'lucide-react'
import clsx from 'clsx'
import type { ChangeSet, FileChange } from '@shared/types'
import { useAppStore } from '../../stores/app-store'
import { Button } from '../../shared/ui'

function joinProjectPath(projectPath: string, relativePath: string): string {
  const rel = relativePath.replace(/^[/\\]+/, '')
  const sep = projectPath.includes('\\') ? '\\' : '/'
  return `${projectPath.replace(/[/\\]+$/, '')}${sep}${rel.split(/[/\\]/).join(sep)}`
}

function changeAbsolutePath(projectPath: string, change: FileChange): string {
  const rel =
    change.operation === 'rename' || change.operation === 'move'
      ? change.toPath || change.path
      : change.path
  return joinProjectPath(projectPath, rel)
}

function changeKey(change: FileChange): string {
  if (change.operation === 'rename' || change.operation === 'move') {
    return (change.toPath || change.path).replace(/\\/g, '/')
  }
  return change.path.replace(/\\/g, '/')
}

function opMeta(operation: FileChange['operation']): {
  letter: string
  className: string
  Icon: typeof FilePenLine
} {
  switch (operation) {
    case 'create':
      return { letter: 'A', className: 'op-add', Icon: FilePlus2 }
    case 'mkdir':
      return { letter: 'F', className: 'op-add', Icon: FolderPlus }
    case 'delete':
      return { letter: 'D', className: 'op-del', Icon: FileX2 }
    default:
      return { letter: 'M', className: 'op-mod', Icon: FilePenLine }
  }
}

function fileLabel(change: FileChange): string {
  if (change.operation === 'rename' || change.operation === 'move') {
    return `${change.path} → ${change.toPath ?? ''}`
  }
  return change.path
}

/** Flatten proposed change sets into unique paths (last write wins). */
function uniqueChanges(changeSets: ChangeSet[]): FileChange[] {
  const map = new Map<string, FileChange>()
  const ordered = [...changeSets].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  for (const cs of ordered) {
    for (const change of cs.changes) {
      map.set(changeKey(change), change)
    }
  }
  return [...map.values()]
}

function UndoAllConfirm({
  count,
  onClose,
  onConfirm
}: {
  count: number
  onClose: () => void
  onConfirm: () => void
}): JSX.Element {
  const { t } = useTranslation()
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-sm rounded-[var(--radius-panel)] border border-border-subtle bg-elevated shadow-float">
        <div className="border-b border-border-subtle px-4 py-3">
          <h3 className="text-sm font-semibold text-fg">{t('undoAllConfirmTitle')}</h3>
        </div>
        <div className="space-y-2 p-4 text-sm text-fg-secondary">
          <p>{t('undoAllConfirm', { count })}</p>
          <p className="text-xs text-danger">{t('undoAllConfirmWarning')}</p>
        </div>
        <div className="flex justify-end gap-2 border-t border-border-subtle px-4 py-3">
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button size="sm" variant="danger" onClick={onConfirm}>
            {t('undoAll')}
          </Button>
        </div>
      </div>
    </div>
  )
}

/** Cursor-style review bar above the prompt: N files · Keep all · Undo all. */
export function AgentReviewBar({ changeSets }: { changeSets: ChangeSet[] }): JSX.Element | null {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const [confirmUndo, setConfirmUndo] = useState(false)
  const [busy, setBusy] = useState(false)
  const project = useAppStore((s) => s.project)
  const openFile = useAppStore((s) => s.openFile)
  const keepAllPendingChangeSets = useAppStore((s) => s.keepAllPendingChangeSets)
  const rejectAllPendingChangeSets = useAppStore((s) => s.rejectAllPendingChangeSets)

  const changes = useMemo(() => uniqueChanges(changeSets), [changeSets])
  const count = changes.length
  const changeSetIds = useMemo(() => changeSets.map((cs) => cs.id), [changeSets])

  if (count === 0) return null

  const title = count === 1 ? t('agentFilesChangedOne') : t('agentFilesChanged', { count })

  const openChange = (change: FileChange): void => {
    if (!project || change.operation === 'delete' || change.operation === 'mkdir') return
    void openFile(changeAbsolutePath(project.path, change))
  }

  const onKeepAll = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      await keepAllPendingChangeSets(changeSetIds)
      setExpanded(false)
    } finally {
      setBusy(false)
    }
  }

  const onUndoAll = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setConfirmUndo(false)
    try {
      await rejectAllPendingChangeSets(changeSetIds)
      setExpanded(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className={clsx('agent-review-bar', expanded && 'expanded')}>
        <div className="agent-review-bar-row">
          <button
            type="button"
            className="agent-review-toggle"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
          >
            {expanded ? (
              <ChevronDown size={14} strokeWidth={2} />
            ) : (
              <ChevronRight size={14} strokeWidth={2} />
            )}
            <span className="agent-review-count">{count}</span>
            <span className="agent-review-title">{title}</span>
          </button>

          <div className="agent-review-actions">
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => setConfirmUndo(true)}
            >
              {t('undoAll')}
            </Button>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void onKeepAll()}>
              {t('keepAll')}
            </Button>
          </div>
        </div>

        <div className={clsx('agent-review-panel', expanded && 'open')}>
          <ul className="agent-review-list">
            {changes.map((change, idx) => {
              const meta = opMeta(change.operation)
              const clickable =
                change.operation !== 'delete' &&
                change.operation !== 'mkdir' &&
                !!project
              return (
                <li key={`${changeKey(change)}-${idx}`}>
                  <button
                    type="button"
                    className={clsx('agent-file-change-row', !clickable && 'disabled')}
                    disabled={!clickable}
                    onClick={() => openChange(change)}
                    title={fileLabel(change)}
                  >
                    <span className={clsx('agent-file-op', meta.className)}>{meta.letter}</span>
                    <meta.Icon size={13} strokeWidth={1.8} className="shrink-0 opacity-70" />
                    <span className="agent-file-path">{fileLabel(change)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      </div>

      {confirmUndo ? (
        <UndoAllConfirm
          count={count}
          onClose={() => setConfirmUndo(false)}
          onConfirm={() => void onUndoAll()}
        />
      ) : null}
    </>
  )
}
