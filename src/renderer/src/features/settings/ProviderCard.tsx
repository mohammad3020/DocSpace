import {
  ArrowLeft,
  Boxes,
  Check,
  ChevronRight,
  ExternalLink,
  KeyRound,
  LogOut,
  Sparkles
} from 'lucide-react'
import clsx from 'clsx'
import { useTranslation } from 'react-i18next'
import type { ProviderAuthMethod, ProviderConfig } from '@shared/types'
import { getProviderAuthMethod, isProviderConfigured } from '@shared/types'
import { Button, Input } from '../../shared/ui'

const API_KEY_MASK = '••••••••••••••••'

function providerMark(id: string): string {
  if (id === 'openai') return 'OA'
  if (id === 'anthropic') return 'AN'
  if (id === 'openrouter') return 'OR'
  if (id === 'grok') return 'GK'
  if (id === 'cursor') return 'CU'
  return id.slice(0, 2).toUpperCase()
}

function methodLabel(
  method: ProviderAuthMethod | null,
  t: (key: string) => string
): string {
  if (method === 'chatgpt') return t('authMethodChatGpt')
  if (method === 'apiKey') return t('authMethodApiKey')
  return t('authMethodNone')
}

function listStatus(
  provider: ProviderConfig,
  t: (key: string) => string
): { label: string; tone: 'ok' | 'off' | 'bad' | 'muted' } {
  if (provider.status === 'unavailable') return { label: t('unavailable'), tone: 'muted' }
  if (provider.status === 'error') return { label: t('providerStatusError'), tone: 'bad' }
  if (!isProviderConfigured(provider)) {
    return {
      label: provider.id === 'openai' ? t('providerStatusNeedsAuth') : t('providerStatusNeedsKey'),
      tone: 'muted'
    }
  }
  if (!provider.enabled) return { label: t('providerInactive'), tone: 'off' }
  return { label: t('providerActive'), tone: 'ok' }
}

