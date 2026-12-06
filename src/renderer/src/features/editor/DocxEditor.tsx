import { useEffect, useRef } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import Underline from '@tiptap/extension-underline'
import Table from '@tiptap/extension-table'
import TableRow from '@tiptap/extension-table-row'
import TableCell from '@tiptap/extension-table-cell'
import TableHeader from '@tiptap/extension-table-header'
import { detectHtmlDirection, directionClass } from '../../lib/rtl'
import { AutoDir } from './auto-dir'
import clsx from 'clsx'

interface Props {
  value: string
  onChange: (value: string) => void
}

function normalizeHtml(html: string): string {
  const trimmed = html.replace(/\s+/g, ' ').trim()
  return trimmed === '<p></p>' || trimmed === '' ? '<p></p>' : html.trim()
}

export function DocxEditor({ value, onChange }: Props): JSX.Element {
  const direction = detectHtmlDirection(value)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const applyingPropsRef = useRef(false)
  const lastEmittedRef = useRef(value)

  const editor = useEditor({
    extensions: [
      StarterKit,
      Underline,
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      AutoDir,
      Placeholder.configure({ placeholder: 'Start writing…' })
    ],
    content: value?.trim() ? value : '<p></p>',
    editorProps: {
      attributes: {
        dir: direction,
        class: 'editor-bidi'
      }
    },
    onUpdate: ({ editor: ed }) => {
      if (applyingPropsRef.current) return
      const next = ed.getHTML()
      if (normalizeHtml(next) === normalizeHtml(lastEmittedRef.current)) return
      lastEmittedRef.current = next
      onChangeRef.current(next)
    }
  })

  useEffect(() => {
    if (!editor) return
    if (normalizeHtml(editor.getHTML()) === normalizeHtml(value || '<p></p>')) return
    applyingPropsRef.current = true
    try {
      editor.commands.setContent(value?.trim() ? value : '<p></p>', false)
      lastEmittedRef.current = value
    } finally {
      queueMicrotask(() => {
        applyingPropsRef.current = false
      })
    }
  }, [value, editor])

  useEffect(() => {
    if (!editor) return
    editor.setOptions({
      editorProps: {
        attributes: {
          dir: direction,
          class: 'editor-bidi'
        }
      }
    })
  }, [direction, editor])

  return (
    <div
      className={clsx(
        'prose-doc note editor-bidi min-h-0 flex-1',
        directionClass(direction)
      )}
      dir={direction}
      lang={direction === 'rtl' ? 'fa' : undefined}
    >
      <EditorContent editor={editor} />
    </div>
  )
}
