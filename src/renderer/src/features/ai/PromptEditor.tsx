import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type DragEvent as ReactDragEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent
} from 'react'
import clsx from 'clsx'
import { DND_MIME } from '../../lib/dnd'

export type PromptMention = {
  path: string
  name: string
  isDirectory: boolean
}

export type PromptEditorHandle = {
  focus: () => void
  clear: () => void
  insertMention: (mention: PromptMention) => void
  removeMention: (path: string) => void
  getValue: () => { text: string; paths: string[] }
  isEmpty: () => boolean
}

function findMentionNodes(editor: HTMLElement, path: string): HTMLElement[] {
  return Array.from(editor.querySelectorAll<HTMLElement>('[data-mention-path]')).filter(
    (node) => node.dataset.mentionPath === path
  )
}

function createMentionNode(mention: PromptMention): HTMLSpanElement {
  const chip = document.createElement('span')
  chip.className = 'mention-chip'
  chip.contentEditable = 'false'
  chip.dataset.mentionPath = mention.path
  chip.dataset.mentionDir = mention.isDirectory ? '1' : '0'
  chip.title = mention.path

  const icon = document.createElement('span')
  icon.className = clsx('mention-chip-glyph', mention.isDirectory ? 'is-folder' : 'is-file')
  icon.setAttribute('aria-hidden', 'true')

  const label = document.createElement('span')
  label.className = 'mention-chip-label'
  label.textContent = mention.name

  const remove = document.createElement('button')
  remove.type = 'button'
  remove.className = 'mention-chip-remove'
  remove.setAttribute('aria-label', 'Remove')
  remove.tabIndex = -1
  remove.textContent = '×'

  chip.append(icon, label, remove)
  return chip
}

function placeCaretAfter(node: Node): void {
  const sel = window.getSelection()
  if (!sel) return
  const range = document.createRange()
  range.setStartAfter(node)
  range.collapse(true)
  sel.removeAllRanges()
  sel.addRange(range)
}

function ensureCaretSpaceAfter(chip: HTMLElement): Text {
  const next = chip.nextSibling
  if (next && next.nodeType === Node.TEXT_NODE) {
    const text = next as Text
    if (!text.data.startsWith(' ') && !text.data.startsWith('\u00A0')) {
      text.data = ` ${text.data}`
    }
    return text
  }
  const space = document.createTextNode(' ')
  chip.after(space)
  return space
}

function rangeFromPoint(x: number, y: number): Range | null {
  const doc = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
  }
  if (typeof doc.caretRangeFromPoint === 'function') {
    return doc.caretRangeFromPoint(x, y)
  }
  if (typeof doc.caretPositionFromPoint === 'function') {
    const pos = doc.caretPositionFromPoint(x, y)
    if (!pos) return null
    const range = document.createRange()
    range.setStart(pos.offsetNode, pos.offset)
    range.collapse(true)
    return range
  }
  return null
}

function setCaretFromPoint(editor: HTMLElement, x: number, y: number): void {
  const range = rangeFromPoint(x, y)
  if (!range || !editor.contains(range.startContainer)) {
    placeCaretAtEnd(editor)
    return
  }
  const sel = window.getSelection()
  if (!sel) return
  sel.removeAllRanges()
  sel.addRange(range)
}

function placeCaretAtEnd(editor: HTMLElement): void {
  const sel = window.getSelection()
  if (!sel) return
  const range = document.createRange()
  range.selectNodeContents(editor)
  range.collapse(false)
  sel.removeAllRanges()
  sel.addRange(range)
}

function insertNodeAtSelection(editor: HTMLElement, node: HTMLElement): void {
  editor.focus()
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0 || !sel.anchorNode || !editor.contains(sel.anchorNode)) {
    editor.appendChild(node)
    const space = ensureCaretSpaceAfter(node)
    placeCaretAfter(space)
    return
  }

  const range = sel.getRangeAt(0)
  range.deleteContents()
  range.insertNode(node)
  const space = ensureCaretSpaceAfter(node)
  range.setStart(space, Math.min(1, space.data.length))
  range.collapse(true)
  sel.removeAllRanges()
  sel.addRange(range)
}

function serializeEditor(editor: HTMLElement): { text: string; paths: string[] } {
  const paths: string[] = []
  let text = ''

  const walk = (node: Node, isRoot = false): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      text += (node.textContent ?? '').replace(/\u200B/g, '')
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as HTMLElement
    if (el.dataset.mentionPath) {
      paths.push(el.dataset.mentionPath)
      // Keep a space so adjacent typed words don't glue together around the chip.
      if (text.length > 0 && !/\s$/.test(text)) text += ' '
      return
    }
    if (el.tagName === 'BR') {
      text += '\n'
      return
    }
    const block = el.tagName === 'DIV' || el.tagName === 'P'
    if (block && !isRoot && text.length > 0 && !text.endsWith('\n')) text += '\n'
    for (const child of Array.from(el.childNodes)) walk(child)
    if (block && !isRoot && text.length > 0 && !text.endsWith('\n')) text += '\n'
  }

  for (const child of Array.from(editor.childNodes)) walk(child, true)
  return {
    text: text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(),
    paths: [...new Set(paths)]
  }
}

