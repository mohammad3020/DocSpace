import * as Diff from 'diff'

/** Line-level agent edit markers for editor decorations (1-based line numbers in `after`). */
export interface AgentLineDiff {
  /** Lines present in the new file that were added or replaced. */
  addedLines: number[]
  /** Deleted hunks shown as ghost lines immediately before `beforeLine` in the new file (1-based; use doc.length+1 for end). */
  deletedHunks: Array<{ beforeLine: number; lines: string[] }>
}

function countPartLines(value: string): number {
  if (!value) return 0
  // diffLines keeps trailing newline semantics; split then drop the empty tail from a final \n
  const parts = value.split('\n')
  if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop()
  return parts.length
}

function partLines(value: string): string[] {
  if (!value) return []
  const parts = value.split('\n')
  if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop()
  return parts
}

/** Build Cursor-style line markers from before/after file text. */
export function computeAgentLineDiff(before: string, after: string): AgentLineDiff {
  const parts = Diff.diffLines(before ?? '', after ?? '')
  const addedLines: number[] = []
  const deletedHunks: AgentLineDiff['deletedHunks'] = []
  let afterLine = 0

  for (const part of parts) {
    if (part.added) {
      const n = countPartLines(part.value)
      for (let i = 0; i < n; i++) addedLines.push(afterLine + i + 1)
      afterLine += n
    } else if (part.removed) {
      const lines = partLines(part.value)
      if (lines.length > 0) {
        deletedHunks.push({ beforeLine: afterLine + 1, lines })
      }
    } else {
      afterLine += countPartLines(part.value)
    }
  }

  return { addedLines, deletedHunks }
}
