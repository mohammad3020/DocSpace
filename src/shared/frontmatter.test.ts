import { describe, expect, it } from 'vitest'
import { joinFrontmatter, splitFrontmatter } from './frontmatter'

describe('frontmatter round trip', () => {
  it('preserves body and metadata', () => {
    const raw = `---
title: Hello
tags:
  - a
  - b
---

# Hello

مرحبا world
`
    const { data, body } = splitFrontmatter(raw)
    expect(data.title).toBe('Hello')
    expect(body).toContain('# Hello')
    const joined = joinFrontmatter(data, body)
    const again = splitFrontmatter(joined)
    expect(again.data.title).toBe('Hello')
    expect(again.body).toContain('مرحبا world')
  })
})
