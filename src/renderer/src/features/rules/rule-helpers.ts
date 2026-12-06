import { v4 as uuid } from 'uuid'
import type { ProjectRule, RuleApplyMode } from '@shared/types'

export function ruleApplyMode(rule: ProjectRule): RuleApplyMode {
  if (rule.applyMode === 'always' || rule.applyMode === 'intelligent') return rule.applyMode
  return rule.alwaysActive ? 'always' : 'intelligent'
}

export function createBlankRule(priority: number): ProjectRule {
  return {
    id: uuid(),
    title: 'New rule',
    content: '',
    enabled: true,
    applyMode: 'always',
    alwaysActive: true,
    priority,
    category: 'general',
    taskTypes: ['chat']
  }
}

export function withApplyMode(rule: ProjectRule, applyMode: RuleApplyMode): ProjectRule {
  return {
    ...rule,
    applyMode,
    alwaysActive: applyMode === 'always'
  }
}
