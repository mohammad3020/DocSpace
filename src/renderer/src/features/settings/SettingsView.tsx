import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ExternalLink,
  Github,
  KeyRound,
  Mail,
  Monitor,
  Moon,
  Palette,
  ScrollText,
  Send,
  Settings2,
  Sun,
  X
} from 'lucide-react'
import clsx from 'clsx'
import { useAppStore, type SettingsSection } from '../../stores/app-store'
import type { ProviderAuthMethod, ProviderConfig, ThemePreference } from '@shared/types'
import { Button } from '../../shared/ui'
import { RuleListRow } from '../rules/RuleListRow'
import { ProviderModelsModal } from './ProviderModelsModal'
import { API_KEY_MASK, ProviderDetail, ProviderListItem } from './ProviderCard'

const NAV: {
  id: SettingsSection
  labelKey: 'settingsGeneral' | 'aiProviders' | 'globalRules' | 'settingsContact'
  hintKey: 'settingsGeneralHint' | 'settingsProvidersHint' | 'settingsRulesHint' | 'settingsContactHint'
  Icon: typeof Palette
}[] = [
  { id: 'general', labelKey: 'settingsGeneral', hintKey: 'settingsGeneralHint', Icon: Palette },
  { id: 'providers', labelKey: 'aiProviders', hintKey: 'settingsProvidersHint', Icon: KeyRound },
  { id: 'rules', labelKey: 'globalRules', hintKey: 'settingsRulesHint', Icon: ScrollText },
  { id: 'contact', labelKey: 'settingsContact', hintKey: 'settingsContactHint', Icon: Mail }
]

const CONTACTS: {
  id: 'telegram' | 'email' | 'git'
  labelKey: 'contactTelegram' | 'contactEmail' | 'contactGit'
  value: string
  href: string
  Icon: typeof Mail
}[] = [
  {
    id: 'telegram',
    labelKey: 'contactTelegram',
    value: '@mm_mohammad',
    href: 'https://t.me/mm_mohammad',
    Icon: Send
  },
  {
    id: 'email',
    labelKey: 'contactEmail',
    value: 'mohmon.dev@gmail.com',
    href: 'mailto:mohmon.dev@gmail.com',
    Icon: Mail
  },
  {
    id: 'git',
    labelKey: 'contactGit',
    value: 'github.com/docspace/docspace',
    href: 'https://github.com/docspace/docspace',
    Icon: Github
  }
]

const THEMES: { id: ThemePreference; labelKey: 'themeSystem' | 'themeLight' | 'themeDark'; Icon: typeof Monitor }[] =
  [
    { id: 'system', labelKey: 'themeSystem', Icon: Monitor },
    { id: 'light', labelKey: 'themeLight', Icon: Sun },
    { id: 'dark', labelKey: 'themeDark', Icon: Moon }
  ]

