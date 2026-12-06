import { app } from 'electron'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { v4 as uuid } from 'uuid'
import type { ProjectRule } from '../../shared/types'
import { normalizeRule } from './rule-utils'

function globalRulesDir(): string {
  const dir = join(app.getPath('userData'), 'rules')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

export function listGlobalRules(): ProjectRule[] {
  const dir = globalRulesDir()
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => normalizeRule(JSON.parse(readFileSync(join(dir, f), 'utf8')) as ProjectRule))
    .sort((a, b) => a.priority - b.priority)
}

export function saveGlobalRule(rule: ProjectRule): ProjectRule {
  const next = normalizeRule({
    ...rule,
    id: rule.id || uuid()
  })
  writeFileSync(join(globalRulesDir(), `${next.id}.json`), JSON.stringify(next, null, 2))
  return next
}

export function deleteGlobalRule(id: string): void {
  const file = join(globalRulesDir(), `${id}.json`)
  if (existsSync(file)) rmSync(file)
}
