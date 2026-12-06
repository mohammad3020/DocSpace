import matter from 'gray-matter'
import YAML from 'yaml'

export function splitFrontmatter(raw: string): {
  data: Record<string, unknown>
  body: string
  hasFrontmatter: boolean
} {
  const parsed = matter(raw)
  return {
    data: (parsed.data ?? {}) as Record<string, unknown>,
    body: parsed.content.replace(/^\n/, ''),
    hasFrontmatter: Object.keys(parsed.data ?? {}).length > 0 || raw.trimStart().startsWith('---')
  }
}

export function joinFrontmatter(data: Record<string, unknown>, body: string): string {
  if (!data || Object.keys(data).length === 0) return body
  const yaml = YAML.stringify(data).trimEnd()
  return `---\n${yaml}\n---\n\n${body.replace(/^\n+/, '')}`
}
