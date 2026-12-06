import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlignLeft, AlignRight } from 'lucide-react'
import { SpreadsheetEditor, type EditorHandle } from '@christophervr/xlsx-react-viewer'
import { useAppStore } from '../../stores/app-store'
import { registerXlsxExcelSaver } from './xlsx-excel-save'
import { detectBytesDirection } from '../../lib/rtl'
import clsx from 'clsx'

type SheetStorage = {
  save: (bytes: Uint8Array) => Promise<void>
}

interface Props {
  path: string
  name: string
  /** When path is .csv, save as CSV bytes; otherwise .xlsx */
  format: 'csv' | 'xlsx'
}

export function SpreadsheetExcelEditor({ path, name, format }: Props): JSX.Element {
  const theme = useAppStore((s) => s.theme)
  const editorRef = useRef<EditorHandle>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [direction, setDirection] = useState<'rtl' | 'ltr'>('ltr')
  const saveTimer = useRef<number | null>(null)
  const pathRef = useRef(path)
  pathRef.current = path
  const formatRef = useRef(format)
  formatRef.current = format
  const directionRef = useRef<'rtl' | 'ltr' | 'auto'>('auto')

  const themeMode = theme === 'system' ? 'auto' : theme

  const setTabDirty = useCallback((dirty: boolean) => {
    useAppStore.getState().setTabDirty(pathRef.current, dirty)
  }, [])

  const flushSave = useCallback(async (): Promise<void> => {
    const editor = editorRef.current
    if (!editor?.dirty) return
    const bytes =
      formatRef.current === 'csv'
        ? await editor.saveBytes('csv')
        : new Uint8Array(await (await editor.save()).arrayBuffer())
    await window.docspace.writeBinary(pathRef.current, bytes)
    editor.markClean()
    setTabDirty(false)
  }, [setTabDirty])

  useEffect(() => {
    return registerXlsxExcelSaver(path, flushSave)
  }, [path, flushSave])

  const storage = useMemo<SheetStorage>(
    () => ({
      save: async (bytes: Uint8Array) => {
        // Host storage always gets xlsx from the editor's File > Save;
        // for .csv paths re-export CSV so disk format stays correct.
        if (formatRef.current === 'csv') {
          const csvBytes = await editorRef.current?.saveBytes('csv')
          if (csvBytes) {
            await window.docspace.writeBinary(pathRef.current, csvBytes)
          } else {
            await window.docspace.writeBinary(pathRef.current, bytes)
          }
        } else {
          await window.docspace.writeBinary(pathRef.current, bytes)
        }
        editorRef.current?.markClean()
        setTabDirty(false)
      }
    }),
    [setTabDirty]
  )

  const loadWorkbook = useCallback(
    async (dir: 'rtl' | 'ltr' | 'auto') => {
      setStatus('loading')
      setError(null)
      directionRef.current = dir

      let bytes: Uint8Array
      let nextDir: 'rtl' | 'ltr'

      if (formatRef.current === 'xlsx' && typeof window.docspace.prepareXlsx === 'function') {
        const prepared = await window.docspace.prepareXlsx(path, dir)
        bytes = prepared.data
        nextDir = prepared.direction
      } else {
        bytes = await window.docspace.readBinary(path)
        nextDir = dir === 'auto' || !dir ? detectBytesDirection(bytes) : dir
      }

      await new Promise((r) => requestAnimationFrame(() => r(null)))
      const editor = editorRef.current
      if (!editor) throw new Error('Excel editor failed to mount')
      await editor.load(bytes, name)
      editor.markClean()
      setTabDirty(false)
      setDirection(nextDir)
      setStatus('ready')
    },
    [path, name, setTabDirty]
  )

  useEffect(() => {
    let cancelled = false
    setStatus('loading')
    setError(null)

    void (async () => {
      try {
        if (typeof window.docspace.readBinary !== 'function') {
          throw new Error(
            'Excel mode needs a full app restart (preload update). Quit DocSpace and run npm run dev again.'
          )
        }
        await loadWorkbook('auto')
      } catch (err) {
        if (cancelled) return
        console.error('Excel editor load failed', err)
        setError(err instanceof Error ? err.message : 'Could not open spreadsheet')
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
  }, [loadWorkbook])

  const switchDirection = async (next: 'rtl' | 'ltr'): Promise<void> => {
    try {
      if (editorRef.current?.dirty) await flushSave()
      await loadWorkbook(next)
      // Persist direction-adjusted bytes for xlsx so Simple/Excel stay consistent.
      if (formatRef.current === 'xlsx') {
        const blob = await editorRef.current?.save()
        if (blob) {
          const bytes = new Uint8Array(await blob.arrayBuffer())
          await window.docspace.writeBinary(path, bytes)
          editorRef.current?.markClean()
        }
      } else {
        setDirection(next)
      }
    } catch (err) {
      console.error('Direction switch failed', err)
      setError(err instanceof Error ? err.message : 'Could not change text direction')
      setStatus('error')
    }
  }

  return (
    <div
      className={clsx('flex h-full min-h-0 flex-col', direction === 'rtl' && 'xlsx-excel-rtl')}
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
            ? 'Persian/Arabic sheet layout'
            : 'Excel layout'}
        </span>
      </div>

      {status === 'loading' ? (
        <div className="border-b border-border-subtle px-3 py-2 text-xs text-fg-muted">
          Opening Excel editor…
        </div>
      ) : null}
      {status === 'error' ? (
        <div className="break-words p-6 text-sm text-danger [overflow-wrap:anywhere]">
          {error ?? 'Failed to open'}
        </div>
      ) : null}
      <div className="xlsx-excel-host min-h-0 flex-1">
        <SpreadsheetEditor
          ref={editorRef}
          className="xlsx-excel-editor"
          fileName={name}
          theme={themeMode}
          locale="en"
          readOnly={false}
          storage={storage}
          showToolbar
          showFormulaBar
          onDirtyChange={(dirty) => {
            setTabDirty(dirty)
            if (!dirty) return
            if (saveTimer.current) window.clearTimeout(saveTimer.current)
            saveTimer.current = window.setTimeout(() => {
              void flushSave().catch((err) => console.error('Excel autosave failed', err))
            }, 1200)
          }}
          onWorkbookError={(err) => {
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
