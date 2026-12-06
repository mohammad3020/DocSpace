import { useTranslation } from 'react-i18next'
import { FolderOpen, Globe2, Plus } from 'lucide-react'
import { useAppStore } from '../../stores/app-store'
import { Button } from '../../shared/ui'
import { RuleListRow } from './RuleListRow'

export function RulesView(): JSX.Element {
  const { t } = useTranslation()
  const project = useAppStore((s) => s.project)
  const globalRules = useAppStore((s) => s.globalRules)
  const rules = useAppStore((s) => s.rules)
  const deleteRule = useAppStore((s) => s.deleteRule)
  const deleteGlobalRule = useAppStore((s) => s.deleteGlobalRule)
  const createAndOpenRule = useAppStore((s) => s.createAndOpenRule)
  const openRuleEditor = useAppStore((s) => s.openRuleEditor)

  return (
    <div className="rules-view">
      <div className="rules-scroll scrollbar-thin">
        <div className="rules-pane">
          <header className="rules-page-header">
            <h1>{t('rules')}</h1>
            <p>{t('rulesPageHint')}</p>
          </header>

          <section className="rules-section">
            <div className="rules-section-head">
              <div className="rules-section-title-row">
                <Globe2 size={15} strokeWidth={1.8} className="opacity-70" />
                <h2>{t('globalRules')}</h2>
              </div>
              <Button
                size="sm"
                className="gap-1.5"
                onClick={() => void createAndOpenRule('global')}
              >
                <Plus size={13} strokeWidth={2} />
                {t('create')}
              </Button>
            </div>
            <p className="rules-section-hint">{t('globalRulesHint')}</p>

            {globalRules.length === 0 ? (
              <div className="settings-empty">
                <p>{t('globalRulesEmpty')}</p>
              </div>
            ) : (
              <div className="rule-list">
                {globalRules.map((rule) => (
                  <RuleListRow
                    key={rule.id}
                    rule={rule}
                    onEdit={() => openRuleEditor('global', rule.id)}
                    onDelete={() => void deleteGlobalRule(rule.id)}
                  />
                ))}
              </div>
            )}
          </section>

          <section className="rules-section">
            <div className="rules-section-head">
              <div className="rules-section-title-row">
                <FolderOpen size={15} strokeWidth={1.8} className="opacity-70" />
                <h2>{t('projectRules')}</h2>
              </div>
              <Button
                size="sm"
                disabled={!project}
                className="gap-1.5"
                onClick={() => void createAndOpenRule('project')}
              >
                <Plus size={13} strokeWidth={2} />
                {t('create')}
              </Button>
            </div>
            <p className="rules-section-hint">
              {project
                ? t('projectRulesHint', { name: project.name })
                : t('projectRulesNeedFolder')}
            </p>

            {!project ? (
              <div className="settings-empty">
                <p>{t('projectRulesNeedFolder')}</p>
              </div>
            ) : rules.length === 0 ? (
              <div className="settings-empty">
                <p>{t('projectRulesEmpty')}</p>
              </div>
            ) : (
              <div className="rule-list">
                {rules.map((rule) => (
                  <RuleListRow
                    key={rule.id}
                    rule={rule}
                    onEdit={() => openRuleEditor('project', rule.id)}
                    onDelete={() => void deleteRule(rule.id)}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
