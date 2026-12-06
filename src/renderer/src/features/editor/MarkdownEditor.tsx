import { useEffect, useMemo, useRef } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import { EditorView, basicSetup } from 'codemirror'
import { EditorState } from '@codemirror/state'
import { markdown } from '@codemirror/lang-markdown'
import { keymap } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { detectDirection, directionClass, RTL_MONO_STACK } from '../../lib/rtl'
import { htmlToMarkdown, joinFrontmatter, splitFrontmatter } from './markdown'
import { AutoDir } from './auto-dir'
import clsx from 'clsx'
import type { AgentLineDiff } from '../ai/agent-line-diff'
import { agentDiffExtension, dispatchAgentDiff } from './agent-diff-extension'

interface Props {
  value: string
  mode: 'rich' | 'source' | 'preview'
  onChange: (value: string) => void
  /** Pending agent edit highlights (Cursor-style); cleared after Keep. */
  agentDiff?: AgentLineDiff | null
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** Best-effort markdown → HTML for TipTap (avoids feeding raw MD into the HTML parser). */
function markdownToHtml(md: string): string {
  if (!md.trim()) return '<p></p>'
  const lines = md.replace(/\r\n/g, '\n').split('\n')
  const blocks: string[] = []
  let paragraph: string[] = []

  const flushParagraph = (): void => {
    if (paragraph.length === 0) return
    blocks.push(`<p dir="auto">${paragraph.join('<br>')}</p>`)
    paragraph = []
  }

  for (const line of lines) {
    const heading = /^(#{1,3})\s+(.*)$/.exec(line)
    if (heading) {
      flushParagraph()
      const level = heading[1].length
      blocks.push(`<h${level} dir="auto">${escapeHtml(heading[2])}</h${level}>`)
      continue
    }
    if (/^[-*]\s+/.test(line)) {
      flushParagraph()
      blocks.push(`<ul><li dir="auto">${escapeHtml(line.replace(/^[-*]\s+/, ''))}</li></ul>`)
      continue
    }
    if (!line.trim()) {
      flushParagraph()
      continue
    }
    paragraph.push(escapeHtml(line))
  }
  flushParagraph()
  return blocks.join('') || '<p></p>'
}

function normalizeMarkdown(md: string): string {
  return md.replace(/\r\n/g, '\n').replace(/\n+$/, '\n').trimEnd()
}

export function MarkdownEditor({ value, mode, onChange, agentDiff = null }: Props): JSX.Element {
  const { data, body } = useMemo(() => {
    try {
      return splitFrontmatter(value)
    } catch {
      return { data: {}, body: value, hasFrontmatter: false }
    }
  }, [value])
  const direction = detectDirection(body || value)
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const dataRef = useRef(data)
  dataRef.current = data
  const applyingPropsRef = useRef(false)
  const lastEmittedRef = useRef(value)
  const agentDiffRef = useRef(agentDiff)
  agentDiffRef.current = agentDiff

  const editor = useEditor({
    extensions: [
      StarterKit,
      AutoDir,
      Placeholder.configure({ placeholder: 'Start writing…' })
    ],
    content: markdownToHtml(body),
    editorProps: {
      attributes: {
        dir: direction,
        class: 'editor-bidi'
      }
    },
    onUpdate: ({ editor: ed }) => {
      if (applyingPropsRef.current) return
      try {
        const md = htmlToMarkdown(ed.getHTML())
        const next = joinFrontmatter(dataRef.current, md)
        if (normalizeMarkdown(next) === normalizeMarkdown(lastEmittedRef.current)) return
        lastEmittedRef.current = next
        onChangeRef.current(next)
      } catch {
        // Keep the editor usable even if conversion fails.
      }
    }
  })

  useEffect(() => {
    if (!editor || mode !== 'rich') return
    const current = (() => {
      try {
        return htmlToMarkdown(editor.getHTML())
      } catch {
        return ''
      }
    })()
    if (normalizeMarkdown(current) === normalizeMarkdown(body)) return
    applyingPropsRef.current = true
    try {
      editor.commands.setContent(markdownToHtml(body), false)
      lastEmittedRef.current = joinFrontmatter(dataRef.current, body)
    } catch {
      // Ignore invalid content rather than crashing the app.
    } finally {
      // Defer so TipTap's internal update from setContent is skipped.
      queueMicrotask(() => {
        applyingPropsRef.current = false
      })
    }
  }, [body, editor, mode])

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

  useEffect(() => {
    if (mode !== 'source' || !hostRef.current) return
    const parent = hostRef.current
    parent.innerHTML = ''
    const isRtl = direction === 'rtl'
    const state = EditorState.create({
      doc: value,
      extensions: [
        basicSetup,
        markdown(),
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        agentDiffExtension(agentDiffRef.current),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            const next = update.state.doc.toString()
            lastEmittedRef.current = next
            onChangeRef.current(next)
          }
        }),
        EditorView.editorAttributes.of({
          dir: direction,
          class: isRtl ? 'cm-rtl' : 'cm-ltr',
          ...(isRtl ? { lang: 'fa' } : {})
        }),
        EditorView.theme({
          '&': {
            height: '100%',
            direction: isRtl ? 'rtl' : 'ltr'
          },
          '.cm-content': {
            fontFamily: isRtl ? RTL_MONO_STACK : '"JetBrains Mono", ui-monospace, Menlo, monospace',
            fontSize: '13px',
            padding: '16px 0',
            unicodeBidi: 'plaintext',
            textAlign: 'start'
          },
          '.cm-line': {
            unicodeBidi: 'plaintext',
            textAlign: 'start'
          },
          '.cm-gutters': {
            backgroundColor: 'var(--bg-subtle)',
            borderRight: isRtl ? 'none' : '1px solid var(--border-subtle)',
            borderLeft: isRtl ? '1px solid var(--border-subtle)' : 'none',
            color: 'var(--fg-muted)'
          }
        })
      ]
    })
    const view = new EditorView({ state, parent })
    viewRef.current = view
    return () => {
      view.destroy()
      viewRef.current = null
    }
    // Intentionally recreate only when mode/direction change; value/diff sync via effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, direction])

  useEffect(() => {
    if (mode !== 'source' || !viewRef.current) return
    const current = viewRef.current.state.doc.toString()
    if (current !== value) {
      viewRef.current.dispatch({
        changes: { from: 0, to: current.length, insert: value }
      })
    }
  }, [value, mode])

  useEffect(() => {
    if (mode !== 'source' || !viewRef.current) return
    dispatchAgentDiff(viewRef.current, agentDiff)
  }, [agentDiff, mode])

  if (mode === 'preview') {
    return (
      <div
        className={clsx('prose-doc note editor-bidi', directionClass(direction))}
        dir={direction}
        lang={direction === 'rtl' ? 'fa' : undefined}
      >
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            p: ({ children }) => <p dir="auto">{children}</p>,
            h1: ({ children }) => <h1 dir="auto">{children}</h1>,
            h2: ({ children }) => <h2 dir="auto">{children}</h2>,
            h3: ({ children }) => <h3 dir="auto">{children}</h3>,
            li: ({ children }) => <li dir="auto">{children}</li>,
            blockquote: ({ children }) => <blockquote dir="auto">{children}</blockquote>,
            td: ({ children }) => <td dir="auto">{children}</td>,
            th: ({ children }) => <th dir="auto">{children}</th>,
            table: ({ children }) => (
              <div className="table-wrap">
                <table>{children}</table>
              </div>
            )
          }}
        >
          {body || value}
        </ReactMarkdown>
      </div>
    )
  }

  if (mode === 'source') {
    return (
      <div
        ref={hostRef}
        className={clsx('h-full overflow-hidden', directionClass(direction))}
        dir={direction}
        lang={direction === 'rtl' ? 'fa' : undefined}
      />
    )
  }

  return (
    <div
      className={clsx('editor-bidi', directionClass(direction))}
      dir={direction}
      lang={direction === 'rtl' ? 'fa' : undefined}
    >
      {Object.keys(data).length > 0 ? (
        <div className="mb-3 text-[11px] text-fg-muted" dir="auto">
          {Object.entries(data)
            .map(([key, val]) => `${key}: ${Array.isArray(val) ? val.join(', ') : String(val)}`)
            .join('  ·  ')}
        </div>
      ) : null}
      <EditorContent editor={editor} />
    </div>
  )
}
