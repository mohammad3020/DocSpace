import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Pencil, Trash2 } from 'lucide-react'
import clsx from 'clsx'
import type { ProjectRule } from '@shared/types'
import { Button } from '../../shared/ui'
import { ruleApplyMode } from './rule-helpers'

export function RuleListRow({
  rule,
  onEdit,
  onDelete
}: {
  rule: ProjectRule
  onEdit: () => void
  onDelete: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const mode = ruleApplyMode(rule)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const title = rule.title.trim() || t('untitledRule')

  return (
    <>
      <div className="rule-row">
        <button type="button" className="rule-row-main" onClick={onEdit}>
          <span className="rule-row-title" dir="auto">
            {title}
          </span>
          <span className="rule-row-meta">
            <span className={clsx('rule-row-badge', mode === 'always' ? 'always' : 'smart')}>
              {mode === 'always' ? t('ruleApplyAlways') : t('ruleApplyIntelligent')}
            </span>
          </span>
        </button>
        <div className="rule-row-actions">
          <Button size="sm" variant="ghost" className="gap-1.5" onClick={onEdit}>
            <Pencil size={13} strokeWidth={1.9} />
            {t('edit')}
          </Button>
          <Button
            size="sm"
            variant="danger"
            className="gap-1.5"
            onClick={() => setConfirmOpen(true)}
          >
            <Trash2 size={13} strokeWidth={1.9} />
            {t('delete')}
          </Button>
        </div>
      </div>

      {confirmOpen ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-[var(--radius-panel)] border border-border-subtle bg-elevated shadow-float">
            <div className="border-b border-border-subtle px-4 py-3">
              <h3 className="text-sm font-semibold text-fg">{t('deleteRuleTitle')}</h3>
            </div>
            <div className="space-y-2 p-4 text-sm text-fg-secondary">
              <p>{t('deleteRuleConfirm')}</p>
              <p className="rounded-lg bg-subtle px-3 py-2 font-medium text-fg" dir="auto">
                {title}
              </p>
              <p className="text-xs text-danger">{t('deleteRuleWarning')}</p>
            </div>
            <div className="flex justify-end gap-2 border-t border-border-subtle px-4 py-3">
              <Button size="sm" variant="ghost" onClick={() => setConfirmOpen(false)}>
                {t('cancel')}
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setConfirmOpen(false)
                  onDelete()
                }}
              >
                {t('delete')}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}
