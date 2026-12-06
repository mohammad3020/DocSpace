import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import { StateEffect, StateField, type Extension, type Range } from '@codemirror/state'
import type { AgentLineDiff } from '../ai/agent-line-diff'

class DeletedLinesWidget extends WidgetType {
  constructor(readonly lines: string[]) {
    super()
  }

  eq(other: DeletedLinesWidget): boolean {
    return (
      other.lines.length === this.lines.length &&
      other.lines.every((line, i) => line === this.lines[i])
    )
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'cm-agent-deleted-block'
    for (const line of this.lines) {
      const row = document.createElement('div')
      row.className = 'cm-agent-deleted-line'
      row.textContent = line.length > 0 ? line : ' '
      wrap.appendChild(row)
    }
    return wrap
  }

  ignoreEvent(): boolean {
    return true
  }
}

function buildDecorations(
  docLineCount: number,
  getLine: (n: number) => { from: number; to: number },
  diff: AgentLineDiff | null
): DecorationSet {
  if (!diff) return Decoration.none
  const ranges: Range<Decoration>[] = []

  for (const lineNo of diff.addedLines) {
    if (lineNo < 1 || lineNo > docLineCount) continue
    ranges.push(Decoration.line({ class: 'cm-agent-added' }).range(getLine(lineNo).from))
  }

  for (const hunk of diff.deletedHunks) {
    let pos = 0
    if (docLineCount === 0) {
      pos = 0
    } else if (hunk.beforeLine > docLineCount) {
      pos = getLine(docLineCount).to
    } else {
      pos = getLine(Math.max(1, hunk.beforeLine)).from
    }
    ranges.push(
      Decoration.widget({
        widget: new DeletedLinesWidget(hunk.lines),
        block: true,
        side: -1
      }).range(pos)
    )
  }

  return Decoration.set(ranges, true)
}

export const setAgentDiffEffect = StateEffect.define<AgentLineDiff | null>()

const agentDiffField = StateField.define<AgentLineDiff | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setAgentDiffEffect)) return effect.value
    }
    return value
  }
})

const agentDiffDecorations = StateField.define<DecorationSet>({
  create(state) {
    return buildDecorations(
      state.doc.lines,
      (n) => state.doc.line(n),
      state.field(agentDiffField)
    )
  },
  update(deco, tr) {
    const diff = tr.state.field(agentDiffField)
    if (tr.docChanged || tr.effects.some((e) => e.is(setAgentDiffEffect))) {
      return buildDecorations(tr.state.doc.lines, (n) => tr.state.doc.line(n), diff)
    }
    return deco
  },
  provide: (field) => EditorView.decorations.from(field)
})

const agentDiffTheme = EditorView.baseTheme({
  '.cm-agent-added': {
    backgroundColor: 'color-mix(in srgb, #3fb950 18%, transparent)'
  },
  '.cm-agent-deleted-block': {
    display: 'block',
    width: '100%'
  },
  '.cm-agent-deleted-line': {
    backgroundColor: 'color-mix(in srgb, #f85149 16%, transparent)',
    color: 'color-mix(in srgb, var(--fg-muted) 70%, #f85149)',
    textDecoration: 'line-through',
    opacity: '0.85',
    padding: '0 2px',
    whiteSpace: 'pre'
  }
})

export function agentDiffExtension(initial: AgentLineDiff | null = null): Extension {
  return [agentDiffField.init(() => initial), agentDiffDecorations, agentDiffTheme]
}

export function dispatchAgentDiff(view: EditorView, diff: AgentLineDiff | null): void {
  view.dispatch({ effects: setAgentDiffEffect.of(diff) })
}
