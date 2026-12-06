import type { ProjectRule, RuleApplyMode } from '../../shared/types'

export function resolveApplyMode(rule: Pick<ProjectRule, 'applyMode' | 'alwaysActive'>): RuleApplyMode {
  if (rule.applyMode === 'always' || rule.applyMode === 'intelligent') return rule.applyMode
  return rule.alwaysActive ? 'always' : 'intelligent'
}

export function normalizeRule(rule: ProjectRule): ProjectRule {
  const applyMode = resolveApplyMode(rule)
  return {
    ...rule,
    applyMode,
    alwaysActive: applyMode === 'always',
    enabled: true,
    priority: typeof rule.priority === 'number' ? rule.priority : 1,
    category: rule.category || 'general',
    taskTypes: Array.isArray(rule.taskTypes) ? rule.taskTypes : ['chat']
  }
}

export function formatRulesForPrompt(rules: ProjectRule[]): string {
  const always = rules.filter((r) => resolveApplyMode(r) === 'always')
  const intelligent = rules.filter((r) => resolveApplyMode(r) === 'intelligent')
  const parts: string[] = []

  if (always.length > 0) {
    parts.push(
      'Always-apply rules (must follow):\n' +
        always.map((r) => `- [${r.id}] ${r.title}: ${r.content}`).join('\n')
    )
  }

  if (intelligent.length > 0) {
    parts.push(
      'Intelligent rules (apply only when relevant to the user request):\n' +
        intelligent.map((r) => `- [${r.id}] ${r.title}: ${r.content}`).join('\n')
    )
  }

  return parts.join('\n\n')
}
