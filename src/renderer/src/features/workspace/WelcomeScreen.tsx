import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Clock3, FolderOpen, Settings2 } from 'lucide-react'
import { useAppStore } from '../../stores/app-store'
import { Button } from '../../shared/ui'
import appIcon from '../../assets/app-icon.png'

function shortenPath(path: string): string {
  const parts = path.split(/[/\\]/).filter(Boolean)
  if (parts.length <= 3) return path
  return `…/${parts.slice(-3).join('/')}`
}

const RECENT_LIMIT = 5

export function WelcomeScreen(): JSX.Element {
  const { t } = useTranslation()
  const recent = useAppStore((s) => s.recent)
  const openProjectPath = useAppStore((s) => s.openProjectPath)
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState<string>('')

  useEffect(() => {
    void window.docspace.getVersion().then(setVersion).catch(() => setVersion(''))
  }, [])

  const recentItems = recent.slice(0, RECENT_LIMIT)

  const openFolder = async (): Promise<void> => {
    setError(null)
    setBusy(true)
    try {
      const folder = await window.docspace.selectFolder()
      if (!folder) return
      await openProjectPath(folder)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to open folder')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="welcome-hero relative flex h-full flex-col">
      <header className="flex shrink-0 items-center justify-between px-6 py-4">
        <div className="welcome-mark" aria-hidden>
          <img src={appIcon} alt="" className="welcome-mark-icon" width={28} height={28} />
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="gap-2 text-fg-muted"
          onClick={() => setSettingsOpen(true)}
        >
          <Settings2 size={15} strokeWidth={1.75} />
          {t('settings')}
        </Button>
      </header>

      <div className="flex min-h-0 flex-1 items-center justify-center px-6 pb-16">
        <div className="welcome-stage w-full max-w-[420px]">
          <div className="mb-8 text-center">
            <h1 className="welcome-brand">{t('appName')}</h1>
            <p className="welcome-tagline mx-auto mt-2 max-w-[34ch]">{t('welcomeTagline')}</p>
            {version ? (
              <p className="mt-3 text-[11px] font-medium tracking-wide text-fg-muted">
                {t('versionLabel', { version })}
              </p>
            ) : null}
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => void openFolder()}
            className="welcome-open group flex w-full items-center gap-3.5 px-4 py-3.5 text-left disabled:opacity-50"
          >
            <span className="welcome-open-icon grid h-10 w-10 place-items-center">
              <FolderOpen size={18} strokeWidth={1.75} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-fg">{t('openFolder')}</span>
              <span className="mt-0.5 block text-[12px] text-fg-muted">{t('openFolderHint')}</span>
            </span>
            <kbd className="welcome-kbd">⌘O</kbd>
          </button>

          {error ? <p className="mt-3 text-center text-xs text-danger">{error}</p> : null}

          <div className="welcome-recent mt-8">
            <div className="mb-2.5 flex items-center gap-2 px-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-fg-muted">
              <Clock3 size={12} strokeWidth={2} />
              {t('recentProjects')}
            </div>

            {recentItems.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border-subtle px-4 py-5 text-center text-[12px] text-fg-muted">
                {t('noRecentProjects')}
              </p>
            ) : (
              <ul className="welcome-recent-list">
                {recentItems.map((item) => (
                  <li key={item.path}>
                    <button
                      type="button"
                      title={item.path}
                      className="welcome-recent-item"
                      onClick={() => void openProjectPath(item.path)}
                    >
                      <span className="welcome-recent-folder" aria-hidden />
                      <span className="min-w-0 flex-1 text-left">
                        <span className="block truncate text-[13px] font-medium text-fg">
                          {item.name}
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] text-fg-muted">
                          {shortenPath(item.path)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
