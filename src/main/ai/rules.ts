import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { v4 as uuid } from 'uuid'
import type { ProjectRule } from '../../shared/types'
import { getCurrentProject } from '../project-service'
import { listGlobalRules } from './global-rules'
import { normalizeRule, resolveApplyMode } from './rule-utils'

function rulesDir(): string {
  const project = getCurrentProject()
  if (!project) throw new Error('No project open')
  const dir = join(project.path, '.docspace', 'rules')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

export function listRules(): ProjectRule[] {
  const project = getCurrentProject()
  if (!project) return []
  const dir = rulesDir()
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => normalizeRule(JSON.parse(readFileSync(join(dir, f), 'utf8')) as ProjectRule))
    .sort((a, b) => a.priority - b.priority)
}

export function saveRule(rule: ProjectRule): ProjectRule {
  const next = normalizeRule({
    ...rule,
    id: rule.id || uuid()
  })
  writeFileSync(join(rulesDir(), `${next.id}.json`), JSON.stringify(next, null, 2))
  return next
}

export function deleteRule(id: string): void {
  const file = join(rulesDir(), `${id}.json`)
  if (existsSync(file)) rmSync(file)
}

/** Enabled rules for a task: global + project. Always-mode always included; intelligent included for model judgment. */
export function activeRulesForTask(taskType?: string): ProjectRule[] {
  const project = getCurrentProject()
  const global = listGlobalRules()
  const projectRules = project ? listRules() : []

  const matchesTask = (r: ProjectRule): boolean => {
    const mode = resolveApplyMode(r)
    if (mode === 'always') return true
    if (!taskType) return true
    if (r.taskTypes.length === 0) return true
    return r.taskTypes.includes(taskType)
  }

  return [...global, ...projectRules]
    .filter(matchesTask)
    .sort((a, b) => {
      const modeRank = (r: ProjectRule): number => (resolveApplyMode(r) === 'always' ? 0 : 1)
      const byMode = modeRank(a) - modeRank(b)
      if (byMode !== 0) return byMode
      return a.priority - b.priority
    })
}
