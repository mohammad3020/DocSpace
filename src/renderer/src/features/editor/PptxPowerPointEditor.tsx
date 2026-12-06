/**
 * PowerPoint native editor (pptx-react-viewer).
 *
 * TEMPORARILY DISABLED in the product UI — wiring is commented out in
 * DocumentEditor / FileExplorer / app-store. See docs/powerpoint.md to re-enable.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlignLeft, AlignRight } from 'lucide-react'
import {
  PowerPointViewer,
  type PowerPointViewerHandle
} from 'pptx-react-viewer'
import { useAppStore } from '../../stores/app-store'
import { registerPptxPowerPointSaver } from './pptx-powerpoint-save'
import { detectBytesDirection } from '../../lib/rtl'
import clsx from 'clsx'

type PptxStorage = {
  save: (bytes: Uint8Array, _meta?: unknown) => Promise<void>
}

interface Props {
  path: string
  name: string
  /** When false, deck opens read-only (Preview mode). */
  canEdit?: boolean
}

/** Stable identity — PowerPointViewer effects depend on this array. */
const HIDDEN_ACTIONS: Array<'share' | 'broadcast' | 'record'> = [
  'share',
  'broadcast',
  'record'
]

export function PptxPowerPointEditor({
  path,
  name,
  canEdit = true
}: Props): JSX.Element {
  const theme = useAppStore((s) => s.theme)
  const editorRef = useRef<PowerPointViewerHandle>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [content, setContent] = useState<Uint8Array | null>(null)
  const [direction, setDirection] = useState<'rtl' | 'ltr'>('ltr')
  const saveTimer = useRef<number | null>(null)
  const pathRef = useRef(path)
  pathRef.current = path
  const canEditRef = useRef(canEdit)
  canEditRef.current = canEdit
  const dirtyRef = useRef(false)
  const flushSaveRef = useRef<() => Promise<void>>(async () => undefined)

  const themeMode = theme === 'system' ? 'auto' : theme
  const defaultThemeKey = themeMode === 'dark' ? 'vermilionDark' : 'default'

  const setTabDirty = useCallback((dirty: boolean) => {
    if (dirtyRef.current === dirty) {
      const tab = useAppStore.getState().tabs.find((t) => t.path === pathRef.current)
      if (tab?.dirty === dirty) return
    }
    dirtyRef.current = dirty
    useAppStore.getState().setTabDirty(pathRef.current, dirty)
  }, [])

  const flushSave = useCallback(async (): Promise<void> => {
    const editor = editorRef.current
    if (!editor || !canEditRef.current) return
    if (!editor.isDirty() && !dirtyRef.current) return
    const snapshot = await editor.getSaveSnapshot()
    await window.docspace.writeBinary(pathRef.current, snapshot.content)
    editor.acknowledgeSave(snapshot.revision)
    setTabDirty(false)
  }, [setTabDirty])

  flushSaveRef.current = flushSave

  useEffect(() => {
    if (!canEdit) return
    return registerPptxPowerPointSaver(path, () => flushSaveRef.current())
  }, [path, canEdit])

  const storage = useMemo<PptxStorage>(
    () => ({
      save: async (bytes: Uint8Array) => {
        await window.docspace.writeBinary(pathRef.current, bytes)
        setTabDirty(false)
      }
    }),
    [setTabDirty]
  )

  const loadDeck = useCallback(
    async (dir: 'rtl' | 'ltr' | 'auto') => {
      setStatus('loading')
      setError(null)
      setContent(null)

      let bytes: Uint8Array
      let nextDir: 'rtl' | 'ltr'

      if (typeof window.docspace.preparePptx === 'function') {
        const prepared = await window.docspace.preparePptx(path, dir)
        bytes = prepared.data
        nextDir = prepared.direction
      } else {
        bytes = await window.docspace.readBinary(path)
        nextDir = dir === 'auto' || !dir ? detectBytesDirection(bytes) : dir
      }

      setContent(bytes)
      setDirection(nextDir)
      setTabDirty(false)
      setStatus('ready')
    },
    [path, setTabDirty]
  )

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        if (typeof window.docspace.readBinary !== 'function') {
          throw new Error(
            'PowerPoint mode needs a full app restart (preload update). Quit DocSpace and run npm run dev again.'
          )
        }
        await loadDeck('auto')
      } catch (err) {
        if (cancelled) return
        console.error('PowerPoint editor load failed', err)
        setError(err instanceof Error ? err.message : 'Could not open presentation')
        setStatus('error')
      }
    })()

    return () => {
      cancelled = true
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current)
        saveTimer.current = null
      }
    }
  }, [loadDeck])

  const switchDirection = async (next: 'rtl' | 'ltr'): Promise<void> => {
    try {
      if (canEditRef.current && editorRef.current?.isDirty()) await flushSave()
      await loadDeck(next)
    } catch (err) {
      console.error('Direction switch failed', err)
      setError(err instanceof Error ? err.message : 'Could not change text direction')
      setStatus('error')
    }
  }

  // PowerPointViewer puts these in effect deps — keep identities stable.
  const onOpenFile = useCallback(() => {
    /* Host owns file open via Explorer */
  }, [])

  const onLoad = useCallback(() => {
    setStatus('ready')
    setTabDirty(false)
  }, [setTabDirty])

  const onDirtyChange = useCallback(
    (dirty: boolean) => {
      if (!canEditRef.current) return
      setTabDirty(dirty)
      if (!dirty) return
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(() => {
        void flushSaveRef.current().catch((err) =>
          console.error('PowerPoint autosave failed', err)
        )
      }, 1200)
    },
    [setTabDirty]
  )

  const onError = useCallback((message: string) => {
    console.error(message)
    setError(message)
    setStatus('error')
  }, [])

  return (
    <div
      className={clsx('flex h-full min-h-0 flex-col', direction === 'rtl' && 'pptx-powerpoint-rtl')}
      data-dir={direction}
      data-office-theme={themeMode === 'auto' ? undefined : themeMode}
    >
      <div className="editor-toolbar">
        <div className="editor-mode-switch" role="group" aria-label="Text direction">
          <button
            type="button"
            className={clsx('editor-mode-btn', direction === 'rtl' && 'active')}
            title="Right to left (Persian / Arabic)"
            onClick={() => void switchDirection('rtl')}
          >
            <AlignRight size={13} strokeWidth={1.8} />
            <span>RTL</span>
          </button>
          <button
            type="button"
            className={clsx('editor-mode-btn', direction === 'ltr' && 'active')}
            title="Left to right"
            onClick={() => void switchDirection('ltr')}
          >
            <AlignLeft size={13} strokeWidth={1.8} />
            <span>LTR</span>
          </button>
        </div>
        <span className="editor-path">
          {canEdit
            ? direction === 'rtl'
              ? 'Persian/Arabic presentation layout'
              : 'PowerPoint layout'
            : 'Preview'}
        </span>
      </div>

      {status === 'loading' ? (
        <div className="border-b border-border-subtle px-3 py-2 text-xs text-fg-muted">
          Opening PowerPoint editor…
        </div>
      ) : null}
      {status === 'error' ? (
        <div className="break-words p-6 text-sm text-danger [overflow-wrap:anywhere]">
          {error ?? 'Failed to open'}
        </div>
      ) : null}
      <div className="pptx-powerpoint-host min-h-0 flex-1">
        {content ? (
          <PowerPointViewer
            ref={editorRef}
            className="pptx-powerpoint-editor"
            content={content}
            fileName={name}
            filePath={path}
            canEdit={canEdit}
            readOnly={!canEdit}
            defaultThemeKey={defaultThemeKey}
            defaultLocale="en"
            storage={canEdit ? storage : undefined}
            showToolbar
            showThumbnails
            autosave={false}
            hiddenActions={HIDDEN_ACTIONS}
            onOpenFile={onOpenFile}
            onLoad={onLoad}
            onDirtyChange={onDirtyChange}
            onError={onError}
          />
        ) : null}
      </div>
    </div>
  )
}
