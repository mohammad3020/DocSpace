import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Globe2, FolderOpen } from 'lucide-react'
import clsx from 'clsx'
import type { ProjectRule, RuleApplyMode } from '@shared/types'
import { useAppStore, type RuleScope } from '../../stores/app-store'
import { Button, Input } from '../../shared/ui'
import { ruleApplyMode, withApplyMode } from './rule-helpers'

export function RuleEditorView({
  scope,
  ruleId
}: {
  scope: RuleScope
  ruleId: string
}): JSX.Element {
  const { t } = useTranslation()
  const project = useAppStore((s) => s.project)
  const globalRules = useAppStore((s) => s.globalRules)
  const rules = useAppStore((s) => s.rules)
  const saveRule = useAppStore((s) => s.saveRule)
  const saveGlobalRule = useAppStore((s) => s.saveGlobalRule)
  const closeRuleEditor = useAppStore((s) => s.closeRuleEditor)

  const source = scope === 'global' ? globalRules : rules
  const rule = source.find((r) => r.id === ruleId) ?? null

  const [draft, setDraft] = useState<ProjectRule | null>(rule)
  const [busy, setBusy] = useState(false)
  const [savedFlash, setSavedFlash] = useState(false)

  useEffect(() => {
    setDraft(rule)
  }, [rule])

  const mode = draft ? ruleApplyMode(draft) : 'always'
  const dirty = useMemo(() => {
    if (!draft || !rule) return false
    return (
      draft.title !== rule.title ||
      draft.content !== rule.content ||
      ruleApplyMode(draft) !== ruleApplyMode(rule)
    )
  }, [draft, rule])

  if (!rule || !draft) {
    return (
      <div className="rule-editor missing">
        <p>{t('ruleNotFound')}</p>
        <Button size="sm" onClick={() => closeRuleEditor(scope, ruleId)}>
          {t('close')}
        </Button>
      </div>
    )
  }

  const patch = (next: Partial<ProjectRule>): void => {
    setDraft((prev) => (prev ? { ...prev, ...next } : prev))
  }

  const setMode = (next: RuleApplyMode): void => {
    setDraft((prev) => (prev ? withApplyMode(prev, next) : prev))
  }

  const onSave = async (): Promise<void> => {
    if (!dirty || busy || !draft.title.trim()) return
    setBusy(true)
    try {
      const next = {
        ...draft,
        enabled: true,
        applyMode: ruleApplyMode(draft),
        alwaysActive: ruleApplyMode(draft) === 'always'
      }
      if (scope === 'global') await saveGlobalRule(next)
      else await saveRule(next)
      setSavedFlash(true)
      window.setTimeout(() => setSavedFlash(false), 1200)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rule-editor">
      <header className="rule-editor-header">
        <div className="rule-editor-scope">
          {scope === 'global' ? (
            <Globe2 size={14} strokeWidth={1.8} />
          ) : (
            <FolderOpen size={14} strokeWidth={1.8} />
          )}
          <span>
            {scope === 'global'
              ? t('globalRules')
              : t('projectRulesFor', { name: project?.name ?? 'project' })}
          </span>
        </div>
        <div className="rule-editor-header-actions">
          {savedFlash ? <span className="rule-editor-saved">{t('saved')}</span> : null}
          <Button
            size="sm"
            variant="primary"
            disabled={!dirty || busy || !draft.title.trim()}
            onClick={() => void onSave()}
          >
            {busy ? '…' : t('save')}
          </Button>
        </div>
      </header>

      <div className="rule-editor-body scrollbar-thin">
        <div className="rule-editor-pane">
          <section className="rule-editor-options rule-editor-options-top">
            <h3>{t('ruleApplyMode')}</h3>
            <p className="rule-editor-options-hint">{t('ruleApplyModeHint')}</p>
            <div className="rule-mode rule-mode-lg" role="group" aria-label={t('ruleApplyMode')}>
              <button
                type="button"
                className={clsx('rule-mode-btn', mode === 'always' && 'active')}
                onClick={() => setMode('always')}
              >
                <span className="rule-mode-label">{t('ruleApplyAlways')}</span>
                <span className="rule-mode-desc">{t('ruleApplyAlwaysHint')}</span>
              </button>
              <button
                type="button"
                className={clsx('rule-mode-btn', mode === 'intelligent' && 'active')}
                onClick={() => setMode('intelligent')}
              >
                <span className="rule-mode-label">{t('ruleApplyIntelligent')}</span>
                <span className="rule-mode-desc">{t('ruleApplyIntelligentHint')}</span>
              </button>
            </div>
          </section>

          <label className="rule-editor-field">
            <span>{t('ruleTitle')}</span>
            <Input
              className="rule-editor-bidi-input"
              dir="auto"
              lang="fa"
              value={draft.title}
              onChange={(e) => patch({ title: e.target.value })}
              placeholder={t('ruleTitle')}
            />
          </label>

          <label className="rule-editor-field">
            <span>{t('ruleContent')}</span>
            <textarea
              className="rule-editor-textarea rule-editor-bidi"
              dir="auto"
              lang="fa"
              spellCheck
              value={draft.content}
              placeholder={t('ruleContentPlaceholder')}
              onChange={(e) => patch({ content: e.target.value })}
            />
          </label>
        </div>
      </div>
    </div>
  )
}
