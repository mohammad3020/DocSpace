import { describe, expect, it } from 'vitest'
import { replaceOnce } from './text-replace'

const file = `# Old title

Keep this paragraph.

\`\`\`ts
const x = 1
\`\`\`
`

describe('replaceOnce', () => {
  it('changes only the matched span', () => {
    const next = replaceOnce(file, '# Old title', '# New title')
    expect(next.startsWith('# New title')).toBe(true)
    expect(next).toContain('Keep this paragraph.')
    expect(next).toContain('```ts')
    expect(next).not.toContain('# Old title')
  })

  it('rejects a span that is missing or not unique', () => {
    expect(() => replaceOnce(file, 'nope', 'x')).toThrow(/not found/)
    expect(() => replaceOnce('a a', 'a', 'b')).toThrow(/more than once/)
    expect(() => replaceOnce(file, '', 'x')).toThrow(/empty/)
  })
})
