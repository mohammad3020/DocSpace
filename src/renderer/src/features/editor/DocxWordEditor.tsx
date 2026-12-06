import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlignLeft, AlignRight } from 'lucide-react'
import { createDocument, WordEditor, type EditorHandle } from 'docx-react-viewer'
import { useAppStore } from '../../stores/app-store'
import { registerDocxWordSaver } from './docx-word-save'
import clsx from 'clsx'

type DocxStorage = {
  save: (bytes: Uint8Array) => Promise<void>
}

interface Props {
  path: string
  name: string
}

export function DocxWordEditor({ path, name }: Props): JSX.Element {
  const theme = useAppStore((s) => s.theme)
  const editorRef = useRef<EditorHandle>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [model, setModel] = useState(() => createDocument())
  const [direction, setDirection] = useState<'rtl' | 'ltr'>('ltr')
  const saveTimer = useRef<number | null>(null)
  const pathRef = useRef(path)
  pathRef.current = path
  const directionRef = useRef<'rtl' | 'ltr' | 'auto'>('auto')

  const themeMode = theme === 'system' ? 'auto' : theme

  const setTabDirty = useCallback((dirty: boolean) => {
    useAppStore.getState().setTabDirty(pathRef.current, dirty)
  }, [])

  const flushSave = useCallback(async (): Promise<void> => {
    const editor = editorRef.current
    if (!editor?.dirty) return
    const blob = await editor.save()
    const bytes = new Uint8Array(await blob.arrayBuffer())
    await window.docspace.writeBinary(pathRef.current, bytes)
    editor.markClean()
    setTabDirty(false)
  }, [setTabDirty])

  useEffect(() => {
    return registerDocxWordSaver(path, flushSave)
  }, [path, flushSave])

  const storage = useMemo<DocxStorage>(
    () => ({
      save: async (bytes: Uint8Array) => {
        await window.docspace.writeBinary(pathRef.current, bytes)
        editorRef.current?.markClean()
        setTabDirty(false)
      }
    }),
    [setTabDirty]
  )

  const loadDocument = useCallback(
    async (dir: 'rtl' | 'ltr' | 'auto') => {
      setStatus('loading')
      setError(null)
      setModel(createDocument())
      directionRef.current = dir

      if (typeof window.docspace.prepareDocx !== 'function') {
        throw new Error(
          'Word mode needs a full app restart (preload update). Quit DocSpace and run npm run dev again.'
        )
      }

      const prepared = await window.docspace.prepareDocx(path, dir)
      await new Promise((r) => requestAnimationFrame(() => r(null)))
      const editor = editorRef.current
      if (!editor) throw new Error('Word editor failed to mount')
      await editor.load(prepared.data)
      editor.markClean()
      setTabDirty(false)
      setDirection(prepared.direction)
      setStatus('ready')
    },
    [path, setTabDirty]
  )

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        await loadDocument('auto')
      } catch (err) {
        if (cancelled) return
        console.error('Word editor load failed', err)
        setError(err instanceof Error ? err.message : 'Could not open document')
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
  }, [loadDocument])

  const switchDirection = async (next: 'rtl' | 'ltr'): Promise<void> => {
    try {
      if (editorRef.current?.dirty) await flushSave()
      await loadDocument(next)
      // Persist direction-adjusted bytes so Simple/Word stay consistent.
      const blob = await editorRef.current?.save()
      if (blob) {
        const bytes = new Uint8Array(await blob.arrayBuffer())
        await window.docspace.writeBinary(path, bytes)
        editorRef.current?.markClean()
      }
    } catch (err) {
      console.error('Direction switch failed', err)
      setError(err instanceof Error ? err.message : 'Could not change text direction')
      setStatus('error')
    }
  }

  return (
    <div
      className={clsx('flex h-full min-h-0 flex-col', direction === 'rtl' && 'docx-word-rtl')}
      data-dir={direction}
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
          {direction === 'rtl'
            ? 'Persian/Arabic · use RTL for right-aligned text · complex scripts are approximate in Word mode'
            : 'Word layout · switch to RTL for Persian/Arabic'}
        </span>
      </div>

      {status === 'loading' ? (
        <div className="border-b border-border-subtle px-3 py-2 text-xs text-fg-muted">
          Opening Word editor…
        </div>
      ) : null}
      {status === 'error' ? (
        <div className="break-words p-6 text-sm text-danger [overflow-wrap:anywhere]">
          {error ?? 'Failed to open'}
        </div>
      ) : null}
      <div className="docx-word-host min-h-0 flex-1">
        <WordEditor
          ref={editorRef}
          className="docx-word-editor"
          documentModel={model}
          onDocumentChange={setModel}
          fileName={name}
          theme={themeMode}
          locale="en"
          readOnly={false}
          storage={storage}
          showToolbar
          showThumbnails={false}
          onDirtyChange={(dirty) => {
            setTabDirty(dirty)
            if (!dirty) return
            if (saveTimer.current) window.clearTimeout(saveTimer.current)
            saveTimer.current = window.setTimeout(() => {
              void flushSave().catch((err) => console.error('Word autosave failed', err))
            }, 1200)
          }}
          onDocumentError={(err) => {
            console.error(err)
            setError(err.message)
            setStatus('error')
          }}
          onFileCommand={(event) => {
            const cmd = event.detail?.command
            if (cmd === 'save' || cmd === 'saveAs' || cmd === 'open' || cmd === 'new') {
              event.preventDefault()
              if (cmd === 'save' || cmd === 'saveAs') void flushSave()
            }
          }}
        />
      </div>
    </div>
  )
}
