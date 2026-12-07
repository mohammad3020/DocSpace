import { describe, expect, it } from 'vitest'
import { extractFileOperationBlocks, stripFileOperationFences } from './file-operation-fence'

const nested = [
  'عنوان را عوض کردم.',
  '',
  '```file-operation',
  '{"operation":"update","path":"notes/fa.md","content":"# Guest Status\\n\\n```ts\\n{\\n  eventId: Id<\\"events\\">;\\n}\\n```\\n\\nrest"}',
  '```',
  ''
].join('\n')

describe('file-operation fences', () => {
  it('keeps code fences that live inside the file content', () => {
    const [block] = extractFileOperationBlocks(nested)
    const raw = JSON.parse(block.json) as { operation: string; path: string; content: string }
    expect(raw.operation).toBe('update')
    expect(raw.path).toBe('notes/fa.md')
    expect(raw.content).toContain('```ts')
    expect(raw.content).toContain('eventId')
    expect(raw.content.endsWith('rest')).toBe(true)
  })

  it('strips the whole fence and leaves the prose', () => {
    expect(stripFileOperationFences(nested)).toBe('عنوان را عوض کردم.')
  })

  it('still reads a block with no nested fences', () => {
    const text = '```file-operation\n{"operation":"mkdir","path":"notes"}\n```'
    const [block] = extractFileOperationBlocks(text)
    expect(JSON.parse(block.json)).toEqual({ operation: 'mkdir', path: 'notes' })
    expect(stripFileOperationFences(`قبل\n\n${text}\n\nبعد`)).toBe('قبل\n\nبعد')
  })
})
