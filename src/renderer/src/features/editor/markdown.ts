import TurndownService from 'turndown'
export { joinFrontmatter, splitFrontmatter } from '@shared/frontmatter'

const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced'
})

export function htmlToMarkdown(html: string): string {
  return turndown.turndown(html)
}