export function ProviderListItem({
  provider,
  selected,
  onOpen
}: {
  provider: ProviderConfig
  selected: boolean
  onOpen: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const status = listStatus(provider, t)
  const method = getProviderAuthMethod(provider)
  const unavailable = provider.status === 'unavailable'
  const subtitle = unavailable
    ? t('unavailable')
    : isProviderConfigured(provider)
      ? methodLabel(method, t)
      : provider.id === 'openai'
        ? t('connectOpenAiHint')
        : t('addApiKeyToChooseModels')

  return (
    <button
      type="button"
      className={clsx('provider-row', selected && 'is-selected', unavailable && 'is-unavailable')}
      onClick={onOpen}
    >
      <span className={clsx('provider-card-mark', provider.id)} aria-hidden>
        {providerMark(provider.id)}
      </span>
      <span className="provider-row-main">
        <span className="provider-row-title-line">
          <span className="provider-row-name">{provider.name}</span>
          <span className={clsx('provider-card-status', status.tone)}>{status.label}</span>
        </span>
        <span className="provider-row-sub">{subtitle}</span>
      </span>
      <ChevronRight size={16} strokeWidth={1.8} className="provider-row-chevron" aria-hidden />
    </button>
  )
}

export function ProviderDetail({
  provider,
  keyValue,
  busy,
  canSave,
  onBack,
  onKeyFocus,
  onKeyBlur,
  onKeyChange,
  onSaveKey,
  onToggleEnabled,
  onSelectModels,
  onChatGptSignIn,
  onChatGptSignOut,
  onChatGptManageUsage,
  onPreferAuth
}: {
  provider: ProviderConfig
  keyValue: string
  busy: boolean
  canSave: boolean
  onBack: () => void
  onKeyFocus: () => void
  onKeyBlur: () => void
  onKeyChange: (value: string) => void
  onSaveKey: () => void
  onToggleEnabled: (enabled: boolean) => void
  onSelectModels: () => void
  onChatGptSignIn?: (forceNewRegistration?: boolean) => void
  onChatGptSignOut?: () => void
  onChatGptManageUsage?: () => void
  onPreferAuth?: (method: ProviderAuthMethod) => void
}): JSX.Element {
  const { t } = useTranslation()
  const unavailable = provider.id === 'cursor' || provider.status === 'unavailable'
  const connected = isProviderConfigured(provider) && provider.status !== 'error' && !unavailable
  const activeMethod = getProviderAuthMethod(provider)
  const chatGpt = provider.chatGpt
  const chatGptReady = Boolean(chatGpt?.planSharing)
  const chatGptConnected = Boolean(chatGpt?.connected)
  const accountLabel = chatGpt?.email || chatGpt?.name
  const defaultModel =
    provider.defaultModel && provider.enabledModels.includes(provider.defaultModel)
      ? provider.defaultModel
      : provider.enabledModels[0]

  return (
    <div className="provider-detail">
      <div className="provider-detail-top">
        <button type="button" className="provider-back" onClick={onBack}>
          <ArrowLeft size={15} strokeWidth={1.9} />
          <span>{t('providersBack')}</span>
        </button>
      </div>

      <div className="provider-detail-header">
        <div className="provider-card-identity">
          <span className={clsx('provider-card-mark', provider.id)} aria-hidden>
            {providerMark(provider.id)}
          </span>
          <div className="min-w-0">
            <div className="provider-card-title-row">
              <h3 className="provider-card-title">{provider.name}</h3>
              <span
                className={clsx(
                  'provider-card-status',
                  connected && provider.enabled && 'ok',
                  connected && !provider.enabled && 'off',
                  provider.status === 'error' && 'bad',
                  (!connected || unavailable) && 'muted'
                )}
              >
                {listStatus(provider, t).label}
              </span>
            </div>
            {provider.statusMessage ? (
              <p className="provider-card-warn">{provider.statusMessage}</p>
            ) : connected && defaultModel ? (
              <p className="provider-card-sub">
                {activeMethod === 'chatgpt'
                  ? t('chatgptPlanDefaultModel', {
                      model: defaultModel.split('/').pop() || defaultModel
                    })
                  : t('providerDefaultModel', {
                      model: defaultModel.split('/').pop() || defaultModel
                    })}
              </p>
            ) : (
              <p className="provider-card-sub">
                {unavailable
                  ? t('unavailable')
                  : provider.id === 'openai'
                    ? t('providerDetailOpenAiHint')
                    : t('addApiKeyToChooseModels')}
              </p>
            )}
          </div>
        </div>

        {connected ? (
          <button
            type="button"
            className={clsx('provider-toggle', provider.enabled && 'on')}
            role="switch"
            aria-checked={provider.enabled}
            disabled={busy}
            title={t('providerInChatToggle')}
            onClick={() => onToggleEnabled(!provider.enabled)}
          >
            <span className="provider-toggle-track" aria-hidden>
              <span className="provider-toggle-thumb" />
            </span>
            <span className="provider-toggle-label">
              {provider.enabled ? t('providerActive') : t('providerInactive')}
            </span>
          </button>
        ) : null}
      </div>

      {unavailable ? (
        <p className="provider-detail-empty">{t('unavailable')}</p>
      ) : (
        <>
          <section className="provider-methods">
            <h4 className="provider-methods-title">{t('authMethods')}</h4>

            {provider.id === 'openai' ? (
              <article
                className={clsx(
                  'provider-method',
                  activeMethod === 'chatgpt' && 'is-active',
                  chatGptReady && 'is-ready'
                )}
              >
                <div className="provider-method-head">
                  <span className="provider-method-icon" aria-hidden>
                    <Sparkles size={14} strokeWidth={1.9} />
                  </span>
                  <div className="min-w-0">
                    <div className="provider-method-title-row">
                      <h5>{t('authMethodChatGpt')}</h5>
                      {activeMethod === 'chatgpt' ? (
                        <span className="provider-method-badge">{t('methodActive')}</span>
                      ) : chatGptReady ? (
                        <span className="provider-method-badge is-ready">{t('methodReady')}</span>
                      ) : (
                        <span className="provider-method-badge is-muted">{t('methodNotConnected')}</span>
                      )}
                    </div>
                    <p className="provider-method-desc">{t('continueWithChatGptHint')}</p>
                    {accountLabel ? (
                      <p className="provider-chatgpt-account">{accountLabel}</p>
                    ) : null}
                  </div>
                </div>
                <div className="provider-method-actions">
                  {!chatGptConnected ? (
                    <>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={busy}
                        onClick={() => onChatGptSignIn?.()}
                      >
                        {busy ? '…' : t('continueWithChatGpt')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => onChatGptSignIn?.(true)}
                      >
                        {t('chatgptDifferentAccount')}
                      </Button>
                    </>
                  ) : (
                    <>
                      {chatGptReady && activeMethod !== 'chatgpt' ? (
                        <Button
                          size="sm"
                          disabled={busy}
                          onClick={() => onPreferAuth?.('chatgpt')}
                        >
                          <Check size={13} strokeWidth={2} />
                          {t('useThisMethod')}
                        </Button>
                      ) : null}
                      {!chatGptReady ? (
                        <Button size="sm" disabled={busy} onClick={() => onChatGptSignIn?.()}>
                          {t('chatgptReconnect')}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={onChatGptManageUsage}
                        >
                          <ExternalLink size={13} strokeWidth={1.9} />
                          {t('chatgptManageUsage')}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => onChatGptSignIn?.(true)}
                      >
                        {t('chatgptDifferentAccount')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={onChatGptSignOut}
                      >
                        <LogOut size={13} strokeWidth={1.9} />
                        {t('chatgptSignOut')}
                      </Button>
                    </>
                  )}
                </div>
              </article>
            ) : null}

            <article
              className={clsx(
                'provider-method',
                activeMethod === 'apiKey' && 'is-active',
                provider.hasApiKey && 'is-ready'
              )}
            >
              <div className="provider-method-head">
                <span className="provider-method-icon" aria-hidden>
                  <KeyRound size={14} strokeWidth={1.9} />
                </span>
                <div className="min-w-0">
                  <div className="provider-method-title-row">
                    <h5>{t('authMethodApiKey')}</h5>
                    {activeMethod === 'apiKey' ? (
                      <span className="provider-method-badge">{t('methodActive')}</span>
                    ) : provider.hasApiKey ? (
                      <span className="provider-method-badge is-ready">{t('methodReady')}</span>
                    ) : (
                      <span className="provider-method-badge is-muted">{t('methodNotConnected')}</span>
                    )}
                  </div>
                  <p className="provider-method-desc">{t('apiKeyMethodHint')}</p>
                </div>
              </div>

              <div className="provider-key-row">
                <div className="provider-key-field">
                  <KeyRound size={14} strokeWidth={1.8} className="provider-key-icon" />
                  <Input
                    type="password"
                    placeholder={provider.hasApiKey ? t('apiKeyReplaceHint') : t('apiKey')}
                    value={keyValue}
                    onFocus={onKeyFocus}
                    onBlur={onKeyBlur}
                    onChange={(e) => onKeyChange(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
                <Button variant="primary" disabled={busy || !canSave} onClick={onSaveKey}>
                  {busy ? '…' : t('save')}
                </Button>
              </div>

              {provider.id === 'openai' && provider.hasApiKey && activeMethod !== 'apiKey' ? (
                <div className="provider-method-actions">
                  <Button size="sm" disabled={busy} onClick={() => onPreferAuth?.('apiKey')}>
                    <Check size={13} strokeWidth={2} />
                    {t('useThisMethod')}
                  </Button>
                </div>
              ) : null}
            </article>
          </section>

          <div className="provider-card-actions">
            <div className="provider-card-meta">
              {connected ? (
                <>
                  <span className="provider-meta-chip">
                    <Boxes size={12} strokeWidth={1.9} />
                    {t('modelsEnabledCount', { count: provider.enabledModels.length })}
                  </span>
                  {!provider.enabled ? (
                    <span className="provider-meta-note">{t('providerDisabledHint')}</span>
                  ) : null}
                </>
              ) : (
                <span className="provider-meta-note">
                  {provider.id === 'openai' ? t('connectOpenAiHint') : t('addApiKeyToChooseModels')}
                </span>
              )}
            </div>
            <Button
              size="sm"
              disabled={!isProviderConfigured(provider) || provider.status === 'error' || busy}
              onClick={onSelectModels}
            >
              {t('selectModels')}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

export { API_KEY_MASK }
