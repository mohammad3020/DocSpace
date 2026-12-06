import { useTranslation } from 'react-i18next'
import { Network, Settings2 } from 'lucide-react'
import { useAppStore } from '../stores/app-store'
import { Button } from '../shared/ui'

export function TopBar(): JSX.Element {
  const { t } = useTranslation()
  const project = useAppStore((s) => s.project)
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen)
  const setGraphOpen = useAppStore((s) => s.setGraphOpen)
  const saveActive = useAppStore((s) => s.saveActive)

  return (
    <div className="flex h-11 items-center justify-between bg-panel px-3">
      <div className="flex min-w-0 items-center gap-3">
        <div className="text-[13px] font-semibold tracking-tight">DocSpace</div>
        <div className="h-3 w-px bg-border-subtle" />
        <div className="min-w-0">
          <div className="truncate text-[13px] font-medium">{project?.name}</div>
        </div>
        <span className="rounded-md bg-hover px-1.5 py-0.5 text-[11px] text-fg-secondary">
          Local
        </span>
      </div>
      <div className="flex items-center gap-1">
        <Button size="sm" variant="ghost" onClick={() => void saveActive()}>
          {t('save')}
        </Button>
        <Button size="icon" variant="ghost" onClick={() => setGraphOpen(true)} title={t('graph')}>
          <Network size={15} strokeWidth={1.75} />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          onClick={() => setSettingsOpen(true)}
          title={t('settings')}
        >
          <Settings2 size={15} strokeWidth={1.75} />
        </Button>
      </div>
    </div>
  )
}