export function SettingsView({ embedded = false }: { embedded?: boolean }): JSX.Element {
  const { t } = useTranslation()
  const theme = useAppStore((s) => s.theme)
  const setTheme = useAppStore((s) => s.setTheme)
  const settingsSection = useAppStore((s) => s.settingsSection)
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen)
  const setSettingsSection = useAppStore((s) => s.setSettingsSection)
  const providers = useAppStore((s) => s.providers)
  const globalRules = useAppStore((s) => s.globalRules)
  const refreshAi = useAppStore((s) => s.refreshAi)
  const deleteGlobalRule = useAppStore((s) => s.deleteGlobalRule)
  const createAndOpenRule = useAppStore((s) => s.createAndOpenRule)
  const openRuleEditor = useAppStore((s) => s.openRuleEditor)
  const [keys, setKeys] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [modelsProviderId, setModelsProviderId] = useState<string | null>(null)
  const [openProviderId, setOpenProviderId] = useState<string | null>(null)
  const [version, setVersion] = useState<string>('')

  useEffect(() => {
    void refreshAi()
  }, [refreshAi])

  useEffect(() => {
    void window.docspace.getVersion().then(setVersion).catch(() => setVersion(''))
  }, [])

  useEffect(() => {
    if (settingsSection !== 'providers') setOpenProviderId(null)
  }, [settingsSection])

  const modelsProvider = providers.find((p) => p.id === modelsProviderId) ?? null
  const openProvider = providers.find((p) => p.id === openProviderId) ?? null

  const clearKeyDraft = (providerId: string): void => {
    setKeys((s) => {
      const next = { ...s }
      delete next[providerId]
      return next
    })
  }

  const keyValue = (provider: ProviderConfig): string => {
    if (Object.prototype.hasOwnProperty.call(keys, provider.id)) return keys[provider.id] ?? ''
    return provider.hasApiKey ? API_KEY_MASK : ''
  }

  const canSaveKey = (provider: ProviderConfig): boolean => {
    if (!Object.prototype.hasOwnProperty.call(keys, provider.id)) return false
    const draft = (keys[provider.id] ?? '').trim()
    return draft.length > 0 && draft !== API_KEY_MASK
  }

  const onSaveKey = async (provider: ProviderConfig): Promise<void> => {
    if (!canSaveKey(provider)) return
    const apiKey = (keys[provider.id] ?? '').trim()
    setBusy(provider.id)
    setMessage(null)
    try {
      await window.docspace.saveProviderKey(provider.id, apiKey)
      await window.docspace.validateProvider(provider.id)
      await window.docspace.fetchModels(provider.id)
      await refreshAi()
      clearKeyDraft(provider.id)
      setMessage(`${provider.name} connected`)
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Failed')
    } finally {
      setBusy(null)
    }
  }

  const onToggleProvider = async (provider: ProviderConfig, enabled: boolean): Promise<void> => {
    setBusy(provider.id)
    setMessage(null)
    try {
      await window.docspace.updateProvider(provider.id, { enabled })
      await refreshAi()
      setMessage(
        enabled ? t('providerEnabled', { name: provider.name }) : t('providerDisabled', { name: provider.name })
      )
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Failed')
    } finally {
      setBusy(null)
    }
  }

  const onChatGptSignIn = async (forceNewRegistration = false): Promise<void> => {
    setBusy('openai')
    setMessage(null)
    try {
      await window.docspace.chatgptSignIn({ forceNewRegistration })
      await refreshAi()
      setMessage(t('chatgptConnected'))
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Failed')
    } finally {
      setBusy(null)
    }
  }

  const onChatGptSignOut = async (): Promise<void> => {
    setBusy('openai')
    setMessage(null)
    try {
      await window.docspace.chatgptSignOut()
      await refreshAi()
      setMessage(t('chatgptSignedOut'))
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Failed')
    } finally {
      setBusy(null)
    }
  }

  const onChatGptManageUsage = async (): Promise<void> => {
    try {
      await window.docspace.chatgptOpenUsage()
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Failed')
    }
  }

  const onPreferAuth = async (method: ProviderAuthMethod): Promise<void> => {
    setBusy('openai')
    setMessage(null)
    try {
      await window.docspace.updateProvider('openai', { preferredAuth: method })
      await refreshAi()
      setMessage(
        method === 'chatgpt' ? t('authMethodChatGptActive') : t('authMethodApiKeyActive')
      )
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Failed')
    } finally {
      setBusy(null)
    }
  }

  const activeNav = NAV.find((item) => item.id === settingsSection) ?? NAV[0]

  return (
    <div className={clsx('settings-view', embedded && 'embedded')}>
      {!embedded ? (
        <header className="settings-topbar">
          <div className="settings-topbar-title">
            <Settings2 size={15} strokeWidth={1.8} className="opacity-70" />
            <span>{t('settings')}</span>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="settings-close"
            onClick={() => setSettingsOpen(false)}
            title={t('close')}
            aria-label={t('close')}
          >
            <X size={16} strokeWidth={1.8} />
          </Button>
        </header>
      ) : null}

      <div className="settings-body">
        <nav className="settings-nav" aria-label={t('settings')}>
          {NAV.map(({ id, labelKey, Icon }) => (
            <button
              key={id}
              type="button"
              className={clsx('settings-nav-item', settingsSection === id && 'active')}
              onClick={() => setSettingsSection(id)}
            >
              <Icon size={15} strokeWidth={1.75} />
              <span>{t(labelKey)}</span>
            </button>
          ))}
        </nav>

        <div className="settings-content scrollbar-thin">
          <div className="settings-pane">
            <div className="settings-pane-header">
              <h2>{t(activeNav.labelKey)}</h2>
              <p>{t(activeNav.hintKey)}</p>
            </div>

            {settingsSection === 'general' ? (
              <section className="settings-section">
                <h3 className="settings-section-title">{t('theme')}</h3>
                <div className="settings-theme-grid">
                  {THEMES.map(({ id, labelKey, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      className={clsx('settings-theme-card', theme === id && 'active')}
                      onClick={() => void setTheme(id)}
                    >
                      <span className="settings-theme-icon">
                        <Icon size={16} strokeWidth={1.75} />
                      </span>
                      <span className="settings-theme-label">{t(labelKey)}</span>
                    </button>
                  ))}
                </div>
                <p className="settings-footnote">{t('languageNote')}</p>
                {version ? (
                  <p className="settings-footnote mt-4">
                    {t('appVersion', { version })}
                  </p>
                ) : null}
              </section>
            ) : null}

            {settingsSection === 'providers' ? (
              <section className="settings-section">
                {openProvider ? (
                  <ProviderDetail
                    provider={openProvider}
                    keyValue={keyValue(openProvider)}
                    busy={busy === openProvider.id}
                    canSave={canSaveKey(openProvider)}
                    onBack={() => setOpenProviderId(null)}
                    onKeyFocus={() => {
                      if (
                        !Object.prototype.hasOwnProperty.call(keys, openProvider.id) &&
                        openProvider.hasApiKey
                      ) {
                        setKeys((s) => ({ ...s, [openProvider.id]: '' }))
                      }
                    }}
                    onKeyBlur={() => {
                      if (
                        Object.prototype.hasOwnProperty.call(keys, openProvider.id) &&
                        !(keys[openProvider.id] ?? '').trim() &&
                        openProvider.hasApiKey
                      ) {
                        clearKeyDraft(openProvider.id)
                      }
                    }}
                    onKeyChange={(value) =>
                      setKeys((s) => ({ ...s, [openProvider.id]: value }))
                    }
                    onSaveKey={() => void onSaveKey(openProvider)}
                    onToggleEnabled={(enabled) => void onToggleProvider(openProvider, enabled)}
                    onSelectModels={() => setModelsProviderId(openProvider.id)}
                    onChatGptSignIn={
                      openProvider.id === 'openai'
                        ? (forceNew) => void onChatGptSignIn(forceNew)
                        : undefined
                    }
                    onChatGptSignOut={
                      openProvider.id === 'openai' ? () => void onChatGptSignOut() : undefined
                    }
                    onChatGptManageUsage={
                      openProvider.id === 'openai'
                        ? () => void onChatGptManageUsage()
                        : undefined
                    }
                    onPreferAuth={
                      openProvider.id === 'openai'
                        ? (method) => void onPreferAuth(method)
                        : undefined
                    }
                  />
                ) : (
                  <div className="provider-list">
                    {providers.map((provider) => (
                      <ProviderListItem
                        key={provider.id}
                        provider={provider}
                        selected={false}
                        onOpen={() => setOpenProviderId(provider.id)}
                      />
                    ))}
                  </div>
                )}
                {message ? <p className="settings-inline-msg">{message}</p> : null}
              </section>
            ) : null}

            {settingsSection === 'contact' ? (
              <section className="settings-section">
                <div className="settings-contact-list">
                  {CONTACTS.map(({ id, labelKey, value, href, Icon }) => (
                    <a
                      key={id}
                      className="settings-contact-row"
                      href={href}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      <span className="settings-contact-icon">
                        <Icon size={16} strokeWidth={1.75} />
                      </span>
                      <span className="settings-contact-copy">
                        <span className="settings-contact-label">{t(labelKey)}</span>
                        <span className="settings-contact-value">{value}</span>
                      </span>
                      <ExternalLink size={14} strokeWidth={1.75} className="settings-contact-external" />
                    </a>
                  ))}
                </div>
              </section>
            ) : null}

            {settingsSection === 'rules' ? (
              <section className="settings-section">
                <p className="settings-footnote" style={{ marginTop: 0 }}>
                  {t('globalRulesHint')}
                </p>
                <div className="settings-section-actions">
                  <Button size="sm" onClick={() => void createAndOpenRule('global')}>
                    {t('create')}
                  </Button>
                </div>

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
            ) : null}
          </div>
        </div>
      </div>

      {modelsProvider ? (
        <ProviderModelsModal
          provider={modelsProvider}
          onClose={() => setModelsProviderId(null)}
          onSaved={() => refreshAi()}
        />
      ) : null}
    </div>
  )
}
