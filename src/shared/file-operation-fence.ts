export type FileOperationBlock = {
  /** Raw JSON object text, not including the fence. */
  json: string
  start: number
  end: number
}

/**
 * Models that cannot call apply_file_change emit a fenced JSON object.
 * File content often contains its own ``` fences, so a non-greedy match up to
 * the next ``` cuts the JSON in half and the edit is dropped.
 * Scan the object with string awareness, then take a closing fence only after it.
 */
export function extractFileOperationBlocks(text: string): FileOperationBlock[] {
  const blocks: FileOperationBlock[] = []
  const openRe = /```file-operation\b[^\n]*\r?\n?/gi
  let match: RegExpExecArray | null
  while ((match = openRe.exec(text))) {
    const afterOpen = match.index + match[0].length
    let i = afterOpen
    while (i < text.length && /\s/.test(text[i])) i += 1
    if (text[i] !== '{') {
      openRe.lastIndex = match.index + 3
      continue
    }
    const jsonEnd = scanJsonObject(text, i)
    if (jsonEnd == null) {
      openRe.lastIndex = match.index + 3
      continue
    }
    let end = jsonEnd
    let j = jsonEnd
    while (j < text.length && /\s/.test(text[j])) j += 1
    if (text.startsWith('```', j)) {
      j += 3
      while (j < text.length && text[j] !== '\n') j += 1
      if (text[j] === '\n') j += 1
      end = j
    }
    blocks.push({ json: text.slice(i, jsonEnd), start: match.index, end })
    openRe.lastIndex = end
  }
  return blocks
}

export function stripFileOperationFences(text: string): string {
  const blocks = extractFileOperationBlocks(text)
  if (blocks.length === 0) return text.trim()
  let out = ''
  let cursor = 0
  for (const block of blocks) {
    out += text.slice(cursor, block.start)
    cursor = block.end
  }
  out += text.slice(cursor)
  return out.replace(/\n{3,}/g, '\n\n').trim()
}

/** End index (exclusive) of the object starting at `{`, or null if it never closes. */
function scanJsonObject(text: string, start: number): number | null {
  let depth = 0
  let inString = false
  let escape = false
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i]
    if (inString) {
      if (escape) {
        escape = false
        continue
      }
      if (ch === '\\') {
        escape = true
        continue
      }
      if (ch === '"') inString = false
      continue
    }
    if (ch === '"') {
      inString = true
      continue
    }
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) return i + 1
    }
  }
  return null
}