function editorLooksEmpty(editor: HTMLElement): boolean {
  const { text, paths } = serializeEditor(editor)
  return text.length === 0 && paths.length === 0
}

type PromptEditorProps = {
  placeholder: string
  disabled?: boolean
  className?: string
  onValueChange?: (value: { text: string; paths: string[]; empty: boolean }) => void
  onSubmit?: () => void
  onPathDrop?: (path: string, clientX: number, clientY: number) => void
  onDragActiveChange?: (active: boolean) => void
}

export const PromptEditor = forwardRef<PromptEditorHandle, PromptEditorProps>(
  function PromptEditor(
    {
      placeholder,
      disabled,
      className,
      onValueChange,
      onSubmit,
      onPathDrop,
      onDragActiveChange
    },
    ref
  ): JSX.Element {
    const editorRef = useRef<HTMLDivElement>(null)
    const dragDepth = useRef(0)
    const onValueChangeRef = useRef(onValueChange)
    onValueChangeRef.current = onValueChange

    const emitChange = (): void => {
      const editor = editorRef.current
      if (!editor) return
      const value = serializeEditor(editor)
      const empty = value.text.length === 0 && value.paths.length === 0
      editor.classList.toggle('is-empty', empty)
      onValueChangeRef.current?.({ ...value, empty })
    }

    useImperativeHandle(ref, () => ({
      focus: () => editorRef.current?.focus(),
      clear: () => {
        const editor = editorRef.current
        if (!editor) return
        editor.innerHTML = ''
        editor.classList.add('is-empty')
        emitChange()
      },
      insertMention: (mention) => {
        const editor = editorRef.current
        if (!editor) return
        // Avoid duplicate chips for the same path.
        const existing = findMentionNodes(editor, mention.path)[0]
        if (existing) {
          ensureCaretSpaceAfter(existing)
          placeCaretAfter(existing.nextSibling ?? existing)
          editor.focus()
          emitChange()
          return
        }
        const chip = createMentionNode(mention)
        insertNodeAtSelection(editor, chip)
        editor.classList.remove('is-empty')
        emitChange()
      },
      removeMention: (path) => {
        const editor = editorRef.current
        if (!editor) return
        findMentionNodes(editor, path).forEach((node) => node.remove())
        emitChange()
      },
      getValue: () => {
        const editor = editorRef.current
        if (!editor) return { text: '', paths: [] }
        return serializeEditor(editor)
      },
      isEmpty: () => {
        const editor = editorRef.current
        if (!editor) return true
        return editorLooksEmpty(editor)
      }
    }))

    useEffect(() => {
      const editor = editorRef.current
      if (!editor) return
      editor.classList.add('is-empty')
    }, [])

    const onInput = (_e: FormEvent<HTMLDivElement>): void => {
      emitChange()
    }

    const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        onSubmit?.()
        return
      }
    }

    const onClick = (e: ReactMouseEvent<HTMLDivElement>): void => {
      const target = e.target as HTMLElement
      const removeBtn = target.closest('.mention-chip-remove')
      if (removeBtn) {
        e.preventDefault()
        e.stopPropagation()
        const chip = removeBtn.closest('.mention-chip')
        chip?.remove()
        emitChange()
        editorRef.current?.focus()
      }
    }

    const hasPathPayload = (e: ReactDragEvent): boolean => {
      const types = Array.from(e.dataTransfer.types)
      return types.includes(DND_MIME) || types.includes('text/plain')
    }

    const onDragEnter = (e: ReactDragEvent<HTMLDivElement>): void => {
      if (!hasPathPayload(e)) return
      e.preventDefault()
      dragDepth.current += 1
      onDragActiveChange?.(true)
      e.dataTransfer.dropEffect = 'copy'
    }

    const onDragOver = (e: ReactDragEvent<HTMLDivElement>): void => {
      if (!hasPathPayload(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      setCaretFromPoint(e.currentTarget, e.clientX, e.clientY)
    }

    const onDragLeave = (e: ReactDragEvent<HTMLDivElement>): void => {
      if (!hasPathPayload(e)) return
      e.preventDefault()
      dragDepth.current = Math.max(0, dragDepth.current - 1)
      if (dragDepth.current === 0) onDragActiveChange?.(false)
    }

    const onDrop = (e: ReactDragEvent<HTMLDivElement>): void => {
      e.preventDefault()
      dragDepth.current = 0
      onDragActiveChange?.(false)
      const path = e.dataTransfer.getData(DND_MIME) || e.dataTransfer.getData('text/plain')
      if (!path) return
      setCaretFromPoint(e.currentTarget, e.clientX, e.clientY)
      onPathDrop?.(path, e.clientX, e.clientY)
    }

    return (
      <div
        ref={editorRef}
        className={clsx('composer-editor', className)}
        contentEditable={!disabled}
        role="textbox"
        aria-multiline="true"
        data-placeholder={placeholder}
        suppressContentEditableWarning
        dir="auto"
        onInput={onInput}
        onKeyDown={onKeyDown}
        onClick={onClick}
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      />
    )
  }
)
